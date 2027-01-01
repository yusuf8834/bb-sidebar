import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { PluginCommandContext, PluginCommandRegistration } from "@get-bb/plugin-sdk/app";
import { renderReadyInbox, thread, toastMocks, loadInboxApp } from "./test-inbox";
import { registerThreadCommands, type ThreadCommandRequest } from "./lib/thread-commands";
import { BROWSER_EVENTS } from "./lib/browser-events";
import { STORAGE_KEYS } from "./lib/storage-keys";
import { LIFECYCLE_TAG } from "./rpc-tags";
import { DEFAULT_SNOOZE_PRESET_CONFIG, parseConfiguredSnoozePresets, resolveConfiguredSnoozePreset } from "./lifecycle";

await loadInboxApp();

const HOUR_MS = 60 * 60_000;
const NOTHING_RECLAIMED = { closedTerminals: 0, keptTerminals: 0, stoppedRuntime: false };

type Shelf = "snoozed" | "settled" | "parked";
const SHELF_REGION = { snoozed: "Snoozed", settled: "Settled", parked: "Parked" } as const;

/** A saved lifecycle row that puts the thread on `shelf`. */
function shelved(threadId: string, shelf: Shelf) {
  const now = Date.now();
  return {
    threadId,
    parkedAt: shelf === "parked" ? now : null,
    settledAt: shelf === "settled" ? now : null,
    snoozedUntil: shelf === "snoozed" ? now + HOUR_MS : null,
    snoozedAt: shelf === "snoozed" ? now : null,
  };
}

function shelfRpc() {
  return {
    snooze: vi.fn((_input: unknown) => ({ ok: true, reclaim: NOTHING_RECLAIMED })),
    park: vi.fn((_input: unknown) => ({ ok: true, reclaim: NOTHING_RECLAIMED })),
    settle: vi.fn((_input: unknown) => ({ ok: true, reclaim: NOTHING_RECLAIMED })),
    unsettle: vi.fn((_input: unknown) => ({ ok: true })),
    resume: vi.fn((_input: unknown) => ({ ok: true })),
  };
}

// Register directly: the test harness of bb 0.49.0, the minimum host, has no `app.commands`.
function paletteCommands() {
  const commands = new Map<string, PluginCommandRegistration>();
  registerThreadCommands({ register: (command) => commands.set(command.id, command) });
  const context = (threadId: string | null) => ({ threadId, projectId: null }) as PluginCommandContext;
  return {
    titles: () => [...commands.values()].map((command) => command.title),
    isAvailable: (id: string, threadId: string | null) => commands.get(id)!.isAvailable!(context(threadId)),
    run: (id: string, threadId: string) => commands.get(id)!.run(context(threadId)),
  };
}

