// @vitest-environment jsdom
import "./test-app-setup";
import { expect, it, vi } from "vitest";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { deferred } from "./test-fixtures";
import { renderSlot } from "./test-slot";
import { SidebarSettings } from "./SidebarSettings";
import { shouldAnimateSettle } from "./lib/settle/motion";
import { STORAGE_KEYS } from "./lib/storage-keys";
import { DEFAULT_SIDEBAR_SETTINGS, type SidebarSettingsValues } from "./sidebar-settings";

Object.defineProperty(Element.prototype, "scrollIntoView", { configurable: true, value: vi.fn() });

const extraRpc = {
  listProjects: () => ({ projects: [] }),
  listProjectIconSettings: () => ({ projects: [] }),
  getProjectColors: () => ({ colors: {} }),
};

function renderSettings({
  initial,
  firstWrite,
}: {
  initial?: Partial<SidebarSettingsValues>;
  firstWrite?: Promise<void>;
} = {}) {
  const store = { settings: { ...DEFAULT_SIDEBAR_SETTINGS, ...initial } };
  const writes: unknown[] = [];
  function save(input: unknown) {
    store.settings = { ...store.settings, ...(input as Partial<SidebarSettingsValues>) };
    return store.settings;
  }

  const slot = renderSlot(
    { component: SidebarSettings },
    {},
    {
      rpc: {
        ...extraRpc,
        getSidebarSettings: () => store.settings,
        updateSidebarSettings: firstWrite
          ? async (input) => {
              writes.push(input);
              if (writes.length === 1) await firstWrite;
              return save(input);
            }
          : (input) => {
              writes.push(input);
              return save(input);
            },
      },
    },
  );
  return { slot, store, writes };
}

it.each([false, true])("drains an edit made during a pending save, unmounted=%s", async (unmount) => {
  const pending = deferred<void>();
  const { slot, store, writes } = renderSettings({ firstWrite: pending.promise });
  await screen.findByRole("switch", { name: "Working shelf" });
  vi.useFakeTimers();
  fireEvent.click(screen.getByRole("switch", { name: "Dock shelves to the bottom" }));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(500);
  });
  expect(writes).toEqual([{ dockShelves: false }]);
  fireEvent.click(screen.getByRole("switch", { name: "Working shelf" }));
  if (unmount) slot.lifecycle.unmount();
  await act(async () => {
    pending.resolve();
  });
  if (!unmount) {
    expect(writes).toEqual([{ dockShelves: false }]);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
  }
  expect(writes).toEqual([{ dockShelves: false }, { workingShelf: true }]);
  expect(store.settings).toMatchObject({ dockShelves: false, workingShelf: true });
});

it("saves a reversal of the same field made while its first write is pending", async () => {
  const pending = deferred<void>();
  const { slot, store, writes } = renderSettings({ firstWrite: pending.promise });
  const toggle = await screen.findByRole("switch", { name: "Working shelf" });
  vi.useFakeTimers();
  fireEvent.click(toggle);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(500);
  });
  fireEvent.click(toggle);
  slot.lifecycle.unmount();
  await act(async () => {
    pending.resolve();
  });
  expect(writes).toEqual([{ workingShelf: true }, { workingShelf: false }]);
  expect(store.settings.workingShelf).toBe(false);
});

it.each([false, true])("preserves an unrelated remote edit, realtime delivered=%s", async (realtime) => {
  const { slot, store, writes } = renderSettings();
  const toggle = await screen.findByRole("switch", { name: "Working shelf" });
  vi.useFakeTimers();
  fireEvent.click(toggle);
  store.settings = { ...store.settings, childSortDirection: "descending" };
  if (realtime) await slot.behavior.emitRealtime("sidebar-settings", {});
  await act(async () => {
    await vi.advanceTimersByTimeAsync(500);
  });
  expect(writes).toEqual([{ workingShelf: true }]);
  expect(store.settings).toMatchObject({ workingShelf: true, childSortDirection: "descending" });
  expect(screen.getByLabelText("Child threads sort direction")).toHaveProperty("value", "descending");
});

