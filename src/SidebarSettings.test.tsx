// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { renderSlot } from "./test-slot";
import { SidebarSettings } from "./SidebarSettings";
import { DEFAULT_SIDEBAR_SETTINGS, type SidebarSettingsValues } from "./sidebar-settings";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.useRealTimers();
});
const extraRpc = {
  listProjects: () => ({ projects: [] }),
  listProjectIconSettings: () => ({ projects: [] }),
  getProjectColors: () => ({ colors: {} }),
};

it.each([false, true])("drains an edit made during a pending save, unmounted=%s", async (unmount) => {
  let stored = { ...DEFAULT_SIDEBAR_SETTINGS };
  const pending = deferred<void>();
  const writes: Partial<SidebarSettingsValues>[] = [];
  const slot = renderSlot(
    { component: SidebarSettings },
    {},
    {
      rpc: {
        ...extraRpc,
        getSidebarSettings: () => stored,
        updateSidebarSettings: async (input) => {
          writes.push(input as Partial<SidebarSettingsValues>);
          if (writes.length === 1) await pending.promise;
          stored = { ...stored, ...(input as Partial<SidebarSettingsValues>) };
          return stored;
        },
      },
    },
  );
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
  expect(stored).toMatchObject({ dockShelves: false, workingShelf: true });
});

it("saves a reversal of the same field made while its first write is pending", async () => {
  let stored = { ...DEFAULT_SIDEBAR_SETTINGS };
  const pending = deferred<void>();
  const writes: unknown[] = [];
  const slot = renderSlot(
    { component: SidebarSettings },
    {},
    {
      rpc: {
        ...extraRpc,
        getSidebarSettings: () => stored,
        updateSidebarSettings: async (input) => {
          writes.push(input);
          if (writes.length === 1) await pending.promise;
          stored = { ...stored, ...(input as Partial<SidebarSettingsValues>) };
          return stored;
        },
      },
    },
  );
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
  expect(stored.workingShelf).toBe(false);
});

it.each([false, true])("preserves an unrelated remote edit, realtime delivered=%s", async (realtime) => {
  let stored = { ...DEFAULT_SIDEBAR_SETTINGS };
  const writes: unknown[] = [];
  const slot = renderSlot(
    { component: SidebarSettings },
    {},
    {
      rpc: {
        ...extraRpc,
        getSidebarSettings: () => stored,
        updateSidebarSettings: (input) => {
          writes.push(input);
          stored = { ...stored, ...(input as Partial<SidebarSettingsValues>) };
          return stored;
        },
      },
    },
  );
  const toggle = await screen.findByRole("switch", { name: "Working shelf" });
  vi.useFakeTimers();
  fireEvent.click(toggle);
  stored = { ...stored, childSortDirection: "descending" };
  if (realtime) await slot.behavior.emitRealtime("sidebar-settings", {});
  await act(async () => {
    await vi.advanceTimersByTimeAsync(500);
  });
  expect(writes).toEqual([{ workingShelf: true }]);
  expect(stored).toMatchObject({ workingShelf: true, childSortDirection: "descending" });
  expect(screen.getByLabelText("Child threads sort direction")).toHaveProperty("value", "descending");
});

