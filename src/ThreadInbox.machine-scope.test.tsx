// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderSlot } from "./test-slot";
import { defaultProviders, defaultSidebarSettings, inbox, listProps, loadInboxApp, render, thread } from "./test-inbox";
import { STORAGE_KEYS } from "./lib/storage-keys";

vi.mock("sonner", async () => (await import("./test-inbox")).sonnerMock());

await loadInboxApp();

const mac = { id: "host_mac", name: "macbook", experimental_icon: "machine:laptop:apple" };
const kitchen = { id: "host_kitchen", name: "kitchen", experimental_icon: "machine:server:linux" };
const cloud = { id: "host_cloud", name: "dev-box", experimental_icon: "machine:cloud:linux" };

const web = { id: "proj_web", name: "Web", isPersonal: false, href: "", settingsHref: "" };
const api = { id: "proj_api", name: "API", isPersonal: false, href: "", settingsHref: "" };

function renderMultiMachine(threads: ReturnType<typeof thread>[], lifecycleRows: unknown[] = []) {
  const settings = { ...defaultSidebarSettings, inactiveThreadsEnabled: false };
  localStorage.setItem(STORAGE_KEYS.settings.key, JSON.stringify(settings));
  return renderSlot(inbox, listProps, {
    sidebarThreads: { status: "ready", threads, projects: [web, api] },
    providers: { status: "ready", providers: defaultProviders },
    rpc: {
      getSidebarSettings: () => settings,
      listLifecycle: () => ({ rows: lifecycleRows }),
    },
  });
}

