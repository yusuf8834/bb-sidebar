import { describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import type { PluginCommandContext, PluginCommandRegistration } from "@get-bb/plugin-sdk/app";
import { renderReadyInbox, thread, toastMocks, loadInboxApp } from "./test-inbox";
import { registerSnoozeCommands, type SnoozeCommandRequest } from "./lib/snooze-commands";
import { BROWSER_EVENTS } from "./lib/browser-events";
import { STORAGE_KEYS } from "./lib/storage-keys";
import { DEFAULT_SNOOZE_PRESET_CONFIG, parseConfiguredSnoozePresets, resolveConfiguredSnoozePreset } from "./lifecycle";

await loadInboxApp();

const HOUR_MS = 60 * 60_000;

function paletteCommands() {
  const commands = new Map<string, PluginCommandRegistration>();
  registerSnoozeCommands({ register: (command) => commands.set(command.id, command) });
  const context = (threadId: string | null) => ({ threadId, projectId: null }) as PluginCommandContext;
  return {
    titles: () => [...commands.values()].map((command) => command.title),
    isAvailable: (id: string, threadId: string | null) => commands.get(id)!.isAvailable!(context(threadId)),
    run: (id: string, threadId: string) => commands.get(id)!.run(context(threadId)),
  };
}

describe("palette snooze commands", () => {
  it("lists one self-identifying command per default preset and an unsnooze", () => {
    expect(paletteCommands().titles()).toEqual([
      "BB Sidebar: Snooze this thread for 1 hour",
      "BB Sidebar: Snooze this thread for 5 hours",
      "BB Sidebar: Snooze this thread until this evening",
      "BB Sidebar: Snooze this thread until tomorrow morning",
      "BB Sidebar: Snooze this thread until next week",
      "BB Sidebar: Unsnooze this thread",
    ]);
  });

  it("takes each wake time from the default snooze presets", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 10, 9, 12, 0));
    const requests: SnoozeCommandRequest[] = [];
    const capture = (event: Event) => {
      event.preventDefault();
      requests.push((event as CustomEvent<SnoozeCommandRequest>).detail);
    };
    window.addEventListener(BROWSER_EVENTS.snoozeCommand, capture);
    const commands = paletteCommands();
    for (const id of ["snooze-1h", "snooze-5h", "snooze-evening", "snooze-tomorrow", "snooze-next-week"]) {
      commands.run(id, "thr_1");
    }
    window.removeEventListener(BROWSER_EVENTS.snoozeCommand, capture);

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
    expect(commands.isAvailable("unsnooze", null)).toBe(false);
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

  it("tells the user to open the sidebar when no inbox is mounted", () => {
    paletteCommands().run("snooze-1h", "thr_1");
    expect(toastMocks.error).toHaveBeenCalledWith("Open the BB Sidebar to snooze threads", expect.anything());
  });
});