it("flushes a valid edit when leaving before the debounce expires", async () => {
  let stored = { ...DEFAULT_SIDEBAR_SETTINGS };
  const slot = renderSlot(
    { component: SidebarSettings },
    {},
    {
      rpc: {
        ...extraRpc,
        getSidebarSettings: () => stored,
        updateSidebarSettings: (input) => {
          stored = { ...stored, ...(input as Partial<SidebarSettingsValues>) };
          return stored;
        },
      },
    },
  );
  fireEvent.click(await screen.findByRole("switch", { name: "Working shelf" }));
  slot.lifecycle.unmount();
  await waitFor(() => expect(stored.workingShelf).toBe(true));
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
  let stored = { ...DEFAULT_SIDEBAR_SETTINGS, autoSettleInactive: true };
  const pending = deferred<void>();
  const writes: unknown[] = [];
  renderSlot(
    { component: SidebarSettings },
    {},
    {
      rpc: {
        ...extraRpc,
        getSidebarSettings: () => stored,
        updateSidebarSettings: async (input) => {
          writes.push(input);
          if (writes.length === 1) await pending.promise;
          stored = { ...stored, ...(input as Partial<SidebarSettingsValues>) };
          return stored;
        },
      },
    },
  );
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
  let stored = { ...DEFAULT_SIDEBAR_SETTINGS };
  const writes: Partial<SidebarSettingsValues>[] = [];
  renderSlot(
    { component: SidebarSettings },
    {},
    {
      rpc: {
        ...extraRpc,
        getSidebarSettings: () => stored,
        updateSidebarSettings: (input) => {
          writes.push(input as Partial<SidebarSettingsValues>);
          stored = { ...stored, ...(input as Partial<SidebarSettingsValues>) };
          return stored;
        },
      },
    },
  );
  const picker = await screen.findByRole("combobox", { name: "Thread display" });
  const projectIconOnly = screen.getByRole("switch", { name: "Hide project names in compact cards" });
  expect(projectIconOnly.getAttribute("aria-checked")).toBe("false");
  expect(screen.queryByRole("switch", { name: "Compact working threads" })).toBeNull();
  expect([...(picker as HTMLSelectElement).options].map((option) => option.textContent)).toEqual([
    "Full cards",
    "Compact working threads",
    "Compact all threads",
  ]);
  expect((picker as HTMLSelectElement).value).toBe("full");
  fireEvent.change(picker, { target: { value: "compact-working" } });
  await waitFor(() => expect(writes).toEqual([{ threadDisplay: "compact-working" }]));
  // The Compact all options appear only with that choice.
  expect(screen.queryByRole("switch", { name: "Keep pinned threads full" })).toBeNull();
  fireEvent.change(picker, { target: { value: "compact-all" } });
  fireEvent.click(await screen.findByRole("switch", { name: "Keep pinned threads full" }));
  fireEvent.click(screen.getByRole("switch", { name: "Keep woken threads full" }));
  fireEvent.click(projectIconOnly);
  await waitFor(() =>
    expect(stored).toMatchObject({
      threadDisplay: "compact-all",
      compactProjectIconOnly: true,
      keepPinnedThreadsFull: true,
      keepWokeThreadsFull: true,
    }),
  );
});

it("offers archiving settled threads, off by default, with a validated day count", async () => {
  let stored = { ...DEFAULT_SIDEBAR_SETTINGS };
  const writes: Partial<SidebarSettingsValues>[] = [];
  renderSlot(
    { component: SidebarSettings },
    {},
    {
      rpc: {
        ...extraRpc,
        getSidebarSettings: () => stored,
        updateSidebarSettings: (input) => {
          writes.push(input as Partial<SidebarSettingsValues>);
          stored = { ...stored, ...(input as Partial<SidebarSettingsValues>) };
          return stored;
        },
      },
    },
  );
  const toggle = await screen.findByRole("switch", { name: "Archive settled threads" });
  expect(toggle.getAttribute("aria-checked")).toBe("false");
  expect(screen.queryByLabelText("Days before auto-archive")).toBeNull();
  expect(screen.queryByRole("switch", { name: "Include threads already settled" })).toBeNull();
  fireEvent.click(toggle);
  const include = screen.getByRole("switch", { name: "Include threads already settled" });
  expect(include.getAttribute("aria-checked")).toBe("false");
  expect(
    screen.getByText(
      "Archive threads already settled longer than 30 days on the next check. Off, they wait 30 days from when you turned on archiving.",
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

it("offers eight settle animations and saves Random as a preference, not a sampled animation", async () => {
  const writes: unknown[] = [];
  renderSlot(
    { component: SidebarSettings },
    {},
    {
      rpc: {
        ...extraRpc,
        getSidebarSettings: () => DEFAULT_SIDEBAR_SETTINGS,
        updateSidebarSettings: (input) => {
          writes.push(input);
          return { ...DEFAULT_SIDEBAR_SETTINGS, ...(input as Partial<SidebarSettingsValues>) };
        },
      },
    },
  );
  const picker = await screen.findByRole<HTMLSelectElement>("combobox", { name: "Settle animation" });
  expect(picker.value).toBe("sweep");
  expect([...picker.options].map((option) => option.textContent)).toEqual([
    "Green sweep",
    "Ink check",
    "Pneumatic tube",
    "Rubber stamp",
    "Origami crane",
    "Wrecking crew",
    "Event horizon",
    "Heavenly paperwork",
    "Random",
  ]);
  fireEvent.change(picker, { target: { value: "random" } });
  await waitFor(() => expect(writes).toEqual([{ settleAnimation: "random" }]));
});
