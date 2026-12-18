// @vitest-environment jsdom
import { expect, it, onTestFinished, vi } from "vitest";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { defaultSidebarSettings, loadInboxApp, render, sidebarSettings } from "./test-inbox";
import { renderSlot } from "./test-slot";
import { STORAGE_KEYS } from "./lib/storage-keys";
import { releaseChanges, releaseVersion } from "./lib/release-notes";

await loadInboxApp();

const key = STORAGE_KEYS.whatsNew.key;
const notice = { name: /^What’s new v/ };
const reader = { name: `What’s new in BB Sidebar v${releaseVersion}` };

function openSettings() {
  renderSlot(
    sidebarSettings,
    {},
    {
      rpc: {
        getSidebarSettings: () => defaultSidebarSettings,
        listProjects: () => ({ projects: [] }),
        listProjectIconSettings: () => ({ projects: [] }),
        getProjectColors: () => ({ colors: {} }),
      },
    },
  );
  return screen.findByRole("button", { name: "What’s new" });
}

it.each([null, "broken", releaseVersion, "99.0.0"])(
  "stays quiet with saved version %s and never downgrades it",
  (saved) => {
    if (saved !== null) {
      localStorage.setItem(STORAGE_KEYS.activeSort.key, "manual");
      localStorage.setItem(key, saved);
    }
    render([]);
    expect(screen.queryByRole("button", notice)).toBeNull();
    expect(localStorage.getItem(key)).toBe(saved === "99.0.0" ? saved : releaseVersion);
  },
);

it("keeps a fresh inbox quiet after its default preferences have been saved", () => {
  const slot = render([]);
  expect(localStorage.getItem(STORAGE_KEYS.activeSort.key)).toBe("manual");
  expect(localStorage.getItem(STORAGE_KEYS.shelfExpansion.key)).toBeTruthy();
  slot.lifecycle.unmount();
  render([]);
  expect(screen.queryByRole("button", notice)).toBeNull();
});

it("offers the first announcement to existing users until they dismiss it", () => {
  localStorage.setItem(STORAGE_KEYS.activeSort.key, "manual");
  const slot = render([]);
  expect(screen.getByRole("button", notice).textContent).toContain(releaseVersion);
  slot.lifecycle.unmount();
  const next = render([]);
  fireEvent.click(screen.getByRole("button", { name: "Dismiss until the next release" }));
  expect(localStorage.getItem(key)).toBe(releaseVersion);
  next.lifecycle.unmount();
  render([]);
  expect(screen.queryByRole("button", notice)).toBeNull();
});

it.each([true, false])("recognizes a previous inbox (%s) when Settings loads first", async (existing) => {
  if (existing) localStorage.setItem(STORAGE_KEYS.shelfExpansion.key, JSON.stringify({ pinned: true }));
  await openSettings();
  render([]);
  expect(Boolean(screen.queryByRole("button", notice))).toBe(existing);
});

it("shows all changes together after skipping releases and acknowledges the whole list on open", async () => {
  localStorage.setItem(key, "0.3.9");
  const slot = render([]);
  const button = screen.getByRole("button", notice);
  expect(button.textContent).toContain(`${releaseChanges.length} change`);
  expect(localStorage.getItem(key)).toBe("0.3.9");
  fireEvent.click(button);
  const dialog = within(await screen.findByRole("dialog", reader));
  expect(localStorage.getItem(key)).toBe(releaseVersion);
  expect(dialog.getAllByRole("listitem")).toHaveLength(releaseChanges.length);
  for (const change of releaseChanges) {
    expect(dialog.getByRole("heading", { name: change.title })).toBeDefined();
    expect(dialog.getByText(change.description)).toBeDefined();
  }
  expect(dialog.getByRole("link", { name: "GitHub release" }).getAttribute("href")).toBe(
    `https://github.com/yusuf8834/bb-sidebar/releases/tag/v${releaseVersion}`,
  );
  fireEvent.click(dialog.getByRole("button", { name: "Done" }));
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: /^Project scope:/ })));
  expect(screen.queryByRole("button", notice)).toBeNull();
  slot.lifecycle.unmount();
  render([]);
  expect(screen.queryByRole("button", notice)).toBeNull();
});

it("dismisses without opening and allows reading again through This device", async () => {
  localStorage.setItem(key, "0.3.23");
  render([]);
  fireEvent.click(screen.getByRole("button", { name: "Dismiss until the next release" }));
  expect(screen.queryByRole("dialog", reader)).toBeNull();
  expect(screen.queryByRole("button", notice)).toBeNull();
  expect(localStorage.getItem(key)).toBe(releaseVersion);
  const settings = await openSettings();
  fireEvent.click(settings);
  const dialog = await screen.findByRole("dialog", reader);
  fireEvent.keyDown(dialog, { key: "Escape" });
  await waitFor(() => expect(document.activeElement).toBe(settings));
  expect(screen.queryByRole("dialog", reader)).toBeNull();
});

it("reading from settings removes the unopened notice in the same window", async () => {
  localStorage.setItem(key, "0.3.23");
  render([]);
  const settings = await openSettings();
  expect(screen.getByRole("button", notice)).toBeDefined();
  fireEvent.click(settings);
  expect(screen.queryByRole("button", notice)).toBeNull();
  expect(await screen.findByRole("dialog", reader)).toBeDefined();
});

it("honors dismissal in another window without closing an open reader", () => {
  localStorage.setItem(key, "0.3.23");
  render([]);
  expect(screen.getByRole("button", notice)).toBeDefined();
  const update = (value: string) => {
    localStorage.setItem(key, value);
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key, newValue: value }));
    });
  };
  update(releaseVersion);
  expect(screen.queryByRole("button", notice)).toBeNull();
  update("0.3.23");
  fireEvent.click(screen.getByRole("button", notice));
  update("99.0.0");
  fireEvent.click(
    within(screen.getByRole("dialog", reader)).getByRole("button", { name: "Dismiss until the next release" }),
  );
  expect(localStorage.getItem(key)).toBe("99.0.0");
});

it("keeps the notice dismissed for this mount when writes are blocked", () => {
  localStorage.setItem(key, "0.3.23");
  const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("Blocked", "SecurityError");
  });
  onTestFinished(() => spy.mockRestore());
  render([]);
  fireEvent.click(screen.getByRole("button", { name: "Dismiss until the next release" }));
  expect(screen.queryByRole("button", notice)).toBeNull();
});

it.each([null, "0.3.9"])("keeps pinned filters after a full-storage version write from %s", async (previous) => {
  const pins = STORAGE_KEYS.pinnedFilters.key;
  localStorage.setItem(pins, JSON.stringify([{ projects: ["proj_1"], machines: [] }]));
  if (previous) {
    localStorage.setItem(STORAGE_KEYS.activeSort.key, "manual");
    localStorage.setItem(key, previous);
  }

  // Model a full device when the version is first saved or grows by a digit.
  // Only removing the saved filter would make enough room for this write.
  const setItem = Storage.prototype.setItem;
  const writes = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, name, value) {
    if (name === key && this.getItem(pins)) throw new DOMException("Full", "QuotaExceededError");
    setItem.call(this, name, value);
  });
  onTestFinished(() => writes.mockRestore());

  const settings = await openSettings();
  if (previous) fireEvent.click(settings);
  expect(writes).toHaveBeenCalledWith(key, releaseVersion);

  // Read the pin from storage in a fresh inbox, outside the settings view.
  render([]);
  expect(screen.queryByRole("button", notice)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /^Project scope:/ }));
  expect(screen.getByRole("row", { name: "Pinned filter: bb" })).toBeDefined();
});