describe("palette thread commands", () => {
  it("lists one self-identifying command per default preset and shelf action", () => {
    expect(paletteCommands().titles()).toEqual([
      "BB Sidebar: Snooze this thread for 1 hour",
      "BB Sidebar: Snooze this thread for 5 hours",
      "BB Sidebar: Snooze this thread until this evening",
      "BB Sidebar: Snooze this thread until tomorrow morning",
      "BB Sidebar: Snooze this thread until next week",
      "BB Sidebar: Snooze this thread until a date and time…",
      "BB Sidebar: Unsnooze this thread",
      "BB Sidebar: Settle this thread",
      "BB Sidebar: Un-settle this thread",
      "BB Sidebar: Park this thread",
      "BB Sidebar: Resume this thread",
    ]);
  });

  it("takes each wake time from the default snooze presets", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 10, 9, 12, 0));
    const requests: ThreadCommandRequest[] = [];
    const capture = (event: Event) => {
      event.preventDefault();
      requests.push((event as CustomEvent<ThreadCommandRequest>).detail);
    };
    window.addEventListener(BROWSER_EVENTS.threadCommand, capture);
    const commands = paletteCommands();
    for (const id of ["snooze-1h", "snooze-5h", "snooze-evening", "snooze-tomorrow", "snooze-next-week"]) {
      commands.run(id, "thr_1");
    }
    window.removeEventListener(BROWSER_EVENTS.threadCommand, capture);

    const defaults = parseConfiguredSnoozePresets(DEFAULT_SNOOZE_PRESET_CONFIG);
    expect(requests).toEqual(
      defaults.map((preset) => ({
        kind: "snooze",
        threadId: "thr_1",
        snoozedUntil: resolveConfiguredSnoozePreset(preset),
      })),
    );
    expect(requests[1]).toMatchObject({ snoozedUntil: Date.now() + 5 * HOUR_MS });
  });

  it("hides the commands without a thread in view, and this evening once it has passed", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 10, 9, 17, 0));
    const commands = paletteCommands();
    expect(commands.isAvailable("snooze-1h", null)).toBe(false);
    for (const id of ["snooze-pick", "unsnooze", "settle", "unsettle", "park", "resume"]) {
      expect(commands.isAvailable(id, null)).toBe(false);
      expect(commands.isAvailable(id, "thr_1")).toBe(true);
    }
    expect(commands.isAvailable("snooze-evening", "thr_1")).toBe(true);

    vi.setSystemTime(new Date(2026, 10, 9, 19, 0));
    expect(commands.isAvailable("snooze-evening", "thr_1")).toBe(false);
    expect(commands.isAvailable("snooze-tomorrow", "thr_1")).toBe(true);
  });

  it("snoozes the thread in view through the inbox", async () => {
    let wakeAt = 0;
    renderReadyInbox({
      threads: [thread({ id: "quiet", title: "Quiet thread" })],
      rpc: {
        snooze: (input) => {
          wakeAt = (input as { snoozedUntil: number }).snoozedUntil;
          return { ok: true, reclaim: { closedTerminals: 0, keptTerminals: 0, stoppedRuntime: false } };
        },
      },
    });

    const before = Date.now();
    paletteCommands().run("snooze-1h", "quiet");

    await waitFor(() => expect(toastMocks.success).toHaveBeenCalledWith("Thread snoozed", expect.anything()));
    expect(wakeAt).toBeGreaterThanOrEqual(before + HOUR_MS);
    expect(wakeAt).toBeLessThanOrEqual(Date.now() + HOUR_MS);
  });

  it.each([
    ["is working", { status: "active", indicator: "runtime" }, "Busy thread is still working"],
    ["has a question waiting", { hasPendingInteraction: true }, "Busy thread needs you"],
    ["has a queued message", { queuedWork: "waiting" }, "Busy thread has a queued message"],
  ] as const)("refuses to snooze a thread that %s and says why", async (_reason, overrides, description) => {
    const snooze = vi.fn();
    renderReadyInbox({ threads: [thread({ id: "busy", title: "Busy thread", ...overrides })], rpc: { snooze } });
    await screen.findByRole("link", { name: "Busy thread" });

    paletteCommands().run("snooze-1h", "busy");

    expect(toastMocks.error).toHaveBeenCalledWith("Could not snooze thread", expect.objectContaining({ description }));
    expect(snooze).not.toHaveBeenCalled();
  });

  it("refuses to snooze a thread another plugin marks as running, as the shelve guard does", async () => {
    const snooze = vi.fn((_input: unknown) => ({
      ok: true,
      reclaim: { closedTerminals: 0, keptTerminals: 0, stoppedRuntime: false },
    }));
    renderReadyInbox({
      threads: [thread({ id: "ci", title: "CI work" }), thread({ id: "free", title: "Free work" })],
      sidebarRowStatuses: { ci: { icon: "Loading", label: "Waiting for CI", tone: "running" } },
      rpc: { snooze },
    });
    await screen.findByRole("link", { name: "CI work" });
    const commands = paletteCommands();

    commands.run("snooze-1h", "ci");
    await waitFor(() =>
      expect(toastMocks.error).toHaveBeenCalledWith(
        "Could not snooze thread",
        expect.objectContaining({ description: "CI work is still running: Waiting for CI" }),
      ),
    );
    expect(snooze).not.toHaveBeenCalled();

    // The same command on a thread without that status goes through.
    commands.run("snooze-1h", "free");
    await waitFor(() => expect(snooze).toHaveBeenCalledTimes(1));
    expect(snooze.mock.calls[0]![0]).toMatchObject({ threadId: "free" });
  });

  it("unsnoozes only a snoozed thread", async () => {
    const unsnooze = vi.fn(() => ({ ok: true }));
    renderReadyInbox({
      threads: [thread({ id: "napping", title: "Napping" }), thread({ id: "awake", title: "Awake" })],
      rpc: {
        listLifecycle: () => ({
          rows: [{ threadId: "napping", settledAt: null, snoozedUntil: Date.now() + HOUR_MS, snoozedAt: Date.now() }],
        }),
        unsnooze,
      },
    });
    await screen.findByRole("region", { name: "Snoozed" });
    const commands = paletteCommands();

    commands.run("unsnooze", "awake");
    expect(toastMocks.message).toHaveBeenCalledWith("This thread is not snoozed", expect.anything());
    commands.run("unsnooze", "napping");
    await waitFor(() => expect(unsnooze).toHaveBeenCalledTimes(1));
    expect(unsnooze.mock.calls[0]).toEqual([{ threadId: "napping" }]);
  });

  it("refuses to snooze a child's own row and names the parent that carries it", async () => {
    const snooze = vi.fn();
    renderReadyInbox({
      threads: [
        thread({ id: "parent", title: "Parent work" }),
        thread({ id: "child", title: "Child work", parentThreadId: "parent" }),
      ],
      rpc: { snooze },
    });
    await screen.findByRole("link", { name: "Parent work" });

    paletteCommands().run("snooze-1h", "child");

    expect(toastMocks.error).toHaveBeenCalledWith(
      "Could not snooze thread",
      expect.objectContaining({
        description: "Child work is nested under Parent work. Snooze Parent work to snooze the whole tree.",
      }),
    );
    expect(snooze).not.toHaveBeenCalled();
  });

  it("targets the filtered-out parent and refuses to snooze its child independently", async () => {
    sessionStorage.setItem(STORAGE_KEYS.projectScope.key, JSON.stringify(["proj_1"]));
    const snooze = vi.fn((_input: unknown) => ({
      ok: true,
      reclaim: { closedTerminals: 0, keptTerminals: 0, stoppedRuntime: false },
    }));
    renderReadyInbox({
      threads: [
        thread({ id: "parent", projectId: "proj_2", title: "Parent work" }),
        thread({ id: "child", title: "Child work", parentThreadId: "parent" }),
      ],
      rpc: { snooze },
    });
    // The filtered list shows the child on its own. The palette still uses the whole tree.
    await screen.findByRole("link", { name: "Child work" });
    const commands = paletteCommands();

    expect(screen.queryByText("Parent work")).toBeNull();
    commands.run("snooze-1h", "child");
    expect(toastMocks.error).toHaveBeenCalledWith(
      "Could not snooze thread",
      expect.objectContaining({ description: expect.stringContaining("nested under Parent work") }),
    );
    expect(snooze).not.toHaveBeenCalled();
    commands.run("snooze-1h", "parent");
    await waitFor(() => expect(snooze).toHaveBeenCalledTimes(1));
    expect(snooze.mock.calls[0]![0]).toMatchObject({ threadId: "parent" });
    expect(sessionStorage.getItem(STORAGE_KEYS.projectScope.key)).toBe(JSON.stringify(["proj_1"]));
  });

  it.each(["projectScope", "machineScope"] as const)(
    "wakes the open thread outside %s without changing the filter",
    async (key) => {
      const filter = JSON.stringify([key === "projectScope" ? "proj_1" : "mac"]);
      sessionStorage.setItem(STORAGE_KEYS[key].key, filter);
      const unsnooze = vi.fn(() => ({ ok: true }));
      renderReadyInbox({
        projects: ["proj_1", "proj_2"].map((id) => ({ id, name: id, isPersonal: false, href: "", settingsHref: "" })),
        threads: [
          thread({
            id: "shown",
            title: "Shown",
            host: { id: "mac", name: "Mac", experimental_icon: "machine:laptop:apple" },
          }),
          thread({
            id: "hidden",
            title: "Hidden",
            projectId: "proj_2",
            host: { id: "linux", name: "Linux", experimental_icon: "machine:server:linux" },
          }),
        ],
        rpc: {
          listLifecycle: () => ({
            rows: [
              { threadId: "shown", parkedAt: Date.now(), settledAt: null, snoozedUntil: null, snoozedAt: null },
              {
                threadId: "hidden",
                settledAt: null,
                snoozedUntil: Date.now() + HOUR_MS,
                snoozedAt: Date.now(),
                revision: "saved",
              },
            ],
          }),
          unsnooze,
        },
      });
      await screen.findByRole("region", { name: "Parked" });
      expect(screen.queryByRole("region", { name: "Snoozed" })).toBeNull();
      paletteCommands().run("unsnooze", "hidden");
      await waitFor(() => expect(unsnooze).toHaveBeenCalledWith({ threadId: "hidden", expectedRevision: "saved" }));
      expect(sessionStorage.getItem(STORAGE_KEYS[key].key)).toBe(filter);
    },
  );

  it("still rejects archived and missing targets", async () => {
    const snooze = vi.fn();
    renderReadyInbox({
      threads: [thread({ id: "gone", isArchived: true }), thread({ id: "shown", title: "Shown" })],
      rpc: { snooze },
    });
    await screen.findByRole("link", { name: "Shown" });
    for (const id of ["gone", "missing"]) paletteCommands().run("snooze-1h", id);
    expect(toastMocks.error).toHaveBeenCalledTimes(2);
    expect(toastMocks.error).toHaveBeenCalledWith("This thread is not in the BB Sidebar", expect.anything());
    expect(snooze).not.toHaveBeenCalled();
  });

  it("names the snoozed parent when asked to unsnooze its child", async () => {
    const unsnooze = vi.fn(() => ({ ok: true }));
    renderReadyInbox({
      threads: [
        thread({ id: "parent", title: "Parent work" }),
        thread({ id: "child", title: "Child work", parentThreadId: "parent" }),
      ],
      rpc: {
        listLifecycle: () => ({
          rows: [{ threadId: "parent", settledAt: null, snoozedUntil: Date.now() + HOUR_MS, snoozedAt: Date.now() }],
        }),
        unsnooze,
      },
    });
    await screen.findByRole("region", { name: "Snoozed" });

    paletteCommands().run("unsnooze", "child");

    expect(toastMocks.message).not.toHaveBeenCalledWith("This thread is not snoozed", expect.anything());
    expect(toastMocks.error).toHaveBeenCalledWith(
      "Could not wake thread",
      expect.objectContaining({
        description:
          "Child work is snoozed with Parent work, the thread it is nested under. Wake Parent work to wake the whole tree.",
      }),
    );
    expect(unsnooze).not.toHaveBeenCalled();
  });

  it("does not snooze an already snoozed thread again", async () => {
    const snooze = vi.fn();
    renderReadyInbox({
      threads: [thread({ id: "napping", title: "Napping" })],
      rpc: {
        listLifecycle: () => ({
          rows: [{ threadId: "napping", settledAt: null, snoozedUntil: Date.now() + HOUR_MS, snoozedAt: Date.now() }],
        }),
        snooze,
      },
    });
    await screen.findByRole("region", { name: "Snoozed" });

    paletteCommands().run("snooze-5h", "napping");

    expect(toastMocks.message).toHaveBeenCalledWith("This thread is already snoozed", expect.anything());
    expect(snooze).not.toHaveBeenCalled();
  });

  it.each([
    { id: "settle", method: "settle", from: null, message: "Thread settled" },
    { id: "settle", method: "settle", from: "parked", message: "Thread settled" },
    { id: "settle", method: "settle", from: "snoozed", message: "Thread settled" },
    { id: "park", method: "park", from: null, message: "Thread parked" },
    { id: "park", method: "park", from: "settled", message: "Thread parked" },
    { id: "unsettle", method: "unsettle", from: "settled", message: "Thread returned to the inbox" },
    { id: "resume", method: "resume", from: "parked", message: "Thread returned to the inbox" },
  ] as const)("runs $id on the thread in view (from shelf: $from)", async ({ id, method, from, message }) => {
    const rpc = shelfRpc();
    renderReadyInbox({
      threads: [thread({ id: "quiet", title: "Quiet thread" })],
      rpc: { listLifecycle: () => ({ rows: from ? [shelved("quiet", from)] : [] }), ...rpc },
    });
    if (from) await screen.findByRole("region", { name: SHELF_REGION[from] });
    else await screen.findByRole("link", { name: "Quiet thread" });

    paletteCommands().run(id, "quiet");

    await waitFor(() => expect(toastMocks.success).toHaveBeenCalledWith(message, expect.anything()));
    expect(rpc[method]).toHaveBeenCalledTimes(1);
    expect(rpc[method].mock.calls[0]![0]).toMatchObject({ threadId: "quiet" });
  });

  it("snoozes the open thread until the date and time picked in the dialog", async () => {
    const rpc = shelfRpc();
    renderReadyInbox({ threads: [thread({ id: "later", title: "Later work" })], rpc });
    await screen.findByRole("link", { name: "Later work" });

    act(() => paletteCommands().run("snooze-pick", "later"));
    const dialog = await screen.findByRole("dialog", { name: "Snooze until" });
    expect(rpc.snooze).not.toHaveBeenCalled();
    fireEvent.change(within(dialog).getByLabelText("Time"), { target: { value: "16:45" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Snooze" }));

    await waitFor(() => expect(toastMocks.success).toHaveBeenCalledWith("Thread snoozed", expect.anything()));
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    expect(rpc.snooze).toHaveBeenCalledWith({
      threadId: "later",
      snoozedUntil: new Date(tomorrow.getFullYear(), tomorrow.getMonth(), tomorrow.getDate(), 16, 45).getTime(),
      replyWhenSaved: true,
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("checks the thread again when the picker is submitted", async () => {
    const rpc = shelfRpc();
    let rows: ReturnType<typeof shelved>[] = [];
    const view = renderReadyInbox({
      threads: [thread({ id: "later", title: "Later work" })],
      rpc: { listLifecycle: () => ({ rows }), ...rpc },
    });
    await screen.findByRole("link", { name: "Later work" });
    act(() => paletteCommands().run("snooze-pick", "later"));
    const dialog = await screen.findByRole("dialog", { name: "Snooze until" });

    // Another client snoozes the thread while the dialog is open.
    rows = [shelved("later", "snoozed")];
    await view.behavior.experimental_invalidateRpc([LIFECYCLE_TAG]);
    await screen.findByRole("region", { name: "Snoozed", hidden: true });
    fireEvent.click(within(dialog).getByRole("button", { name: "Snooze" }));

    expect(toastMocks.message).toHaveBeenCalledWith("This thread is already snoozed", expect.anything());
    expect(rpc.snooze).not.toHaveBeenCalled();
  });

  it.each(["parked", "settled"] as const)("keeps a thread %s elsewhere while the picker was open", async (shelf) => {
    const rpc = shelfRpc();
    let rows: ReturnType<typeof shelved>[] = [];
    const view = renderReadyInbox({
      threads: [thread({ id: "later", title: "Later work" })],
      rpc: { listLifecycle: () => ({ rows }), ...rpc },
    });
    await screen.findByRole("link", { name: "Later work" });
    act(() => paletteCommands().run("snooze-pick", "later"));
    const dialog = await screen.findByRole("dialog", { name: "Snooze until" });

    rows = [shelved("later", shelf)];
    await view.behavior.experimental_invalidateRpc([LIFECYCLE_TAG]);
    await screen.findByRole("region", { name: SHELF_REGION[shelf], hidden: true });
    fireEvent.click(within(dialog).getByRole("button", { name: "Snooze" }));

    expect(toastMocks.error).toHaveBeenCalledWith(
      "Could not snooze thread",
      expect.objectContaining({ description: `Later work is now ${shelf}` }),
    );
    expect(rpc.snooze).not.toHaveBeenCalled();
  });

  it("snoozes a parked thread from the picker", async () => {
    const rpc = shelfRpc();
    renderReadyInbox({
      threads: [thread({ id: "later", title: "Later work" })],
      rpc: { listLifecycle: () => ({ rows: [shelved("later", "parked")] }), ...rpc },
    });
    await screen.findByRole("region", { name: "Parked" });

    act(() => paletteCommands().run("snooze-pick", "later"));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Snooze" }));

    await waitFor(() => expect(rpc.snooze).toHaveBeenCalledTimes(1));
  });

  it("does not open the picker for a thread another plugin marks as running", async () => {
    renderReadyInbox({
      threads: [thread({ id: "ci", title: "CI work" })],
      sidebarRowStatuses: { ci: { icon: "Loading", label: "Waiting for CI", tone: "running" } },
    });
    await screen.findByRole("link", { name: "CI work" });

    act(() => paletteCommands().run("snooze-pick", "ci"));

    expect(toastMocks.error).toHaveBeenCalledWith(
      "Could not snooze thread",
      expect.objectContaining({ description: "CI work is still running: Waiting for CI" }),
    );
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it.each([
    { id: "snooze-pick", shelf: "snoozed" },
    { id: "settle", shelf: "settled" },
    { id: "park", shelf: "parked" },
  ] as const)("says $id has nothing to do on a thread already $shelf", async ({ id, shelf }) => {
    const rpc = shelfRpc();
    renderReadyInbox({
      threads: [thread({ id: "filed", title: "Filed" })],
      rpc: { listLifecycle: () => ({ rows: [shelved("filed", shelf)] }), ...rpc },
    });
    await screen.findByRole("region", { name: SHELF_REGION[shelf] });

    act(() => paletteCommands().run(id, "filed"));

    expect(toastMocks.message).toHaveBeenCalledWith(`This thread is already ${shelf}`, expect.anything());
    expect(screen.queryByRole("dialog")).toBeNull();
    for (const call of Object.values(rpc)) expect(call).not.toHaveBeenCalled();
  });

  it.each([
    { id: "unsettle", shelf: "settled" },
    { id: "resume", shelf: "parked" },
  ] as const)("says $id has nothing to do on a thread that is not $shelf", async ({ id, shelf }) => {
    const rpc = shelfRpc();
    renderReadyInbox({ threads: [thread({ id: "awake", title: "Awake" })], rpc });
    await screen.findByRole("link", { name: "Awake" });

    paletteCommands().run(id, "awake");

    expect(toastMocks.message).toHaveBeenCalledWith(`This thread is not ${shelf}`, expect.anything());
    expect(rpc[id]).not.toHaveBeenCalled();
  });

  it.each([
    { id: "snooze-pick", failure: "Could not snooze thread" },
    { id: "settle", failure: "Could not settle thread" },
    { id: "park", failure: "Could not park thread" },
  ])("refuses $id on a working thread and says why", async ({ id, failure }) => {
    const rpc = shelfRpc();
    renderReadyInbox({
      threads: [thread({ id: "busy", title: "Busy thread", status: "active", indicator: "runtime" })],
      rpc,
    });
    await screen.findByRole("link", { name: "Busy thread" });

    act(() => paletteCommands().run(id, "busy"));

    expect(toastMocks.error).toHaveBeenCalledWith(
      failure,
      expect.objectContaining({ description: "Busy thread is still working" }),
    );
    expect(screen.queryByRole("dialog")).toBeNull();
    for (const call of Object.values(rpc)) expect(call).not.toHaveBeenCalled();
  });

  it.each([
    { id: "snooze-pick", verb: "Snooze" },
    { id: "settle", verb: "Settle" },
    { id: "park", verb: "Park" },
  ])("refuses $id on a child and names its parent", async ({ id, verb }) => {
    const rpc = shelfRpc();
    renderReadyInbox({
      threads: [
        thread({ id: "parent", title: "Parent work" }),
        thread({ id: "child", title: "Child work", parentThreadId: "parent" }),
      ],
      rpc,
    });
    await screen.findByRole("link", { name: "Parent work" });

    act(() => paletteCommands().run(id, "child"));

    const lower = verb.toLowerCase();
    expect(toastMocks.error).toHaveBeenCalledWith(
      `Could not ${lower} thread`,
      expect.objectContaining({
        description: `Child work is nested under Parent work. ${verb} Parent work to ${lower} the whole tree.`,
      }),
    );
    expect(screen.queryByRole("dialog")).toBeNull();
    for (const call of Object.values(rpc)) expect(call).not.toHaveBeenCalled();
  });

  it.each([
    { id: "unsettle", shelf: "settled", verb: "Un-settle" },
    { id: "resume", shelf: "parked", verb: "Resume" },
  ] as const)("names the $shelf parent when asked to $id its child", async ({ id, shelf, verb }) => {
    const rpc = shelfRpc();
    renderReadyInbox({
      threads: [
        thread({ id: "parent", title: "Parent work" }),
        thread({ id: "child", title: "Child work", parentThreadId: "parent" }),
      ],
      rpc: { listLifecycle: () => ({ rows: [shelved("parent", shelf)] }), ...rpc },
    });
    await screen.findByRole("region", { name: SHELF_REGION[shelf] });

    paletteCommands().run(id, "child");

    const lower = verb.toLowerCase();
    expect(toastMocks.error).toHaveBeenCalledWith(
      `Could not ${lower} thread`,
      expect.objectContaining({
        description: `Child work is ${shelf} with Parent work, the thread it is nested under. ${verb} Parent work to ${lower} the whole tree.`,
      }),
    );
    expect(rpc[id]).not.toHaveBeenCalled();
  });

  it("tells the user to open the sidebar when no inbox is mounted", () => {
    paletteCommands().run("snooze-1h", "thr_1");
    expect(toastMocks.error).toHaveBeenCalledWith("Open the BB Sidebar to run this command", expect.anything());
  });
});