it("flushes a valid edit when leaving before the debounce expires", async () => {
  const { slot, store } = renderSettings();
  fireEvent.click(await screen.findByRole("switch", { name: "Working shelf" }));
  slot.lifecycle.unmount();
  await waitFor(() => expect(store.settings.workingShelf).toBe(true));
});

it("removes obsolete archive-preview cache keys before an early save", async () => {
  let stored = { ...DEFAULT_SIDEBAR_SETTINGS };
  localStorage.setItem("bb-sidebar:settings-cache:v1", JSON.stringify({ ...stored, archivedShelfEnabled: true }));
  const pending = deferred<SidebarSettingsValues>();
  const writes: unknown[] = [];
  renderSlot(
    { component: SidebarSettings },
    {},
    {
      rpc: {
        ...extraRpc,
        getSidebarSettings: () => pending.promise,
        updateSidebarSettings: (input) => {
          expect(input).not.toHaveProperty("archivedShelfEnabled");
          writes.push(input);
          stored = { ...stored, ...(input as Partial<SidebarSettingsValues>) };
          return stored;
        },
      },
    },
  );
  fireEvent.click(await screen.findByRole("switch", { name: "Working shelf" }));
  await waitFor(() => expect(writes).toEqual([{ workingShelf: true }]));
  await act(async () => {
    pending.resolve(DEFAULT_SIDEBAR_SETTINGS);
  });
  expect(screen.getByRole("switch", { name: "Working shelf" }).getAttribute("aria-checked")).toBe("true");
  expect(JSON.parse(localStorage.getItem("bb-sidebar:settings-cache:v1")!)).not.toHaveProperty("archivedShelfEnabled");
});

it("keeps the typing debounce when an earlier settings save finishes", async () => {
  // The days field shows only while quiet threads settle automatically.
  const pending = deferred<void>();
  const { writes } = renderSettings({ initial: { autoSettleInactive: true }, firstWrite: pending.promise });
  const toggle = await screen.findByRole("switch", { name: "Working shelf" });
  vi.useFakeTimers();
  fireEvent.click(toggle);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(500);
  });
  const days = screen.getByLabelText("Days before auto-settle");
  fireEvent.change(days, { target: { value: "1" } });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(10);
    pending.resolve();
  });
  expect(writes).toEqual([{ workingShelf: true }]);
  fireEvent.change(days, { target: { value: "12" } });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(499);
  });
  expect(writes).toHaveLength(1);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1);
  });
  expect(writes).toEqual([{ workingShelf: true }, { autoSettleAfterDays: 12 }]);
});

it("replaces the compact switch with a thread display choice", async () => {
  const { store, writes } = renderSettings();
  const picker = await screen.findByRole("combobox", { name: "Thread display" });
  const projectIconOnly = () => screen.queryByRole("switch", { name: "Hide project names in compact cards" });
  expect(projectIconOnly()).toBeNull();
  expect(screen.queryByRole("switch", { name: "Compact working threads" })).toBeNull();
  expect(picker).toHaveProperty("value", "full");
  fireEvent.keyDown(picker, { key: "Enter" });
  expect(screen.getAllByRole("option").map((option) => option.getAttribute("aria-label"))).toEqual([
    "Full cards",
    "Compact working threads",
    "Compact all threads",
  ]);
  expect(
    screen.getByRole("option", { name: "Full cards", description: "Show each thread on three lines." }),
  ).toBeDefined();
  fireEvent.click(screen.getByRole("option", { name: "Compact working threads" }));
  expect(projectIconOnly()?.getAttribute("aria-checked")).toBe("false");
  const twoLines = () => screen.getByRole("switch", { name: "Use two lines in narrow windows" });
  expect(twoLines().getAttribute("aria-checked")).toBe("false");
  await waitFor(() => expect(writes).toEqual([{ threadDisplay: "compact-working" }]));
  // The Compact all options appear only with that choice.
  expect(screen.queryByRole("switch", { name: "Keep pinned threads full" })).toBeNull();
  fireEvent.keyDown(picker, { key: "Enter" });
  fireEvent.click(screen.getByRole("option", { name: "Compact all threads" }));
  fireEvent.click(await screen.findByRole("switch", { name: "Keep pinned threads full" }));
  fireEvent.click(screen.getByRole("switch", { name: "Keep woken threads full" }));
  fireEvent.click(projectIconOnly()!);
  fireEvent.click(twoLines());
  await waitFor(() =>
    expect(store.settings).toMatchObject({
      threadDisplay: "compact-all",
      compactProjectIconOnly: true,
      useTwoLinesOnPhones: true,
      keepPinnedThreadsFull: true,
      keepWokeThreadsFull: true,
    }),
  );
});

