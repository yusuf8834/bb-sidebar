import { beforeEach, expect, it } from "vitest";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { PluginSidebarThread } from "@get-bb/plugin-sdk/app";
import { listProps, loadInboxApp, inbox, rowLinks, startDrag, thread } from "./test-inbox";
import { renderSlot } from "./test-slot";

await loadInboxApp();

const ORDER_KEY = "bb-sidebar:project-order:v1";
const SORT_KEY = "bb-sidebar:project-status-sort:v1";
const TOGGLE = "Sort by last status change";

function worktree(id: string): NonNullable<PluginSidebarThread["environment"]> {
  return {
    id,
    branchName: id,
    name: id,
    path: `/repo/${id}`,
    isWorktree: true,
    providerId: "git-worktree",
    workspaceDisplayKind: "managed-worktree",
  };
}

const web = (id: string, changedAt: number, overrides: Partial<PluginSidebarThread> = {}) =>
  thread({ id, title: id, projectId: "web", createdAt: 1, experimental_statusChangedAt: changedAt, ...overrides });
const api = (id: string, changedAt: number) => web(id, changedAt, { projectId: "api" });

function setup(threads: PluginSidebarThread[], activeThreadId: string | null = null) {
  const rendered = renderSlot(
    inbox,
    { ...listProps, activeThreadId },
    {
      sidebarThreads: {
        status: "ready",
        threads,
        projects: [
          { id: "web", name: "Web", isPersonal: false, href: "", settingsHref: "" },
          { id: "api", name: "Api", isPersonal: false, href: "", settingsHref: "" },
        ],
      },
      rpc: {
        listLifecycle: () => ({ rows: [] }),
        listInboxOrder: () => ({ inboxThreadIds: threads.map(({ id }) => id) }),
        reorderInbox: (input) => input,
      },
    },
  );
  return { reorders: () => rendered.rpcCalls.filter(({ method }) => method === "reorderInbox") };
}

async function toggleSort() {
  if (!screen.queryByRole("checkbox", { name: TOGGLE })) {
    fireEvent.keyDown(await screen.findByRole("button", { name: "Sort active threads: Project" }), { key: "Enter" });
  }
  fireEvent.click(screen.getByRole("checkbox", { name: TOGGLE }));
}

const active = () => screen.getByRole("region", { name: "Active" });
const titles = () => rowLinks(active()).map((row) => row.getAttribute("aria-label"));
const savedProjects = () => JSON.parse(localStorage.getItem(ORDER_KEY) ?? "null");

beforeEach(() => localStorage.setItem("bb-sidebar:active-sort:v1", "project"));

it("sorts inside each project, keeps projects in place, and restores the manual order", async () => {
  const { reorders } = setup([web("w1", 1), api("a1", 50), web("w2", 9), api("a2", 99)]);
  await waitFor(() => expect(titles()).toEqual(["w1", "w2", "a1", "a2"]));
  await toggleSort();
  expect(titles()).toEqual(["w2", "w1", "a2", "a1"]);
  await toggleSort();
  expect(titles()).toEqual(["w1", "w2", "a1", "a2"]);
  expect(savedProjects()).toEqual(["web", "api"]);
  expect(reorders()).toEqual([]);
});

it("leaves pinned threads and children in their own order", async () => {
  setup([
    web("p1", 1, { isPinned: true }),
    web("p2", 9, { isPinned: true }),
    web("w1", 1),
    web("w2", 5),
    web("c1", 1, { parentThreadId: "w1", createdAt: 1, indicator: "runtime" }),
    web("c2", 99, { parentThreadId: "w1", createdAt: 2, indicator: "runtime" }),
  ]);
  const children = () =>
    within(active())
      .getAllByRole("link", { name: /child thread/ })
      .map((row) => row.getAttribute("aria-label"));
  await waitFor(() => expect(titles()).toEqual(["w1", "w2"]));
  const before = children();
  expect(before).toHaveLength(2);
  await toggleSort();
  expect(titles()).toEqual(["w2", "w1"]);
  expect(children()).toEqual(before);
  expect(rowLinks(screen.getByRole("region", { name: "Pinned" })).map((row) => row.getAttribute("aria-label"))).toEqual(
    ["p1", "p2"],
  );
});

