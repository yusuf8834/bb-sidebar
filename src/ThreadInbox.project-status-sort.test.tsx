import { beforeEach, expect, it } from "vitest";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { PluginSidebarThread } from "@get-bb/plugin-sdk/app";
import { listProps, loadInboxApp, inbox, rowLinks, startDrag, thread } from "./test-inbox";
import { renderSlot } from "./test-slot";

await loadInboxApp();

const ORDER_KEY = "bb-sidebar:project-order:v1";
const SORT_KEY = "bb-sidebar:active-sort:v1";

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

async function selectSort(name = "Last status change") {
  fireEvent.keyDown(await screen.findByRole("button", { name: /^Sort active threads:/ }), { key: "Enter" });
  fireEvent.click(screen.getByRole("radio", { name }), { detail: 1 });
}

const active = () => screen.getByRole("region", { name: "Active" });
const titles = () => rowLinks(active()).map((row) => row.getAttribute("aria-label"));
const savedProjects = () => JSON.parse(localStorage.getItem(ORDER_KEY) ?? "null");

beforeEach(() => localStorage.setItem(SORT_KEY, "project"));

it("sorts inside each project, keeps projects in place, and restores the manual order", async () => {
  const { reorders } = setup([web("w1", 1), api("a1", 50), web("w2", 9), api("a2", 99)]);
  await waitFor(() => expect(titles()).toEqual(["w1", "w2", "a1", "a2"]));
  await selectSort();
  expect(titles()).toEqual(["w2", "w1", "a2", "a1"]);
  await selectSort("Manual order");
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
  await selectSort();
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
  await selectSort();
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
  await selectSort();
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
  await selectSort();
  fireEvent.keyDown(screen.getByRole("button", { name: "Web (2)" }), { key: "ArrowDown", altKey: true });
  await waitFor(() => expect(titles()).toEqual(["a1", "w2", "w1"]));
  fireEvent.keyDown(screen.getByRole("link", { name: "a1" }), { key: "ArrowDown", altKey: true });
  await waitFor(() => expect(titles()).toEqual(["w2", "w1", "a1"]));
  expect(savedProjects()).toEqual(["web", "api"]);
  expect(reorders()).toEqual([]);
});

it("remembers status order across reloads and switches between flat and grouped lists", async () => {
  const threads = [web("w1", 1, { updatedAt: 99, lastReadAt: 99 }), web("w2", 9), api("a1", 20)];
  setup(threads);
  expect(localStorage.getItem(SORT_KEY)).toBe("project");
  await selectSort();
  cleanup();
  setup(threads);
  await waitFor(() => expect(titles()).toEqual(["w2", "w1", "a1"]));
  fireEvent.keyDown(screen.getByRole("button", { name: /^Sort active threads:/ }), { key: "Enter" });
  fireEvent.click(screen.getByRole("checkbox", { name: "Group by project", checked: true }));
  expect(screen.getByRole("radio", { name: "Last status change", checked: true })).toBeDefined();
  expect(titles()).toEqual(["a1", "w2", "w1"]);
  expect(screen.getByRole("link", { name: "w1" }).getAttribute("aria-keyshortcuts")).toBeNull();
  cleanup();
  setup(threads);
  await waitFor(() => expect(titles()).toEqual(["a1", "w2", "w1"]));
  await selectSort("Manual order");
  expect(titles()).toEqual(["w1", "w2", "a1"]);
  expect(screen.getByRole("link", { name: "w1" }).getAttribute("aria-keyshortcuts")).toContain("Alt+Arrow");
});

it("restores manual reordering when the sort is turned off", async () => {
  const { reorders } = setup([web("w1", 1), web("w2", 9)]);
  await selectSort();
  await selectSort("Manual order");
  fireEvent.keyDown(screen.getByRole("link", { name: "w1" }), { key: "ArrowDown", altKey: true });
  await waitFor(() => expect(reorders().map(({ input }) => input)).toEqual([{ inboxThreadIds: ["w2", "w1"] }]));
});

it.each([
  ["Recent activity", ["b", "a", "c"], ["api", "b", "a", "c"]],
  ["Waiting longest", ["a", "b", "c"], ["api", "a", "b", "c"]],
  ["Date created", ["c", "b", "a"], ["api", "c", "b", "a"]],
  ["Last status change", ["b", "a", "c"], ["api", "b", "c", "a"]],
] as const)(
  "orders worktrees by their first matching thread and keeps %s when ungrouping",
  async (name, grouped, flat) => {
    localStorage.setItem("bb-sidebar:environment-grouping:v1", "true");
    const environment = worktree("feature");
    const { reorders } = setup([
      web("c", 2, { createdAt: 3, updatedAt: 1, latestAttentionAt: 4 }),
      web("a", 1, { environment, createdAt: 1, updatedAt: 2, latestAttentionAt: 2 }),
      web("api", 4, { projectId: "api", createdAt: 4, updatedAt: 4, latestAttentionAt: 1 }),
      web("b", 3, { environment, createdAt: 2, updatedAt: 3, latestAttentionAt: 3 }),
    ]);
    await waitFor(() => expect(savedProjects()).toEqual(["web", "api"]));
    await selectSort(name);
    expect(titles()).toEqual([...grouped, "api"]);
    expect(screen.getByRole("button", { name: "feature (2)" }).hasAttribute("aria-keyshortcuts")).toBe(false);
    fireEvent.keyDown(screen.getByRole("button", { name: /^Sort active threads:/ }), { key: "Enter" });
    fireEvent.click(screen.getByRole("checkbox", { name: "Group by project" }));
    expect(titles()).toEqual(flat);
    expect(screen.queryByRole("button", { name: "feature (2)" })).toBeNull();
    expect(savedProjects()).toEqual(["web", "api"]);
    expect(reorders()).toEqual([]);
  },
);
