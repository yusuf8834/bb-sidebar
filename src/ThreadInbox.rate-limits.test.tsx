import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ThreadLimitState } from "./contract";
import type { BbPluginApi, PluginSidebarThread } from "@get-bb/plugin-sdk";
import { makeQueueEntry, makeThreadResponse } from "@get-bb/plugin-sdk/testing";
import { createWired } from "./test-wired";
import {
  renderReadyInbox,
  defaultSidebarSettings,
  loadInboxApp,
  thread,
  toastMocks,
  SETTLED_NOTHING,
} from "./test-inbox";
import { deferred } from "./test-fixtures";
import { RATE_LIMITS_CHANNEL } from "./realtime-channels";

await loadInboxApp({ cachedLifecycle: false });
beforeEach(() => vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-10-26T19:49:00Z")));
afterEach(() => vi.restoreAllMocks());

const resetsAt = Date.parse("2026-10-27T22:00:00Z");
const warning: ThreadLimitState = {
  message: "You've hit your session limit · resets 5pm (America/Chicago)",
  resetsAt,
  timeZone: "America/Chicago",
  scheduled: null,
  retry: null,
};
const scheduled: ThreadLimitState = {
  ...warning,
  scheduled: { id: "continue_1", sendAt: resetsAt + 30_000, failed: false },
};
const retrying: ThreadLimitState = {
  ...warning,
  retry: { id: "retry_1", sendAt: resetsAt + 15 * 60_000, failed: false },
};

const dismissed: ThreadLimitState = { ...warning, dismissed: true };

function mount({
  display = "full",
  child = false,
  initial = warning,
  schedule,
  cancel,
  snoozed = false,
  overrides = {},
  limits,
  draftThreadIds,
  inactive = false,
}: {
  display?: string;
  child?: boolean;
  initial?: ThreadLimitState;
  schedule?: () => Promise<ThreadLimitState>;
  cancel?: () => Promise<void>;
  snoozed?: boolean;
  overrides?: Partial<PluginSidebarThread>;
  limits?: () => Promise<ThreadLimitState>;
  draftThreadIds?: string[];
  inactive?: boolean;
} = {}) {
  let state = initial;
  const scheduleCall = vi.fn(async () => {
    state = schedule ? await schedule() : scheduled;
    return state;
  });
  const cancelCall = vi.fn(async (input: unknown) => {
    const { queuedMessageId } = input as { queuedMessageId: string };
    await cancel?.();
    const left = state.retry?.id === queuedMessageId ? { retry: null } : { scheduled: null };
    state = { ...state, ...left, dismissed: true };
    return { ok: true };
  });
  const settleCall = vi.fn(() => ({ ok: true, reclaim: SETTLED_NOTHING }));
  const limited = thread({
    id: "limited",
    title: "Limited work",
    displayTitle: "Limited work",
    status: "error",
    runtimeStatus: "error",
    indicator: "none",
    isUnread: false,
    parentThreadId: child ? "parent" : null,
    ...overrides,
  });
  const slot = renderReadyInbox({
    sidebarDraftThreadIds: draftThreadIds,
    threads: child ? [thread({ id: "parent", title: "Parent work" }), limited] : [limited],
    rpc: {
      getSidebarSettings: () => ({
        ...defaultSidebarSettings,
        inactiveThreadsEnabled: inactive,
        keepUnreadThreadsActive: false,
        threadDisplay: display,
      }),
      listLifecycle: () => ({
        rows: snoozed
          ? [{ threadId: "limited", snoozedUntil: scheduled.scheduled!.sendAt, snoozedAt: Date.now(), settledAt: null }]
          : [],
      }),
      getThreadLimits: limits ? async () => ({ limited: await limits() }) : () => ({ limited: state }),
      scheduleLimitContinue: scheduleCall,
      cancelLimitContinue: cancelCall,
      settle: settleCall,
    },
  });
  return {
    slot,
    scheduleCall,
    cancelCall,
    settleCall,
    setState: (next: ThreadLimitState) => {
      state = next;
    },
  };
}

describe("sidebar rate-limit recovery", () => {
  async function mountLimitedThread(isPinned: boolean, now = Date.now()) {
    const limited = thread({
      id: "limited",
      isPinned,
      pinSortKey: isPinned ? "B" : null,
      title: "Limited work",
      displayTitle: "Limited work",
      status: "error",
      runtimeStatus: "error",
      queuedWork: "waiting",
      updatedAt: now,
      latestAttentionAt: now,
    });
    const wired = await createWired(
      isPinned
        ? [
            limited,
            thread({ id: "last", title: "Last pin", isPinned: true, pinSortKey: "C" }),
            thread({ id: "first", title: "First pin", isPinned: true, pinSortKey: "A" }),
          ]
        : [limited],
    );
    const queue: ReturnType<typeof makeQueueEntry>[] = [];
    wired.harness.inspection.sdk.stub("threads.get", async () =>
      makeThreadResponse({ id: "limited", status: "error", latestAttentionAt: now, pinnedAt: limited.pinnedAt }),
    );
    wired.harness.inspection.sdk.stub("threads.events.list", async () => [
      {
        id: "limit",
        threadId: "limited",
        scope: { kind: "thread" },
        seq: 1,
        createdAt: now,
        type: "provider/error",
        data: {
          providerThreadId: "p",
          message: warning.message,
          errorInfo: { category: "rate-limit", httpStatusCode: null, providerCode: null },
        },
      },
    ]);
    wired.harness.inspection.sdk.stub("threads.queuedMessages.list", async () => queue);
    wired.harness.inspection.sdk.stub(
      "threads.send",
      async (args: Parameters<BbPluginApi["sdk"]["threads"]["send"]>[0]) => {
        const entry = makeQueueEntry({
          id: "continue_1",
          threadId: args.threadId,
          sendAt: args.sendAt!,
          originPluginId: "bb-sidebar",
          content: args.input,
          state: "scheduled",
        });
        queue.push(entry);
        return { ok: true, delivery: "queued", queuedMessage: entry };
      },
    );
    wired.harness.inspection.sdk.stub("threads.queuedMessages.delete", async () => {
      queue.length = 0;
      return { ok: true };
    });
    wired.mount();
    return { wired, queue };
  }

  it("reveals a second queued message immediately and returns to Snoozed when it is cancelled", async () => {
    vi.useFakeTimers({ now: Date.parse("2026-10-26T21:59:00Z") });
    const { wired, queue } = await mountLimitedThread(false);
    await wired.advance(0);
    fireEvent.click(screen.getByRole("button", { name: "Continue at 5pm for Limited work" }));
    await wired.advance(0);
    expect(screen.getByRole("region", { name: "Snoozed" })).toBeDefined();
    const entry = makeQueueEntry({ threadId: "limited", id: "ordinary", sendAt: null });
    queue.push(entry);
    await wired.harness.behavior.emitThreadEvent("message.queued", { entry });
    await wired.advance(1100);
    expect(screen.queryByRole("region", { name: "Snoozed" })).toBeNull();
    expect(within(screen.getByRole("region", { name: "Active" })).getByText("Limited work")).toBeDefined();
    queue.pop();
    await wired.harness.behavior.emitThreadEvent("message.cancelled", { entry });
    await wired.advance(1100);
    expect(screen.getByRole("region", { name: "Snoozed" })).toBeDefined();
  });

  it("keeps an old thread out of Inactive when scheduling Continue alongside an existing message", async () => {
    vi.useFakeTimers({ now: Date.parse("2026-10-26T21:59:00Z") });
    const { wired, queue } = await mountLimitedThread(false, Date.now() - 7 * 86_400_000);
    queue.push(makeQueueEntry({ threadId: "limited", id: "ordinary", sendAt: null }));
    await wired.advance(0);
    await wired.call("scheduleLimitContinue", { threadId: "limited", sendAt: Date.now() + 3_600_000 });
    expect(await wired.call("listLifecycle")).toMatchObject({
      rows: [{ threadId: "limited", continueMessageId: "continue_1" }],
    });
    await wired.advance(0);
    expect(queue).toHaveLength(2);
    expect(within(screen.getByRole("region", { name: "Active" })).getByText("Limited work")).toBeDefined();
  });

  it("offers Wake Undo for a manual snooze replacing Continue at exactly the same time", async () => {
    vi.useFakeTimers({ now: Date.parse("2026-10-26T21:59:00Z") });
    const { wired, queue } = await mountLimitedThread(true);
    await wired.advance(0);
    fireEvent.click(screen.getByRole("button", { name: "Continue at 5pm for Limited work" }));
    await wired.advance(0);
    await wired.call("snooze", { threadId: "limited", snoozedUntil: queue[0]!.sendAt });
    const snoozed = within(screen.getByRole("region", { name: "Snoozed" }));
    fireEvent.click(snoozed.getByRole("button", { name: /^Snoozed/ }));
    fireEvent.contextMenu(snoozed.getByText("Limited work"));
    await wired.advance(0);
    fireEvent.click(screen.getByRole("menuitem", { name: "Wake now" }));
    await wired.advance(0);
    const toast = toastMocks.success.mock.calls.find(([text]) => text === "Thread woke up")?.[1];
    expect(toast?.action).toMatchObject({ label: "Undo" });
    expect(queue).toHaveLength(1);
  });

  it.each(["cancel", "queue removal", "wake", "wake early"])(
    "snoozes a scheduled Continue and restores the middle pin on %s",
    async (action) => {
      vi.useFakeTimers({ now: Date.parse("2026-10-26T21:59:00Z") });
      const { wired, queue } = await mountLimitedThread(true);
      const pinnedTitles = () =>
        within(screen.getByRole("region", { name: "Pinned" }))
          .getAllByRole("link")
          .map((link) => link.getAttribute("aria-label"));
      await wired.advance(0);
      const original = ["First pin", "Limited work", "Last pin"];
      expect(pinnedTitles()).toEqual(original);
      fireEvent.click(screen.getByRole("button", { name: "Continue at 5pm for Limited work" }));
      await wired.advance(0);
      expect(queue).toHaveLength(1);
      expect(pinnedTitles()).toEqual(["First pin", "Last pin"]);
      const snoozed = within(screen.getByRole("region", { name: "Snoozed" }));
      fireEvent.click(snoozed.getByRole("button", { name: /^Snoozed/ }));
      const cancel = snoozed.getByRole("button", { name: "Cancel scheduled Continue for Limited work" });

      if (action === "cancel") {
        fireEvent.click(cancel);
        await wired.advance(0);
        expect(queue).toHaveLength(0);
      } else if (action === "queue removal") {
        const entry = queue.pop()!;
        await wired.harness.behavior.emitThreadEvent("message.cancelled", { entry });
        await wired.flush();
      } else if (action === "wake early") {
        fireEvent.contextMenu(snoozed.getByText("Limited work"));
        await wired.advance(0);
        fireEvent.click(screen.getByRole("menuitem", { name: "Wake now" }));
        await wired.advance(0);
        expect(queue).toHaveLength(1);
        expect(pinnedTitles()).toEqual(original);
        const toast = toastMocks.success.mock.calls.find(([text]) => text === "Thread woke up")?.[1];
        expect(toast?.action).toBeUndefined();
        expect(toast?.description).toBe("Wake now doesn’t cancel Continue.");
        fireEvent.click(screen.getByRole("button", { name: "Cancel scheduled Continue for Limited work" }));
        await wired.advance(0);
        expect(queue).toHaveLength(0);
      } else {
        await wired.advance(queue[0]!.sendAt! - Date.now() - 1);
        expect(pinnedTitles()).toEqual(["First pin", "Last pin"]);
        await wired.advance(51);
      }
      expect(screen.queryByRole("region", { name: "Snoozed" })).toBeNull();
      expect(pinnedTitles()).toEqual(original);
      expect(wired.harness.inspection.sdk.callsTo("threads.unpin")).toHaveLength(0);
      expect(wired.harness.inspection.sdk.callsTo("threads.pin")).toHaveLength(0);
    },
  );

  it("schedules into Snoozed and cancellation returns to Active through the real server", async () => {
    const { wired, queue } = await mountLimitedThread(false);
    fireEvent.click(await screen.findByRole("button", { name: "Continue at 5pm for Limited work" }));
    await waitFor(() =>
      expect(
        wired.db.prepare("SELECT snoozed_until FROM thread_lifecycle WHERE thread_id = ?").get("limited"),
      ).toBeDefined(),
    );
    await wired.flush();
    const snoozed = await screen.findByRole("region", { name: "Snoozed" });
    fireEvent.click(within(snoozed).getByRole("button", { name: /^Snoozed/ }));
    fireEvent.click(await within(snoozed).findByRole("button", { name: "Cancel scheduled Continue for Limited work" }));
    await waitFor(() => expect(queue).toHaveLength(0));
    await wired.flush();
    const active = await screen.findByRole("region", { name: "Active" });
    expect(within(active).getByRole("link", { name: "Limited work" })).toBeDefined();
    await within(active).findByRole("button", { name: "Continue at 5pm for Limited work" });
    expect(within(active).queryByText("Limit reached")).toBeNull();
    expect(wired.harness.inspection.sdk.callsTo("threads.send")).toHaveLength(1);
    expect(wired.harness.inspection.sdk.callsTo("threads.stop")).toHaveLength(0);
  });

  it.each([
    ["waiting", {}, true],
    ["failed", {}, false],
    ["waiting", { status: "active", indicator: "runtime" }, false],
    ["waiting", { hasPendingInteraction: true }, false],
  ] as const)("keeps only waiting recovery asleep (%s, %j)", async (queuedWork, overrides, asleep) => {
    const { slot } = mount({ initial: scheduled, snoozed: true, overrides: { ...overrides, queuedWork } });
    await waitFor(() => expect(slot.inspection.rpcCalls.some((call) => call.method === "getThreadLimits")).toBe(true));
    await act(async () => {});
    expect(screen.queryByRole("region", { name: "Snoozed" }) !== null).toBe(asleep);
  });
  it.each([
    ["before reset", warning, "Continue at 5pm for Limited work"],
    ["after reset", { ...warning, resetsAt: 1 }, "Continue now for Limited work"],
    ["scheduled", scheduled, "Cancel scheduled Continue for Limited work"],
  ])("keeps Settle and Snooze alongside limit recovery (%s)", async (_state, initial, label) => {
    const { settleCall, scheduleCall, cancelCall, slot } = mount({ initial });
    const continueButton = await screen.findByRole("button", { name: label });
    const row = continueButton.closest("li")!;
    expect(within(row).getByRole("combobox", { name: "Snooze thread" })).toBeDefined();
    fireEvent.click(within(row).getByRole("button", { name: "Settle thread" }));
    await waitFor(() => expect(settleCall).toHaveBeenCalledWith({ threadId: "limited", replyWhenSaved: true }));
    expect(scheduleCall).not.toHaveBeenCalled();
    expect(cancelCall).not.toHaveBeenCalled();
    expect(slot.inspection.navigateCalls).toHaveLength(0);
  });
  it.each(["full", "compact-all"])(
    "keeps a read thread's limit visible and schedules with one click (%s)",
    async (display) => {
      const gate = deferred<ThreadLimitState>();
      const { slot, scheduleCall, cancelCall } = mount({ display, schedule: () => gate.promise });
      expect(await screen.findByText("Limit reached")).toBeDefined();
      const button = screen.getByRole("button", { name: "Continue at 5pm for Limited work" });
      expect(button.closest("[data-limit-control]")).not.toBeNull();
      button.focus();
      fireEvent.click(button);
      fireEvent.click(button);
      expect(scheduleCall).toHaveBeenCalledTimes(1);
      expect(scheduleCall).toHaveBeenCalledWith({ threadId: "limited" });
      expect(button.getAttribute("aria-disabled")).toBe("true");
      expect(button.getAttribute("aria-busy")).toBe("true");
      await act(async () => gate.resolve(scheduled));
      expect(await screen.findByText("Scheduled · 5pm")).toBeDefined();
      expect(screen.getByRole("button", { name: "Cancel scheduled Continue for Limited work" })).toBe(button);
      expect(document.activeElement).toBe(button);
      fireEvent.click(screen.getByRole("button", { name: "Cancel scheduled Continue for Limited work" }));
      await screen.findByRole("button", { name: "Continue at 5pm for Limited work" });
      expect(cancelCall).toHaveBeenCalledWith({ threadId: "limited", queuedMessageId: "continue_1" });
      expect(slot.inspection.navigateCalls).toHaveLength(0);
    },
  );

  // The limit's own control already takes the label's place on hover, so Unpin
  // stays beside it instead of sharing its cell.
  it("keeps Unpin beside the limit control on a pinned one-line row", async () => {
    mount({ display: "compact-all", overrides: { isPinned: true, pinnedAt: 1, pinSortKey: "a" } });
    expect(await screen.findByText("Limit reached")).toBeDefined();
    const unpin = screen.getByRole("button", { name: "Unpin Limited work" });
    const control = screen.getByRole("button", { name: "Continue at 5pm for Limited work" });
    expect(unpin.closest("[data-status-swap]")).toBeNull();
    expect(control.closest("[data-limit-control]")!.parentElement).toBe(unpin.parentElement);
  });

  it("shows a durable scheduled state on mount, with a cancel option", async () => {
    mount({ initial: scheduled });
    expect(await screen.findByText("Scheduled · 5pm")).toBeDefined();
    expect(screen.getByRole("button", { name: "Cancel scheduled Continue for Limited work" })).toBeDefined();
    expect(screen.queryByRole("button", { name: "Continue at 5pm for Limited work" })).toBeNull();
  });

  it("shows bb's queued retry instead of Continue, and offers Continue again once it is cancelled", async () => {
    const { cancelCall, scheduleCall } = mount({ initial: retrying });
    expect(await screen.findByText("Retrying at 5:15pm")).toBeDefined();
    expect(screen.queryByRole("button", { name: "Continue at 5pm for Limited work" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Cancel bb's retry for Limited work" }));
    expect(await screen.findByRole("button", { name: "Continue at 5pm for Limited work" })).toBeDefined();
    expect(screen.queryByText("Limit reached")).toBeNull();
    expect(cancelCall).toHaveBeenCalledWith({ threadId: "limited", queuedMessageId: "retry_1" });
    expect(scheduleCall).not.toHaveBeenCalled();
  });

  it.each(["full", "compact-all", "child"])("clears only the cancelled turn on a %s row", async (row) => {
    const overrides = {
      isUnread: true,
      indicator: "unread-error" as const,
      indicatorLabel: "Failed",
      updatedAt: Date.now() - 180_000,
    };
    const options = { display: row === "child" ? "full" : row, child: row === "child", overrides };
    const first = mount({ ...options, initial: scheduled });
    if (options.child) fireEvent.click(await screen.findByRole("button", { name: /^1 child thread/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Cancel scheduled Continue for Limited work" }));
    const resume = { name: "Continue at 5pm for Limited work" };
    const button = await screen.findByRole("button", resume);
    expect(screen.queryByText("Limit reached")).toBeNull();
    expect(screen.queryByText("Failed")).toBeNull();
    expect(button.closest("[data-limit-control]")?.textContent).toContain("3m");
    if (options.child) expect(screen.getByRole("link", { name: "Open child thread: Limited work" })).toBeDefined();
    first.slot.lifecycle.unmount();

    const reloaded = mount({ ...options, initial: dismissed, overrides: { ...overrides, updatedAt: Date.now() } });
    const again = await screen.findByRole("button", resume);
    expect(screen.queryByText("Limit reached")).toBeNull();
    expect(screen.queryByText("Failed")).toBeNull();
    fireEvent.click(again);
    await screen.findByText("Scheduled · 5pm");
    reloaded.slot.lifecycle.unmount();

    mount({ ...options, overrides });
    expect(await screen.findByText("Limit reached")).toBeDefined();
  });

  it.each([
    ["waiting", "Queued"],
    ["failed", "Send failed"],
  ] as const)("keeps other %s work visible when the queue removes the retry", async (queuedWork, label) => {
    const { slot, setState } = mount({ initial: retrying, overrides: { queuedWork, indicator: "unread-error" } });
    await screen.findByText("Retrying at 5:15pm");
    setState(dismissed);
    await slot.behavior.emitRealtime(RATE_LIMITS_CHANNEL, {});
    expect(await screen.findByText(label)).toBeDefined();
    expect(screen.queryByText("Limit reached")).toBeNull();
    expect(screen.getByRole("button", { name: "Continue at 5pm for Limited work" })).toBeDefined();
  });

  it("keeps bb's retry and names it when cancelling it fails", async () => {
    mount({
      initial: retrying,
      cancel: async () => {
        throw new Error("bb's retry is already being sent");
      },
    });
    fireEvent.click(await screen.findByRole("button", { name: "Cancel bb's retry for Limited work" }));
    await waitFor(() =>
      expect(toastMocks.error).toHaveBeenCalledWith(
        "Could not cancel bb's retry",
        expect.objectContaining({ description: "bb's retry is already being sent" }),
      ),
    );
    expect(screen.getByText("Retrying at 5:15pm")).toBeDefined();
  });

  it("keeps an old thread in Active after its retry is cancelled", async () => {
    const old = Date.now() - 7 * 86_400_000;
    mount({
      inactive: true,
      initial: retrying,
      overrides: {
        isUnread: true,
        indicator: "unread-error",
        indicatorLabel: "Failed",
        createdAt: old,
        updatedAt: old,
        latestAttentionAt: old,
      },
    });
    fireEvent.click(await screen.findByRole("button", { name: "Cancel bb's retry for Limited work" }));
    await screen.findByRole("button", { name: "Continue at 5pm for Limited work" });
    expect(screen.queryByRole("region", { name: "Inactive" })).toBeNull();
    expect(within(screen.getByRole("region", { name: "Active" })).getByText("Limited work")).toBeDefined();
  });

  it("agrees on the hover card, and shows an unsent draft again", async () => {
    mount({
      initial: retrying,
      overrides: { isUnread: true, indicator: "unread-error", indicatorLabel: "Failed" },
      draftThreadIds: ["limited"],
    });
    fireEvent.click(await screen.findByRole("button", { name: "Cancel bb's retry for Limited work" }));
    expect(await screen.findByText("Draft")).toBeDefined();
    fireEvent.pointerMove(screen.getByRole("link", { name: "Limited work" }), { pointerType: "mouse" });
    const details = await screen.findByRole("dialog", { name: "Thread details" });
    expect(within(details).getByText("Status: Thread has unsubmitted draft")).toBeDefined();
    expect(within(details).queryByText(/You've hit your session limit/)).toBeNull();
    expect(screen.queryByText("Limit reached")).toBeNull();
  });

  it("shows bb's retry first when the sidebar's own Continue is also queued", async () => {
    const { cancelCall } = mount({ initial: { ...scheduled, retry: retrying.retry } });
    expect(await screen.findByText("Retrying at 5:15pm")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Cancel bb's retry for Limited work" }));
    expect(await screen.findByText("Scheduled · 5pm")).toBeDefined();
    expect(screen.getByRole("button", { name: "Cancel scheduled Continue for Limited work" })).toBeDefined();
    expect(cancelCall).toHaveBeenCalledTimes(1);
    expect(cancelCall).toHaveBeenCalledWith({ threadId: "limited", queuedMessageId: "retry_1" });
    fireEvent.click(screen.getByRole("button", { name: "Cancel scheduled Continue for Limited work" }));
    await screen.findByRole("button", { name: "Continue at 5pm for Limited work" });
    expect(screen.queryByText("Limit reached")).toBeNull();
  });

  it("offers the same action for a nested thread without nesting interactive controls", async () => {
    mount({ child: true });
    fireEvent.click(await screen.findByRole("button", { name: /^1 child thread/ }));
    const button = await screen.findByRole("button", { name: "Continue at 5pm for Limited work" });
    expect(button.parentElement?.closest("button, a")).toBeNull();
    fireEvent.click(button);
    expect(await screen.findByText("Scheduled · 5pm")).toBeDefined();
  });

  it("keeps the warning and cancel control when scheduling or cancellation fails", async () => {
    const { slot, setState } = mount({
      schedule: async () => {
        throw new Error("Offline");
      },
      cancel: async () => {
        throw new Error("Already sending");
      },
    });
    fireEvent.click(await screen.findByRole("button", { name: "Continue at 5pm for Limited work" }));
    await waitFor(() => expect(toastMocks.error).toHaveBeenCalled());
    expect(screen.getByText("Limit reached")).toBeDefined();
    setState(scheduled);
    await slot.behavior.emitRealtime(RATE_LIMITS_CHANNEL, {});
    fireEvent.click(await screen.findByRole("button", { name: "Cancel scheduled Continue for Limited work" }));
    await waitFor(() => expect(toastMocks.error).toHaveBeenCalledTimes(2));
    expect(screen.getByText("Scheduled · 5pm")).toBeDefined();
    expect(screen.getByRole("button", { name: "Cancel scheduled Continue for Limited work" })).toBeDefined();
  });

  it("answers pings during a refresh with exactly one follow-up refresh, even after a failed one", async () => {
    const answers: ReturnType<typeof deferred<ThreadLimitState>>[] = [];
    const { slot } = mount({
      limits: () => {
        const answer = deferred<ThreadLimitState>();
        answers.push(answer);
        return answer.promise;
      },
    });
    const lookups = () => slot.inspection.rpcCalls.filter((call) => call.method === "getThreadLimits").length;
    await waitFor(() => expect(lookups()).toBeGreaterThan(0));
    const initial = lookups();
    for (let ping = 0; ping < 3; ping += 1) await slot.behavior.emitRealtime(RATE_LIMITS_CHANNEL, {});
    expect(lookups()).toBe(initial);
    await act(async () => answers.forEach((answer) => answer.reject(new Error("Plugin reloading"))));
    await waitFor(() => expect(lookups()).toBe(initial + 1));
    await act(async () => answers.at(-1)!.resolve(scheduled));
    expect(await screen.findByText("Scheduled · 5pm")).toBeDefined();
    await act(async () => {});
    expect(lookups()).toBe(initial + 1);
    await slot.behavior.emitRealtime(RATE_LIMITS_CHANNEL, {});
    expect(lookups()).toBe(initial + 2);
    await act(async () => answers.at(-1)!.resolve(warning));
    expect(await screen.findByText("Limit reached")).toBeDefined();
  });

  it("allows choosing a time when the provider has no reset timestamp", async () => {
    const { scheduleCall } = mount({ initial: { ...warning, resetsAt: null, timeZone: null } });
    fireEvent.click(await screen.findByRole("button", { name: "Schedule… for Limited work" }));
    fireEvent.change(screen.getByLabelText("Continue at a time on this device"), {
      target: { value: "2026-10-28T17:00" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Schedule Continue" }));
    await waitFor(() =>
      expect(scheduleCall).toHaveBeenCalledWith({
        threadId: "limited",
        sendAt: new Date("2026-10-28T17:00").getTime(),
      }),
    );
  });

  const asks = { hasPendingInteraction: true, indicator: "waiting-for-input" } as const;
  const runs = {
    status: "active",
    runtimeStatus: "active",
    indicator: "runtime",
    indicatorLabel: "Working",
    queuedWork: "waiting",
  } as const;
  it.each(
    (["full", "compact-all", "child"] as const).flatMap((row) => [
      [row, "asks", asks, "Needs you"] as const,
      [row, "runs", runs, "Working"] as const,
    ]),
  )("a %s row and its hover card put the status first while the thread %s", async (row, state, overrides, status) => {
    const { slot } = mount({ display: row === "child" ? "full" : row, child: row === "child", overrides });
    if (row === "child") fireEvent.click(await screen.findByRole("button", { name: /^1 child thread/ }));
    const name = row === "child" ? `Open child thread: Limited work, ${status}` : "Limited work";
    const link = await screen.findByRole("link", { name });
    await waitFor(() => expect(slot.inspection.rpcCalls.some((call) => call.method === "getThreadLimits")).toBe(true));
    await act(async () => {});
    expect(screen.getByText(status).className).toContain(
      row === "compact-all" && state === "runs" ? "sr-only" : "font-medium",
    );
    expect(screen.queryByText("Limit reached")).toBeNull();
    expect(screen.queryByRole("button", { name: /for Limited work$/ })).toBeNull();
    if (row === "compact-all") return;
    fireEvent.pointerMove(link, { pointerType: "mouse" });
    const details = await screen.findByRole("dialog", { name: "Thread details" });
    // The card still describes the limit, but the status is the thread's own.
    expect(await within(details).findByText(/You've hit your session limit/)).toBeDefined();
    expect(within(details).getByText(`Status: ${status}`)).toBeDefined();
  });

  it.each([
    ["only a limit", {}, true],
    ["a limit and a question", asks, false],
  ] as const)("gives a card's limit label its own width only while it shows (%s)", async (_case, overrides, shown) => {
    const { slot } = mount({ overrides });
    const link = await screen.findByRole("link", { name: "Limited work" });
    await waitFor(() => expect(slot.inspection.rpcCalls.some((call) => call.method === "getThreadLimits")).toBe(true));
    await act(async () => {});
    const classes = link.closest("li")!.querySelector(".group\\/status-slot")!.className.split(" ");
    expect(screen.queryByText("Limit reached") !== null).toBe(shown);
    expect(classes.includes("[&_[data-limit-control]]:static")).toBe(shown);
    // At rest the label stays in flow, so the title truncates before it.
    expect(classes).not.toContain("[&_[role=status]]:absolute");
  });

  it("names the limit for a subthread in its parent's hover card", async () => {
    mount({ child: true });
    fireEvent.click(await screen.findByRole("button", { name: /^1 child thread/ }));
    await screen.findByText("Limit reached");
    fireEvent.pointerMove(screen.getByRole("link", { name: "Parent work" }), { pointerType: "mouse" });
    const details = await screen.findByRole("dialog", { name: "Thread details" });
    fireEvent.click(within(details).getByRole("button", { name: "Subthreads (1)" }));
    expect(within(details).getByRole("list", { name: "Subthreads" }).textContent).toContain("codex · Limit reached");
  });

  it("reconciles a schedule changed by another client after reconnecting", async () => {
    const { slot, setState } = mount();
    await screen.findByText("Limit reached");
    await slot.behavior.setRealtimeConnectionState("reconnecting");
    setState(scheduled);
    await slot.behavior.setRealtimeConnectionState("connected");
    expect(await screen.findByText("Scheduled · 5pm")).toBeDefined();
    fireEvent.pointerMove(screen.getByRole("link", { name: "Limited work" }), { pointerType: "mouse" });
    const tooltip = await screen.findByRole("dialog", { name: "Thread details" });
    expect(within(tooltip).getByText(/You've hit your session limit/)).toBeDefined();
  });
});