it("reports a failed two-line layout save in Appearance", async () => {
  const pending = deferred<void>();
  const { writes, store } = renderSettings({ firstWrite: pending.promise, initial: { threadDisplay: "compact-all" } });
  const appearance = within(await screen.findByRole("region", { name: "Appearance" }));
  fireEvent.click(appearance.getByRole("switch", { name: "Use two lines in narrow windows" }));
  await waitFor(() => expect(writes).toEqual([{ useTwoLinesOnPhones: true }]));
  pending.reject(new Error("Offline"));
  expect(await appearance.findByText("Not saved")).toBeDefined();
  expect(store.settings.useTwoLinesOnPhones).toBe(false);
});

it("offers archiving settled threads, off by default, with a validated day count", async () => {
  const { writes } = renderSettings();
  const toggle = await screen.findByRole("switch", { name: "Archive settled threads" });
  expect(toggle.getAttribute("aria-checked")).toBe("false");
  expect(screen.queryByLabelText("Days before auto-archive")).toBeNull();
  expect(screen.queryByRole("switch", { name: "Include threads already settled" })).toBeNull();
  fireEvent.click(toggle);
  const include = screen.getByRole("switch", { name: "Include threads already settled" });
  expect(include.getAttribute("aria-checked")).toBe("false");
  expect(
    screen.getByText(
      "Count time already settled. Threads past 30 days may be archived at the next check. When off, the wait starts when you enable archiving.",
    ),
  ).toBeTruthy();
  const days = screen.getByLabelText("Days before auto-archive");
  expect(days).toHaveProperty("value", "30");
  await waitFor(() => expect(writes).toEqual([{ autoArchiveSettled: true }]));
  fireEvent.change(days, { target: { value: "400" } });
  expect(await screen.findByText("Enter a whole number from 1 to 365.")).toBeTruthy();
  fireEvent.change(days, { target: { value: "14" } });
  await waitFor(() => expect(writes).toEqual([{ autoArchiveSettled: true }, { autoArchiveAfterDays: 14 }]));
  fireEvent.click(include);
  await waitFor(() =>
    expect(writes).toEqual([
      { autoArchiveSettled: true },
      { autoArchiveAfterDays: 14 },
      { autoArchiveIncludeSettled: true },
    ]),
  );
});

it("overrides reduced motion for Settle only on this device until switched off", async () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  const toggle = () => screen.findByRole("switch", { name: "Play Settle animations with Reduce Motion" });
  const first = renderSettings();
  expect((await toggle()).getAttribute("aria-checked")).toBe("false");
  expect(shouldAnimateSettle()).toBe(false);
  fireEvent.click(await toggle());
  expect(shouldAnimateSettle()).toBe(true);
  first.slot.lifecycle.unmount();
  expect(first.writes).toEqual([]);

  const second = renderSettings();
  expect((await toggle()).getAttribute("aria-checked")).toBe("true");
  fireEvent.click(await toggle());
  expect(shouldAnimateSettle()).toBe(false);
  second.slot.lifecycle.unmount();
  expect(second.writes).toEqual([]);
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  expect(shouldAnimateSettle()).toBe(true);
});

it("ignores a malformed Settle motion override", () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  localStorage.setItem(STORAGE_KEYS.settleWithReducedMotion.key, "invalid");
  expect(shouldAnimateSettle()).toBe(false);
});

