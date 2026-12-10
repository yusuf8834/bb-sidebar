// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderSlot } from "./test-slot";
import { inbox, sidebarSettings, defaultSidebarSettings, thread, listProps, loadInboxApp } from "./test-inbox";
import { STORAGE_KEYS } from "./lib/storage-keys";

vi.mock("sonner", async () => (await import("./test-inbox")).sonnerMock());

await loadInboxApp();

const web = { id: "web", name: "Web", isPersonal: false, href: "", settingsHref: "/settings/projects/web" };
const personal = { id: "proj_personal", name: "Personal", isPersonal: true, href: "/", settingsHref: "" };

function renderInbox(
  threads: ReturnType<typeof thread>[],
  lifecycleRows: unknown[] = [],
  settings: Partial<typeof defaultSidebarSettings> = {},
) {
  // The fixture threads are old, so keep them out of the Inactive shelf.
  const storedSettings = { ...defaultSidebarSettings, inactiveThreadsEnabled: false, ...settings };
  localStorage.setItem(STORAGE_KEYS.settings.key, JSON.stringify(storedSettings));
  return renderSlot(inbox, listProps, {
    sidebarThreads: { status: "ready", threads, projects: [web, personal] },
    rpc: {
      getSidebarSettings: () => storedSettings,
      listLifecycle: () => ({ rows: lifecycleRows }),
      projectPathHosts: () => ({ hosts: [] }),
    },
  });
}

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)));

function composeCalls(rendered: { navigateCalls: ReadonlyArray<{ method: string }> }) {
  return rendered.navigateCalls.filter((call) => call.method === "toCompose");
}

async function chooseFromRowMenu(row: HTMLElement, item: string) {
  fireEvent.contextMenu(row);
  const menu = await screen.findByRole("menu", { name: "Thread actions" });
  fireEvent.click(within(menu).getByRole("menuitem", { name: item }));
  await settle();
}

describe("New thread from a thread's menu", () => {
  it("opens New thread in the thread's project from a full card and keeps focus off the row", async () => {
    const rendered = renderInbox([thread({ id: "card", projectId: "web", title: "Full card" })]);
    const row = await screen.findByRole("link", { name: "Full card" });
    act(() => row.focus());
    await chooseFromRowMenu(row, "New thread in Web");
    expect(composeCalls(rendered)).toEqual([{ method: "toCompose", options: { projectId: "web", focusPrompt: true } }]);
    expect(screen.queryByRole("menu", { name: "Thread actions" })).toBeNull();
    expect(document.activeElement).not.toBe(row);
  });

  it("opens New thread in the thread's project from a compact row", async () => {
    localStorage.setItem(STORAGE_KEYS.shelfExpansion.key, JSON.stringify({ parked: true }));
    const rendered = renderInbox(
      [thread({ id: "parked", projectId: "web", title: "Compact row" })],
      [{ threadId: "parked", parkedAt: Date.now(), settledAt: null, snoozedUntil: null, snoozedAt: null }],
    );
    const shelf = await screen.findByRole("region", { name: "Parked" });
    await chooseFromRowMenu(within(shelf).getByText("Compact row"), "New thread in Web");
    expect(composeCalls(rendered)).toEqual([{ method: "toCompose", options: { projectId: "web", focusPrompt: true } }]);
  });

  it("offers New thread for Personal threads, which have no project submenu", async () => {
    const rendered = renderInbox([thread({ id: "mine", projectId: "proj_personal", title: "Personal thread" })]);
    fireEvent.contextMenu(await screen.findByText("Personal thread"));
    const menu = await screen.findByRole("menu", { name: "Thread actions" });
    expect(within(menu).queryByRole("menuitem", { name: "Project" })).toBeNull();
    fireEvent.click(within(menu).getByRole("menuitem", { name: "New thread in Personal" }));
    await waitFor(() =>
      expect(composeCalls(rendered)).toEqual([
        { method: "toCompose", options: { projectId: "proj_personal", focusPrompt: true } },
      ]),
    );
  });
});