describe("native machine icons and unified machine scope", () => {
  afterEach(() => {
    cleanup();
    sessionStorage.clear();
    localStorage.clear();
  });

  it("renders bb's native host icon on cards and hover details, falling back to Computer when absent", async () => {
    render([
      thread({
        id: "thr_mac",
        title: "Mac work",
        host: mac,
        environment: {
          id: "env_1",
          name: "Worktree",
          branchName: "feat/mac",
          workspaceDisplayKind: "managed-worktree",
          path: null,
          isWorktree: true,
          providerId: null,
        },
      }),
      thread({
        id: "thr_old",
        title: "Old host work",
        host: { id: "host_old", name: "legacy", experimental_icon: "" },
        environment: {
          id: "env_2",
          name: "Worktree",
          branchName: "feat/old",
          workspaceDisplayKind: "managed-worktree",
          path: null,
          isWorktree: true,
          providerId: null,
        },
      }),
    ]);

    const macGlyph = await screen.findByLabelText("Machine: macbook");
    expect(macGlyph.getAttribute("data-icon")).toBe("machine:laptop:apple");
    expect(macGlyph.parentElement?.getAttribute("title")).toBe("macbook");

    const oldGlyph = screen.getByLabelText("Machine: legacy");
    expect(oldGlyph.getAttribute("data-icon")).toBe("Computer");

    act(() => screen.getByRole("link", { name: "Mac work" }).focus());
    const details = await screen.findByRole("dialog", { name: "Thread details" });
    const machineLabel = within(details).getByText("Machine:");
    expect(machineLabel.parentElement?.previousElementSibling?.getAttribute("data-icon")).toBe("machine:laptop:apple");
  });

  it("hides machines when fewer than two machines have live threads (skipping Settled)", async () => {
    renderMultiMachine(
      [
        thread({ id: "live_mac", projectId: "proj_web", title: "Live Mac", host: mac }),
        thread({ id: "settled_kitchen", projectId: "proj_web", title: "Settled Kitchen", host: kitchen }),
      ],
      [{ threadId: "settled_kitchen", parkedAt: null, settledAt: 100, snoozedUntil: null, snoozedAt: null }],
    );

    await screen.findByText("Live Mac");
    fireEvent.click(screen.getByRole("button", { name: "Project scope: All projects" }));
    expect(screen.queryByRole("grid", { name: "Machines and projects" })).toBeNull();
    const grid = screen.getByRole("grid", { name: "Projects" });
    expect(within(grid).queryByRole("row", { name: "kitchen" })).toBeNull();
  });

  it("lists machines above projects (portLinkHost first), searches both, and combines machine + project filters", async () => {
    localStorage.setItem(STORAGE_KEYS.portLinkHost.key, "host_mac");
    renderMultiMachine([
      thread({ id: "t_mac_web", projectId: "proj_web", title: "Mac Web", host: mac }),
      thread({ id: "t_kit_web", projectId: "proj_web", title: "Kitchen Web", host: kitchen }),
      thread({ id: "t_kit_api", projectId: "proj_api", title: "Kitchen API", host: kitchen }),
      thread({ id: "t_cld_api", projectId: "proj_api", title: "Cloud API", host: cloud }),
    ]);

    await screen.findByText("Mac Web");
    fireEvent.click(screen.getByRole("button", { name: "Project scope: All projects" }));
    const grid = await screen.findByRole("grid", { name: "Machines and projects" });

    // Machines come first (portLinkHost "macbook" first, then alphabetical), followed by projects.
    const rowNames = within(grid)
      .getAllByRole("row")
      .map((row) => row.getAttribute("aria-label"));
    expect(rowNames).toEqual(["macbook", "dev-box", "kitchen", "All projects", "Web", "API"]);

    // Search filters both machines and projects.
    const search = screen.getByRole("combobox", { name: "Filter machines or projects" });
    fireEvent.change(search, { target: { value: "kit" } });
    expect(
      within(grid)
        .getAllByRole("row")
        .map((row) => row.getAttribute("aria-label")),
    ).toEqual(["kitchen"]);
    fireEvent.change(search, { target: { value: "" } });

    // Combine machine filter (kitchen) AND project filter (API).
    fireEvent.click(within(grid).getByRole("row", { name: "kitchen" }));
    expect(screen.getByText("Kitchen Web")).toBeDefined();
    expect(screen.getByText("Kitchen API")).toBeDefined();
    expect(screen.queryByText("Mac Web")).toBeNull();
    expect(screen.queryByText("Cloud API")).toBeNull();

    fireEvent.click(within(grid).getByRole("row", { name: "API" }));
    expect(screen.getByText("Kitchen API")).toBeDefined();
    expect(screen.queryByText("Kitchen Web")).toBeNull();
    expect(screen.getByRole("button", { name: "Project scope: kitchen · API" })).toBeDefined();

    // Reset clears both filters.
    fireEvent.click(screen.getByRole("button", { name: "Reset to all projects" }));
    expect(screen.getByText("Mac Web")).toBeDefined();
    expect(screen.getByText("Cloud API")).toBeDefined();

    const first = within(grid).getAllByRole("row")[0]!;
    expect(first.getAttribute("aria-label")).toBe("Recent filter: kitchen · API");
    expect(search.getAttribute("aria-activedescendant")).toBe(first.id);
    fireEvent.keyDown(search, { key: "Enter" });
    expect(screen.queryByRole("grid")).toBeNull();
    expect(screen.getByRole("button", { name: "Project scope: kitchen · API" })).toBeDefined();
    expect(screen.getByText("Kitchen API")).toBeDefined();
    expect(screen.queryByText("Kitchen Web")).toBeNull();
    expect(screen.queryByText("Cloud API")).toBeNull();
  });

  it("restores multiple machines and projects by ID even when some are pinned", async () => {
    localStorage.setItem(STORAGE_KEYS.pinnedMachines.key, JSON.stringify([mac.id]));
    localStorage.setItem(STORAGE_KEYS.pinnedProjects.key, JSON.stringify([web.id]));
    renderMultiMachine([
      thread({ id: "t_mac", projectId: web.id, title: "Mac Web", host: mac }),
      thread({ id: "t_kit", projectId: api.id, title: "Kitchen API", host: kitchen }),
      thread({ id: "t_cld", projectId: api.id, title: "Cloud API", host: cloud }),
    ]);
    fireEvent.click(await screen.findByRole("button", { name: /^Project scope:/ }));
    const grid = await screen.findByRole("grid", { name: "Machines and projects" });
    for (const name of ["macbook", "kitchen", "Web", "API"]) {
      fireEvent.click(within(grid).getByRole("row", { name }));
    }
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    fireEvent.click(screen.getByRole("button", { name: "Reset project filter" }));
    expect(screen.getByText("Cloud API")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Project scope: All projects" }));
    fireEvent.click(screen.getByRole("button", { name: "Pin filter macbook · kitchen · Web · API" }));
    fireEvent.click(screen.getByRole("row", { name: "Pinned filter: macbook · kitchen · Web · API" }));
    expect(screen.queryByText("Cloud API")).toBeNull();
    expect(screen.getByText("Mac Web")).toBeDefined();
    expect(screen.getByText("Kitchen API")).toBeDefined();
    expect(JSON.parse(sessionStorage.getItem(STORAGE_KEYS.machineScope.key)!)).toEqual([mac.id, kitchen.id]);
    expect(JSON.parse(sessionStorage.getItem(STORAGE_KEYS.projectScope.key)!)).toEqual([web.id, api.id]);
  });

  it("pins machines into the shared pinned row alongside pinned projects and toggles filtering", async () => {
    localStorage.setItem(STORAGE_KEYS.pinnedProjects.key, JSON.stringify(["proj_web"]));
    renderMultiMachine([
      thread({ id: "t_mac", projectId: "proj_web", title: "Mac thread", host: mac }),
      thread({ id: "t_kit", projectId: "proj_api", title: "Kitchen thread", host: kitchen }),
    ]);

    await screen.findByText("Mac thread");
    fireEvent.click(screen.getByRole("button", { name: "Project scope: All projects" }));
    const grid = await screen.findByRole("grid", { name: "Machines and projects" });
    fireEvent.click(within(grid).getByRole("button", { name: "Pin kitchen" }));
    fireEvent.click(screen.getByRole("button", { name: "Done" }));

    const pinned = screen.getByRole("group", { name: "Pinned projects" });
    expect(
      within(pinned)
        .getAllByRole("button")
        .map((button) => button.getAttribute("aria-label")),
    ).toEqual(["Filter by kitchen", "Filter by Web"]);
    const kitchenChip = within(pinned).getByRole("button", { name: "Filter by kitchen" });

    fireEvent.click(kitchenChip);
    await waitFor(() => expect(screen.queryByText("Mac thread")).toBeNull());
    expect(screen.getByText("Kitchen thread")).toBeDefined();
    expect(kitchenChip.getAttribute("aria-pressed")).toBe("true");

    // Clicking the active pinned machine chip again clears the machine filter.
    fireEvent.click(kitchenChip);
    await waitFor(() => expect(screen.getByText("Mac thread")).toBeDefined());
    expect(kitchenChip.getAttribute("aria-pressed")).toBe("false");
  });
});