it("defaults to Random and saves a fixed animation or Random as the preference", async () => {
  const { writes } = renderSettings();
  const picker = await screen.findByRole<HTMLButtonElement>("combobox", { name: "Settle animation" });
  expect(picker.value).toBe("random");
  fireEvent.keyDown(picker, { key: "Enter" });
  expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual([
    "Green sweep",
    "Ink check",
    "Pneumatic tube",
    "Rubber stamp",
    "Origami crane",
    "Wrecking crew",
    "Event horizon",
    "Heavenly paperwork",
    "Random",
    "None",
  ]);
  fireEvent.click(screen.getByRole("option", { name: "Green sweep" }));
  await waitFor(() => expect(writes).toEqual([{ settleAnimation: "sweep" }]));
  fireEvent.keyDown(picker, { key: "Enter" });
  fireEvent.click(screen.getByRole("option", { name: "Random" }));
  await waitFor(() => expect(writes).toEqual([{ settleAnimation: "sweep" }, { settleAnimation: "random" }]));
});

it("saves None and hides the Reduce Motion switch while it is chosen", async () => {
  const { writes } = renderSettings();
  const picker = await screen.findByRole("combobox", { name: "Settle animation" });
  const override = { name: "Play Settle animations with Reduce Motion" };
  expect(screen.getByRole("switch", override)).toBeTruthy();
  fireEvent.keyDown(picker, { key: "Enter" });
  fireEvent.click(screen.getByRole("option", { name: "None" }));
  expect(screen.queryByRole("switch", override)).toBeNull();
  await waitFor(() => expect(writes).toEqual([{ settleAnimation: "none" }]));
  fireEvent.keyDown(picker, { key: "Enter" });
  fireEvent.click(screen.getByRole("option", { name: "Random" }));
  expect(screen.getByRole("switch", override)).toBeTruthy();
});

it("keeps invalid shortcuts editable while saving unrelated changes, including on exit", async () => {
  const { slot, writes } = renderSettings();
  const shortcuts = await screen.findByLabelText("Snooze shortcuts");
  vi.useFakeTimers();
  fireEvent.click(screen.getByRole("switch", { name: "Show side chats as children" }));
  fireEvent.change(shortcuts, { target: { value: "later" } });
  await act(async () => vi.advanceTimersByTimeAsync(500));
  expect(writes).toEqual([{ showSideChatsAsChildren: false }]);
  expect(shortcuts).toHaveProperty("value", "later");
  expect(shortcuts.getAttribute("aria-invalid")).toBe("true");
  expect(screen.getByRole("region", { name: "Child threads" }).textContent).toContain("Saved");
  await slot.behavior.emitRealtime("sidebar-settings", {});
  expect(shortcuts).toHaveProperty("value", "later");
  fireEvent.change(shortcuts, { target: { value: "1h," + " ".repeat(500) + "2h" } });
  expect(shortcuts.getAttribute("aria-invalid")).toBe("true");
  fireEvent.click(screen.getByRole("switch", { name: "Working shelf" }));
  slot.lifecycle.unmount();
  await act(async () => vi.runOnlyPendingTimersAsync());
  expect(writes).toEqual([{ showSideChatsAsChildren: false }, { workingShelf: true }]);
});

it("holds each invalid rule until its own threshold is corrected", async () => {
  const { writes } = renderSettings();
  await screen.findByRole("switch", { name: "Settle quiet threads" });
  vi.useFakeTimers();
  const toggle = (name: string) => fireEvent.click(screen.getByRole("switch", { name }));
  const edit = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  toggle("Settle quiet threads");
  edit("Days before auto-settle", "91");
  toggle("Archive settled threads");
  toggle("Include threads already settled");
  edit("Days before auto-archive", "0");
  toggle("Inactive shelf");
  toggle("Keep unread threads in Active");
  edit("Hours before inactive", "800");
  toggle("Working shelf");
  await act(async () => vi.advanceTimersByTimeAsync(500));
  expect(writes).toEqual([{ workingShelf: true }]);
  edit("Days before auto-settle", "10");
  await act(async () => vi.advanceTimersByTimeAsync(500));
  expect(writes).toEqual([{ workingShelf: true }, { autoSettleInactive: true, autoSettleAfterDays: 10 }]);
  edit("Days before auto-archive", "20");
  edit("Hours before inactive", "12");
  await act(async () => vi.advanceTimersByTimeAsync(500));
  expect(writes[2]).toEqual({
    autoArchiveSettled: true,
    autoArchiveIncludeSettled: true,
    autoArchiveAfterDays: 20,
    inactiveThreadsEnabled: true,
    keepUnreadThreadsActive: false,
    inactiveAfterHours: 12,
  });
});