describe("New thread from a project group heading", () => {
  function renderGroups(settings: Partial<typeof defaultSidebarSettings> = {}) {
    localStorage.setItem(STORAGE_KEYS.activeSort.key, "project");
    return renderInbox(
      [
        thread({ id: "web-1", projectId: "web", title: "First" }),
        thread({ id: "web-2", projectId: "web", title: "Second" }),
      ],
      [],
      settings,
    );
  }

  it("lists New thread above the project actions on right-click", async () => {
    const rendered = renderGroups();
    fireEvent.contextMenu(await screen.findByRole("button", { name: "Web (2)" }));
    const menu = await screen.findByRole("menu", { name: "Web project actions" });
    // Add local path leaves once the machine list comes back empty.
    await waitFor(() =>
      expect(
        within(menu)
          .getAllByRole("menuitem")
          .map((item) => item.textContent),
      ).toEqual(["New thread", "Project settings", "Rename project", "Remove project"]),
    );
    fireEvent.click(within(menu).getByRole("menuitem", { name: "New thread" }));
    await waitFor(() =>
      expect(composeCalls(rendered)).toEqual([
        { method: "toCompose", options: { projectId: "web", focusPrompt: true } },
      ]),
    );
    expect(screen.getByRole("button", { name: "Web (2)", expanded: true })).toBeDefined();
  });

  it("starts a thread from the heading's plus button without folding the group", async () => {
    const rendered = renderGroups({ newThreadHeaderButton: true });
    fireEvent.click(await screen.findByRole("button", { name: "New thread in Web" }));
    expect(composeCalls(rendered)).toEqual([{ method: "toCompose", options: { projectId: "web", focusPrompt: true } }]);
    expect(screen.getByRole("button", { name: "Web (2)", expanded: true })).toBeDefined();
  });

  it("leaves the plus button out by default", async () => {
    renderGroups();
    await screen.findByRole("button", { name: "Filter by Web" });
    expect(screen.queryByRole("button", { name: "New thread in Web" })).toBeNull();
  });
});

describe("New thread in menus turned off", () => {
  it("leaves New thread out of the thread menu and opens no menu on project headings or pinned projects", async () => {
    localStorage.setItem(STORAGE_KEYS.activeSort.key, "project");
    localStorage.setItem(STORAGE_KEYS.pinnedProjects.key, JSON.stringify(["web"]));
    const rendered = renderInbox(
      [
        thread({ id: "web-1", projectId: "web", title: "First" }),
        thread({ id: "web-2", projectId: "web", title: "Second" }),
      ],
      [],
      { newThreadInMenus: false },
    );

    fireEvent.contextMenu(await screen.findByText("First"));
    const menu = await screen.findByRole("menu", { name: "Thread actions" });
    expect(within(menu).getByRole("menuitem", { name: "Open in split" })).toBeDefined();
    expect(within(menu).queryByRole("menuitem", { name: "New thread in Web" })).toBeNull();
    fireEvent.keyDown(menu, { key: "Escape" });
    await settle();

    fireEvent.contextMenu(screen.getByRole("button", { name: "Web (2)" }));
    fireEvent.contextMenu(
      within(screen.getByRole("group", { name: "Pinned projects" })).getByRole("button", { name: "Filter by Web" }),
    );
    await settle();
    expect(screen.queryByRole("menu")).toBeNull();
    expect(composeCalls(rendered)).toEqual([]);
  });
});

describe("New thread settings", () => {
  it("shows the menus on and the heading button off, and saves a change", async () => {
    let saved: typeof defaultSidebarSettings | null = null;
    renderSlot(
      sidebarSettings,
      {},
      {
        rpc: {
          getSidebarSettings: () => defaultSidebarSettings,
          updateSidebarSettings: (input) => {
            saved = { ...defaultSidebarSettings, ...(input as Partial<typeof defaultSidebarSettings>) };
            return saved;
          },
          listProjectIconSettings: () => ({ projects: [] }),
        },
      },
    );

    const menus = await screen.findByRole("switch", { name: "New thread in menus" });
    const button = screen.getByRole("switch", { name: "New thread button on project headings" });
    expect(menus.getAttribute("aria-checked")).toBe("true");
    expect(button.getAttribute("aria-checked")).toBe("false");
    vi.useFakeTimers();
    fireEvent.click(button);
    await act(async () => vi.advanceTimersByTimeAsync(500));
    expect(saved).toMatchObject({ newThreadInMenus: true, newThreadHeaderButton: true });
  });
});

describe("New thread from a pinned project", () => {
  it("opens New thread from a pinned project's menu without changing the filter", async () => {
    localStorage.setItem(STORAGE_KEYS.pinnedProjects.key, JSON.stringify(["web", "proj_personal"]));
    const rendered = renderInbox([thread({ id: "card", projectId: "web", title: "Web thread" })]);
    const pins = screen.getByRole("group", { name: "Pinned projects" });

    fireEvent.contextMenu(within(pins).getByRole("button", { name: "Filter by Web" }));
    const menu = await screen.findByRole("menu", { name: "Web project actions" });
    expect(within(menu).getByRole("menuitem", { name: "Rename project" })).toBeDefined();
    fireEvent.click(within(menu).getByRole("menuitem", { name: "New thread" }));
    await waitFor(() =>
      expect(composeCalls(rendered)).toEqual([
        { method: "toCompose", options: { projectId: "web", focusPrompt: true } },
      ]),
    );
    expect(within(pins).getByRole("button", { name: "Filter by Web", pressed: false })).toBeDefined();

    fireEvent.contextMenu(within(pins).getByRole("button", { name: "Filter by Personal" }));
    const personalMenu = await screen.findByRole("menu", { name: "Personal project actions" });
    expect(
      within(personalMenu)
        .getAllByRole("menuitem")
        .map((item) => item.textContent),
    ).toEqual(["New thread"]);
  });
});