it("locks threads and worktree headers inside a sorted project, collapsed or not", async () => {
  localStorage.setItem("bb-sidebar:environment-grouping:v1", "true");
  const { reorders } = setup(
    [
      web("m1", 5, { environment: worktree("menus") }),
      web("m2", 6, { environment: worktree("menus") }),
      web("s1", 1, { environment: worktree("search") }),
      web("s2", 9, { environment: worktree("search") }),
    ],
    "s1",
  );
  await toggleSort();
  expect(titles()).toEqual(["s2", "s1", "m2", "m1"]);
  const refuse = (row: HTMLElement, key: string, target: HTMLElement) => {
    const before = titles();
    expect(row.getAttribute("aria-keyshortcuts") ?? "").not.toContain("Alt+Arrow");
    fireEvent.keyDown(row, { key, altKey: true });
    startDrag(row, target, 60).drop();
    expect(titles()).toEqual(before);
    expect(screen.getByRole("status").textContent).toBe("");
  };
  const search = () => screen.getByRole("button", { name: "search (2)" });
  refuse(search(), "ArrowDown", screen.getByRole("button", { name: "menus (2)" }));
  fireEvent.keyDown(screen.getByRole("link", { name: "s2" }), { key: "ArrowDown", altKey: true });
  expect(titles()).toEqual(["s2", "s1", "m2", "m1"]);
  fireEvent.click(search());
  refuse(search(), "ArrowDown", screen.getByRole("button", { name: "menus (2)" }));
  fireEvent.click(screen.getByRole("button", { name: "Web (4)" }));
  expect(titles()).toEqual(["s1"]);
  fireEvent.keyDown(screen.getByRole("link", { name: "s1" }), { key: "ArrowDown", altKey: true });
  expect(reorders()).toEqual([]);
});

it("sorts and locks project rows in the folded Active shelf", async () => {
  const { reorders } = setup([
    web("w1", 1),
    web("w2", 9),
    ...["w1", "w2"].map((id) => web(`child-${id}`, 1, { parentThreadId: id, indicator: "runtime" })),
  ]);
  await toggleSort();
  fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
  fireEvent.click(within(active()).getByRole("button", { name: /^Active/, expanded: true }));
  expect(titles()).toEqual(["w2", "w1"]);
  const row = screen.getByRole("link", { name: "w2" });
  expect(row.getAttribute("aria-keyshortcuts") ?? "").not.toContain("Alt+Arrow");
  fireEvent.keyDown(row, { key: "ArrowDown", altKey: true });
  expect(titles()).toEqual(["w2", "w1"]);
  expect(reorders()).toEqual([]);
});

it("still moves whole projects and ungrouped lone threads", async () => {
  localStorage.setItem("bb-sidebar:single-thread-project-grouping:v1", "false");
  const { reorders } = setup([web("w1", 1), web("w2", 9), api("a1", 5)]);
  await waitFor(() => expect(savedProjects()).toEqual(["web", "api"]));
  await toggleSort();
  fireEvent.keyDown(screen.getByRole("button", { name: "Web (2)" }), { key: "ArrowDown", altKey: true });
  await waitFor(() => expect(titles()).toEqual(["a1", "w2", "w1"]));
  fireEvent.keyDown(screen.getByRole("link", { name: "a1" }), { key: "ArrowDown", altKey: true });
  await waitFor(() => expect(titles()).toEqual(["w2", "w1", "a1"]));
  expect(savedProjects()).toEqual(["web", "api"]);
  expect(reorders()).toEqual([]);
});

it("remembers the sort on this device and applies it only to the Project view", async () => {
  const threads = [web("w1", 1, { updatedAt: 99, lastReadAt: 99 }), web("w2", 9)];
  setup(threads);
  expect(localStorage.getItem(SORT_KEY)).toBe("false");
  await toggleSort();
  expect(localStorage.getItem(SORT_KEY)).toBe("true");
  cleanup();
  setup(threads);
  await waitFor(() => expect(titles()).toEqual(["w2", "w1"]));
  fireEvent.keyDown(screen.getByRole("button", { name: "Sort active threads: Project" }), { key: "Enter" });
  expect(screen.getByRole("checkbox", { name: TOGGLE, checked: true })).toBeDefined();
  fireEvent.click(screen.getByRole("radio", { name: "Manual order" }), { detail: 1 });
  expect(titles()).toEqual(["w1", "w2"]);
  expect(screen.getByRole("link", { name: "w1" }).getAttribute("aria-keyshortcuts")).toContain("Alt+Arrow");
});

it("restores manual reordering when the sort is turned off", async () => {
  const { reorders } = setup([web("w1", 1), web("w2", 9)]);
  await toggleSort();
  await toggleSort();
  fireEvent.keyDown(screen.getByRole("link", { name: "w1" }), { key: "ArrowDown", altKey: true });
  await waitFor(() => expect(reorders().map(({ input }) => input)).toEqual([{ inboxThreadIds: ["w2", "w1"] }]));
});