it("keeps the compact project-name switch with the Working shelf when full cards are selected", async () => {
  const { writes } = renderSettings();
  const working = await screen.findByRole("switch", { name: "Working shelf" });
  const shelves = within(screen.getByRole("region", { name: "Shelves" }));
  const appearance = within(screen.getByRole("region", { name: "Appearance" }));
  const names = { name: "Hide project names in compact cards" };
  fireEvent.click(working);
  expect(appearance.queryByRole("switch", names)).toBeNull();
  fireEvent.click(shelves.getByRole("switch", names));
  await waitFor(() => expect(writes).toEqual([{ workingShelf: true, compactProjectIconOnly: true }]));
  await waitFor(() => expect(shelves.getByRole("status").textContent).toBe("Saved"));
  expect(appearance.getByRole("status").textContent).toBe("");
  fireEvent.click(working);
  expect(screen.queryByRole("switch", names)).toBeNull();
  fireEvent.click(working);
  expect(shelves.getByRole("switch", names).getAttribute("aria-checked")).toBe("true");

  fireEvent.keyDown(appearance.getByRole("combobox", { name: "Thread display" }), { key: "Enter" });
  fireEvent.click(screen.getByRole("option", { name: "Compact all threads" }));
  expect(shelves.queryByRole("switch", names)).toBeNull();
  const shared = appearance.getByRole("switch", names);
  expect(shared.getAttribute("aria-checked")).toBe("true");
  fireEvent.click(working);
  expect(appearance.getByRole("switch", names)).toBe(shared);
});

it("offers compact pinned threads for full and compact-working views without duplicating project names", async () => {
  const { store, writes } = renderSettings();
  const compactPinned = await screen.findByRole("switch", { name: "Compact pinned threads" });
  const shelves = within(screen.getByRole("region", { name: "Shelves" }));
  const appearance = within(screen.getByRole("region", { name: "Appearance" }));
  const names = { name: "Hide project names in compact cards" };

  expect(compactPinned.getAttribute("aria-checked")).toBe("false");
  expect(screen.queryByRole("switch", names)).toBeNull();

  fireEvent.click(compactPinned);
  expect(appearance.getByRole("switch", names)).toBeTruthy();
  await waitFor(() => expect(writes).toEqual([{ compactPinnedThreads: true }]));
  expect(store.settings.compactPinnedThreads).toBe(true);

  const working = shelves.getByRole("switch", { name: "Working shelf" });
  fireEvent.click(working);
  expect(shelves.queryByRole("switch", names)).toBeNull();
  fireEvent.click(appearance.getByRole("switch", names));
  await waitFor(() =>
    expect(writes).toEqual([{ compactPinnedThreads: true }, { workingShelf: true, compactProjectIconOnly: true }]),
  );
  await waitFor(() => expect(appearance.getByRole("status").textContent).toBe("Saved"));
  expect(shelves.getByRole("status").textContent).toBe("");

  fireEvent.click(compactPinned);
  expect(appearance.queryByRole("switch", names)).toBeNull();
  expect(shelves.getByRole("switch", names).getAttribute("aria-checked")).toBe("true");

  const picker = appearance.getByRole("combobox", { name: "Thread display" });
  fireEvent.keyDown(picker, { key: "Enter" });
  fireEvent.click(screen.getByRole("option", { name: "Compact working threads" }));
  expect(appearance.getByRole("switch", { name: "Compact pinned threads" })).toBeTruthy();
  expect(appearance.queryByRole("switch", { name: "Keep pinned threads full" })).toBeNull();

  fireEvent.keyDown(picker, { key: "Enter" });
  fireEvent.click(screen.getByRole("option", { name: "Compact all threads" }));
  expect(appearance.queryByRole("switch", { name: "Compact pinned threads" })).toBeNull();
  expect(appearance.getByRole("switch", { name: "Keep pinned threads full" })).toBeTruthy();
});
