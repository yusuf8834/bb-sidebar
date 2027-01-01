import { describe, expect, it, onTestFinished, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { cacheSidebarSettings } from "./sidebar-settings";
import { STORAGE_KEYS } from "./lib/storage-keys";
import {
  renderReadyInbox,
  defaultSidebarSettings,
  deferred,
  toastMocks,
  SETTLED_NOTHING,
  thread,
  statusSlotParts,
  nestedInteractiveControls,
  loadInboxApp,
} from "./test-inbox";

await loadInboxApp();

describe("parking threads", () => {
  it("snoozes to a picked date and time from the snooze menu", async () => {
    const snooze = vi.fn(() => ({ ok: true }));
    renderReadyInbox({ threads: [thread({ id: "thr_pick", title: "Later work" })], rpc: { snooze } });

    fireEvent.keyDown(await screen.findByRole("combobox", { name: "Snooze thread" }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("option", { name: "Pick date & time…" }));
    const dialog = await screen.findByRole("dialog", { name: "Snooze until" });
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    expect(within(dialog).getByText(/^Wakes /)).toBeDefined();

    const time = within(dialog).getByLabelText("Time");
    fireEvent.change(time, { target: { value: "" } });
    expect(within(dialog).getByText("Enter a time.")).toBeDefined();
    expect(within(dialog).getByRole("button", { name: "Snooze" }).hasAttribute("disabled")).toBe(true);

    fireEvent.change(time, { target: { value: "16:45" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Snooze" }));
    await waitFor(() =>
      expect(snooze).toHaveBeenCalledWith({
        threadId: "thr_pick",
        snoozedUntil: new Date(tomorrow.getFullYear(), tomorrow.getMonth(), tomorrow.getDate(), 16, 45).getTime(),
        replyWhenSaved: true,
      }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  // jsdom cannot evaluate `@media (hover: none)`, so the regression this
  // guards — a touch layout that faded the status out behind the park actions
  // — only shows in the class contract. The structural half is asserted too:
  // status and actions are rendered together, and neither is hidden.
  it("keeps the status beside the touch park actions instead of fading it out", async () => {
    const minute = Math.floor(Date.now() / 60_000) * 60_000;
    const parkable = [
      ["Touch failed", "unread-error", "Failed"],
      ["Touch unread", "unread-success", "Unread"],
      // A question bb reports without a pending interaction is still parkable.
      ["Touch asked", "waiting-for-input", "Needs you"],
      ["Touch idle", "none", "4m"],
    ] as const;
    renderReadyInbox({
      threads: parkable.map(([title, indicator]) =>
        thread({
          id: title,
          title,
          indicator,
          updatedAt: minute - 4 * 60_000,
        }),
      ),
    });

    await screen.findByText("Touch failed");
    for (const [title, , statusText] of parkable) {
      const row = screen.getByText(title).closest("li")!;
      // The actions the touch layout has to sit beside, not on top of.
      expect(within(row).getByRole("combobox", { name: "Snooze thread" })).toBeDefined();
      expect(within(row).getByRole("button", { name: "Settle thread" })).toBeDefined();
      // The card's anchor is a sibling of the controls, not their ancestor.
      expect(nestedInteractiveControls(row)).toEqual([]);

      const { status, statusWrapper, slot, actions } = statusSlotParts(row, statusText);
      expect(actions).not.toBe(statusWrapper);
      expect(status.getAttribute("aria-hidden")).toBeNull();
      expect(status.hasAttribute("hidden")).toBe(false);
      expect(statusWrapper.getAttribute("aria-hidden")).toBeNull();
      // Touch: both spans return to the flow at full opacity, and the slot
      // widens so they sit side by side instead of stacked.
      for (const className of ["[@media(hover:none)]:static", "[@media(hover:none)]:opacity-100"]) {
        expect(statusWrapper.className).toContain(className);
        expect(actions.className).toContain(className);
      }
      expect(slot.className).toContain("[@media(hover:none)]:w-auto");
      expect(slot.className).toContain("[@media(hover:none)]:gap-1.5");
      expect(statusWrapper.className).not.toContain("[@media(hover:none)]:opacity-0");
      // A hover device still trades the status for the actions.
      expect(statusWrapper.className).toContain("[@media(hover:hover)]:group-hover/card:opacity-0");
    }
  });

  // Opening the snooze menu pins the actions open on a hover device by hiding
  // the status. On touch the two already share the row, so the status stays.
  it("keeps the touch status visible while the snooze menu is open", async () => {
    renderReadyInbox({ threads: [thread({ id: "thr_open", title: "Menu open", indicator: "unread-error" })] });

    const row = (await screen.findByText("Menu open")).closest("li")!;
    fireEvent.keyDown(within(row).getByRole("combobox", { name: "Snooze thread" }), { key: "Enter" });
    await screen.findByRole("option", { name: "1 hour" });

    const { statusWrapper } = statusSlotParts(row, "Failed");
    expect(within(row).getByText("Failed")).toBeDefined();
    expect(statusWrapper.className).toContain("opacity-0");
    expect(statusWrapper.className).toContain("[@media(hover:none)]:opacity-100");
  });

  // A working or blocked thread cannot be parked, so it has no actions to
  // share the slot with — but it must still show its status on touch.
  it("keeps the status on rows that offer no park actions", async () => {
    const now = Math.floor(Date.now() / 60_000) * 60_000;
    window.localStorage.setItem("bb-sidebar:working-since:v1", JSON.stringify({ thr_working: now - 5 * 60_000 }));
    renderReadyInbox({
      threads: [
        thread({
          id: "thr_working",
          title: "Still working",
          indicator: "runtime",
          indicatorLabel: "Agent is working",
          updatedAt: now,
        }),
        thread({
          id: "thr_pending",
          title: "Still asking",
          hasPendingInteraction: true,
          indicator: "waiting-for-input",
          updatedAt: now,
        }),
      ],
    });

    await screen.findByText("Still working");
    for (const [title, statusText] of [
      ["Still working", "Working · 5m"],
      ["Still asking", "Needs you"],
    ] as const) {
      const row = screen.getByText(title).closest("li")!;
      expect(within(row).queryByRole("combobox", { name: "Snooze thread" })).toBeNull();
      expect(within(row).queryByRole("button", { name: "Settle thread" })).toBeNull();
      const { status, statusWrapper, slot } = statusSlotParts(row, statusText);
      expect(status.getAttribute("aria-hidden")).toBeNull();
      expect(statusWrapper.className).not.toContain("opacity-0");
      // Intrinsic width with a floor: nothing is layered over the status.
      expect(slot.className).toContain("w-auto");
      expect(slot.className).toContain("min-w-20");
    }
  });

  it("settles a thread when the user clicks Settle", async () => {
    let settled: string | null = null;
    renderReadyInbox({
      threads: [thread({ id: "thr_park", title: "Quiet" })],
      rpc: {
        settle: (input) => {
          settled = (input as { threadId: string }).threadId;
          return { ok: true, reclaim: SETTLED_NOTHING };
        },
      },
    });
    fireEvent.click(await screen.findByLabelText("Settle thread"));
    await waitFor(() => expect(settled).toBe("thr_park"));
  });

  it("explains Random once on success, keeping the terminal reminder and Undo", async () => {
    let reduced = true;
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: reduced && query.includes("reduce"),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    const settle = vi.fn(() => ({
      ok: true,
      reclaim: { ...SETTLED_NOTHING, keptTerminals: 2 },
      undoToken: "cfb8bb71-7a2a-4d81-a3ab-c497bbd3a154",
    }));
    renderReadyInbox({
      threads: [thread({ id: "random", title: "Wrap up" })],
      rpc: { settle },
    });
    const button = await screen.findByLabelText("Settle thread");
    const success = async () => {
      toastMocks.success.mockClear();
      fireEvent.click(button);
      await waitFor(() => expect(toastMocks.success).toHaveBeenCalledWith("Thread settled", expect.anything()));
      return toastMocks.success.mock.calls.find(([message]) => message === "Thread settled")![1];
    };
    expect((await success()).description).toBe("2 terminals left running");
    reduced = false;
    settle.mockImplementationOnce(() => {
      throw new Error("offline");
    });
    fireEvent.click(button);
    await waitFor(() => expect(toastMocks.error).toHaveBeenCalledWith("Could not settle thread", expect.anything()));
    expect(await success()).toMatchObject({
      description: expect.stringContaining("2 terminals left running. Settle animations are random by default."),
      closeButton: true,
      action: { label: "Undo" },
    });
    expect((await success()).description).toBe("2 terminals left running");
  });

  it.each(["sweep", "ink"] as const)(
    "plays the %s on click, before the server answers, unless motion is reduced",
    async (settleAnimation) => {
      for (const reduced of [false, true]) {
        vi.stubGlobal("matchMedia", (query: string) => ({
          matches: reduced && query.includes("reduce"),
          media: query,
          addEventListener: () => {},
          removeEventListener: () => {},
        }));
        onTestFinished(() => {
          vi.unstubAllGlobals();
        });
        const result = deferred<{ ok: true; reclaim: typeof SETTLED_NOTHING }>();
        const settle = vi.fn(() => result.promise);
        cacheSidebarSettings({}, { ...defaultSidebarSettings, inactiveThreadsEnabled: false, settleAnimation });
        const rendered = renderReadyInbox({
          threads: [thread({ id: "thr_park", title: "Quiet" })],
          rpc: { settle },
        });
        const button = await screen.findByLabelText("Settle thread");
        fireEvent.click(button);
        fireEvent.click(button);
        await waitFor(() => expect(settle).toHaveBeenCalledWith({ threadId: "thr_park", replyWhenSaved: true }));
        expect(settle).toHaveBeenCalledTimes(1);
        const animation = document.querySelector("[data-settle-overlay]");
        const row = button.closest("li")!;
        expect(row.hasAttribute("inert")).toBe(!reduced);
        expect(toastMocks.success).not.toHaveBeenCalled();

        result.resolve({ ok: true, reclaim: SETTLED_NOTHING });
        await waitFor(() => expect(toastMocks.success).toHaveBeenCalledWith("Thread settled", expect.anything()));
        expect(
          toastMocks.success.mock.calls.find(([message]) => message === "Thread settled")![1].description,
        ).toBeUndefined();
        if (reduced) {
          expect(animation).toBeNull();
        } else {
          expect(animation?.getAttribute("data-settle-overlay")).toBe(settleAnimation);
          expect(!!animation?.querySelector(".bb-sidebar-settle-sweep")).toBe(settleAnimation === "sweep");
          expect(animation?.querySelector("[data-sidebar-thread-id],a[href]")).toBeNull();
          // The answer alone does not cut the animation short.
          expect(animation?.isConnected).toBe(true);
          expect(row.hasAttribute("inert")).toBe(true);
          fireEvent.click(animation!);
          expect(animation?.isConnected).toBe(false);
          await waitFor(() => expect(row.hasAttribute("inert")).toBe(false));
        }
        toastMocks.success.mockClear();
        rendered.unmount();
      }
    },
  );

  it.each([false, true])("settles without an effect when None is chosen (reduced motion: %s)", async (reduced) => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: reduced && query.includes("reduce"),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    // None also wins over this device's choice to play effects with Reduce Motion.
    window.localStorage.setItem(STORAGE_KEYS.settleWithReducedMotion.key, "true");
    cacheSidebarSettings({}, { ...defaultSidebarSettings, inactiveThreadsEnabled: false, settleAnimation: "none" });
    const settle = vi.fn(() => ({ ok: true, reclaim: SETTLED_NOTHING }));
    renderReadyInbox({ threads: [thread({ id: "thr_none", title: "Quiet" })], rpc: { settle } });
    fireEvent.click(await screen.findByLabelText("Settle thread"));
    await waitFor(() => expect(toastMocks.success).toHaveBeenCalledWith("Thread settled", expect.anything()));
    expect(settle).toHaveBeenCalledTimes(1);
    expect(document.querySelector("[data-settle-overlay]")).toBeNull();
    const [, options] = toastMocks.success.mock.calls.find(([message]) => message === "Thread settled")!;
    expect(options.description).toBeUndefined();
  });

  it.each(["ink", "sweep", "paperwork"] as const)(
    "allows an immediate retry after a rejected %s settle",
    async (settleAnimation) => {
      vi.stubGlobal("matchMedia", (media: string) => ({
        media,
        matches: false,
        addEventListener: () => {},
        removeEventListener: () => {},
      }));
      cacheSidebarSettings({}, { ...defaultSidebarSettings, inactiveThreadsEnabled: false, settleAnimation });
      const settle = vi.fn(async () => {
        throw new Error("offline");
      });
      renderReadyInbox({
        threads: [thread({ id: "thr_retry", title: "Retry" })],
        rpc: { settle },
      });
      const button = await screen.findByLabelText("Settle thread");
      for (const count of [1, 2]) {
        fireEvent.click(button);
        await waitFor(() => expect(toastMocks.error).toHaveBeenCalledTimes(count));
        expect(settle).toHaveBeenCalledTimes(count);
        expect(document.querySelector("[data-settle-overlay]")).toBeNull();
        // The row is back in place and can be used again.
        await waitFor(() => expect(button.closest("[inert]")).toBeNull());
        expect(button.closest("li")!.style.visibility).toBe("");
      }
    },
  );

  it("keeps the row's space after a dismissed animation until the settle is confirmed", async () => {
    vi.stubGlobal("matchMedia", (media: string) => ({
      media,
      matches: false,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    cacheSidebarSettings({}, { ...defaultSidebarSettings, inactiveThreadsEnabled: false, settleAnimation: "sweep" });
    const result = deferred<{ ok: true; reclaim: typeof SETTLED_NOTHING }>();
    renderReadyInbox({
      threads: [thread({ id: "thr_slow", title: "Slow" })],
      rpc: { settle: () => result.promise },
    });
    const button = await screen.findByLabelText("Settle thread");
    const row = button.closest("li")!;
    fireEvent.click(button);
    fireEvent.wheel(row);
    expect(document.querySelector("[data-settle-overlay]")).toBeNull();
    await Promise.resolve();
    expect(row.style.visibility).toBe("hidden");

    result.resolve({ ok: true, reclaim: SETTLED_NOTHING });
    await waitFor(() => expect(row.style.visibility).toBe(""));
  });

  it("closes the row's space once the settle is saved, without waiting for slow cleanup", async () => {
    vi.stubGlobal("matchMedia", (media: string) => ({
      media,
      matches: false,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    cacheSidebarSettings({}, { ...defaultSidebarSettings, inactiveThreadsEnabled: false, settleAnimation: "sweep" });
    let settledAt: number | null = null;
    const rendered = renderReadyInbox({
      threads: [thread({ id: "thr_host", title: "Slow host" })],
      rpc: {
        settle: () => {
          settledAt = Date.now();
          return new Promise(() => {});
        },
        listLifecycle: () => ({
          rows:
            settledAt === null
              ? []
              : [{ threadId: "thr_host", settledAt, settledOverride: "settled", snoozedUntil: null, snoozedAt: null }],
        }),
      },
    });
    const button = await screen.findByLabelText("Settle thread");
    const row = button.closest("li")!;
    fireEvent.click(button);
    fireEvent.click(document.querySelector("[data-settle-overlay]")!);
    expect(row.isConnected).toBe(true);
    await rendered.experimental_invalidateRpc(["lifecycle"]);
    await waitFor(() => expect(row.isConnected).toBe(false));
    expect(toastMocks.success).not.toHaveBeenCalled();
  });

  // A raised hand outranks a reported runtime in the slot, and it also
  // outranks any stored shelf: the row stays on Active with no park controls.
  it("prefers a pending question to a running indicator on a parent card", async () => {
    const now = Math.floor(Date.now() / 60_000) * 60_000;
    window.localStorage.setItem("bb-sidebar:working-since:v1", JSON.stringify({ thr_ask: now - 5 * 60_000 }));
    renderReadyInbox({
      threads: [
        thread({
          id: "thr_ask",
          title: "Asking while working",
          hasPendingInteraction: true,
          indicator: "runtime",
          indicatorLabel: "Agent is working",
          updatedAt: now,
        }),
      ],
      // Settled in the store, but a raised hand brings it straight back.
      rpc: {
        listLifecycle: () => ({
          rows: [
            {
              threadId: "thr_ask",
              settledAt: 200,
              snoozedUntil: null,
              snoozedAt: null,
            },
          ],
        }),
      },
    });

    const active = screen.getByRole("region", { name: "Active" });
    const row = (await within(active).findByText("Asking while working")).closest("li")!;
    expect(within(row).getByText("Needs you")).toBeDefined();
    expect(within(row).queryByText(/^Working/)).toBeNull();
    expect(within(row).getByLabelText("Needs you")).toBeDefined();
    expect(within(row).queryByLabelText("Agent is working")).toBeNull();
    expect(screen.queryByRole("region", { name: "Settled" })).toBeNull();
  });

  // Parked rows share the status vocabulary: a settled thread that failed
  // says so rather than falling back to its age.
  it("shows a settled row's status instead of its age", async () => {
    const now = Date.now();
    renderReadyInbox({
      threads: [
        thread({
          id: "thr_settled",
          title: "Settled failure",
          indicator: "unread-error",
          indicatorLabel: "Unread thread failed",
          updatedAt: now - (3 * 3_600_000 + 60_000),
          createdAt: now - (3 * 3_600_000 + 60_000),
          latestAttentionAt: now - (3 * 3_600_000 + 60_000),
        }),
      ],
      rpc: {
        listLifecycle: () => ({
          rows: [
            {
              threadId: "thr_settled",
              settledAt: now,
              snoozedUntil: null,
              snoozedAt: null,
            },
          ],
        }),
      },
    });

    const shelf = await screen.findByRole("region", { name: "Settled" });
    fireEvent.click(within(shelf).getByRole("button", { expanded: false }));
    const row = within(shelf).getByText("Settled failure").closest("li")!;
    expect(within(row).getByText("Failed").className).toContain("text-[color:var(--bb-sidebar-tone-error)]");
    expect(within(row).queryByText("3h")).toBeNull();
    expect(within(row).getByRole("button", { name: "Un-settle thread" })).toBeDefined();
  });

  it("keeps the last usable view when lifecycle refresh fails", async () => {
    renderReadyInbox({
      threads: [thread({ id: "thr_available", title: "Still available" })],
      rpc: {
        listLifecycle: () => Promise.reject(new Error("backend reloading")),
      },
    });

    expect(screen.getByText("Still available")).toBeDefined();
    await waitFor(() => expect(screen.getByText("Still available")).toBeDefined());
  });
});
