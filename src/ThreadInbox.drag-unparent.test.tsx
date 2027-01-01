import { describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { loadInboxApp, renderReadyInbox, thread } from "./test-inbox";

await loadInboxApp();
const undoRevision = "8ff71be2-27bb-405e-845d-51df379fc672";

function mockRect(element: Element, top: number, height: number) {
  vi.spyOn(element, "getBoundingClientRect").mockReturnValue(new DOMRect(0, top, 240, height));
}

const environment = (id: string) => ({
  id,
  name: id,
  branchName: id,
  path: `/worktrees/${id}`,
  workspaceDisplayKind: "managed-worktree" as const,
  providerId: "git-worktree",
  isWorktree: true,
});

/** A parent with two children, beside another thread, in the given Active view. */
async function startDrag(sort: string, moving = "Child", settled = false) {
  localStorage.setItem("bb-sidebar:active-sort:v1", sort);
  localStorage.setItem("bb-sidebar:environment-grouping:v1", "true");
  localStorage.setItem("bb-sidebar:child-expansion:v1", JSON.stringify(["p"]));
  const setThreadParent = vi.fn(() => ({ ok: true as const, undoRevision }));
  const settledAt = Date.now();
  const listLifecycle = () => ({
    rows: ["p", "c", "d"].map((threadId) => ({ threadId, settledAt, snoozedUntil: null, snoozedAt: null })),
  });
  renderReadyInbox({
    threads: [
      thread({ id: "p", title: "Parent", environment: environment("one") }),
      thread({ id: "c", title: "Child", parentThreadId: "p", environment: environment("one") }),
      thread({ id: "d", title: "Sibling", parentThreadId: "p", environment: environment("one") }),
      thread({ id: "o", title: "Other", environment: environment("two") }),
      thread({ id: "q", title: "Another", environment: environment("two") }),
      thread({ id: "z", title: "Pinned one", isPinned: true, pinnedAt: 1 }),
    ],
    rpc: {
      listInboxOrder: () => ({ inboxThreadIds: ["p", "o", "q"] }),
      setThreadParent,
      ...(settled && { listLifecycle }),
    },
  });
  if (settled) {
    fireEvent.click(await screen.findByRole("button", { name: /^Settled/ }));
    fireEvent.click(await screen.findByRole("button", { name: /^2 child threads/ }));
  }
  const source = await screen.findByRole("link", { name: new RegExp(`Open child thread: ${moving}`) });
  const active = screen.getByRole("region", { name: "Active" });
  const header = active.querySelector('[data-unparent-shelf="active"]')!;
  const pointer = { clientX: 40, pointerId: 1 };
  fireEvent.pointerDown(source, { ...pointer, button: 0, clientY: 110 });
  return {
    source,
    setThreadParent,
    active,
    armed: () => header.hasAttribute("data-nest-drop-target"),
    move(target: Element, clientY: number) {
      vi.mocked(document.elementFromPoint).mockReturnValue(target);
      fireEvent.pointerMove(window, { ...pointer, buttons: 1, clientY });
    },
    drop: (clientY: number) => fireEvent.pointerUp(window, { ...pointer, clientY }),
  };
}

const card = (name: string) => screen.getByRole("link", { name }).closest<HTMLElement>("[data-parent-card]")!;
const unparented = { threadId: "c", parentThreadId: null, expectedParentId: "p" };

describe("dragging a child out of a sorted or grouped Active list", () => {
  it.each(["project header", "worktree header", "list gap", "edge"])("unparents on a %s", async (area) => {
    const drag = await startDrag("project");
    const other = card("Other");
    mockRect(other, 200, 60);
    const target = {
      "project header": () => drag.active.querySelector('[data-reorder-key^="project:"]')!,
      "worktree header": () => screen.getByRole("button", { name: /^two \(2\)/ }),
      "list gap": () => drag.active.querySelector("ul")!,
      edge: () => other,
    }[area]!();
    drag.move(target, 250);
    expect(drag.armed()).toBe(true);
    expect(drag.active.querySelector("[data-live-placement]")).toBeNull();
    drag.drop(250);
    await waitFor(() => expect(drag.setThreadParent).toHaveBeenCalledWith(unparented));
    expect(drag.setThreadParent).toHaveBeenCalledTimes(1);
  });

  it("unparents in a time-sorted list without projects", async () => {
    const drag = await startDrag("activity");
    const other = card("Other");
    mockRect(other, 200, 60);
    drag.move(other, 250);
    expect(drag.armed()).toBe(true);
    drag.drop(250);
    await waitFor(() => expect(drag.setThreadParent).toHaveBeenCalledWith(unparented));
  });

  it.each([205, 255])("nests only on the middle of another thread, not its edge at %i", async (edge) => {
    const drag = await startDrag("project");
    const other = card("Other");
    mockRect(other, 200, 60);
    drag.move(other, edge);
    expect(drag.armed()).toBe(true);
    expect(other.hasAttribute("data-nest-drop-target")).toBe(false);
    expect(document.querySelector('[data-drag-card="top"]')?.textContent).toBe("ChildMove to top level");
    drag.move(other, 230);
    expect(drag.armed()).toBe(false);
    expect(other.hasAttribute("data-nest-drop-target")).toBe(true);
    expect(document.querySelector('[data-drag-card="child"]')?.textContent).toBe("↳ChildNest under Other");
    drag.drop(230);
    await waitFor(() => expect(drag.setThreadParent).toHaveBeenCalledWith({ ...unparented, parentThreadId: "o" }));
  });

  it("unparents in the blank space below Active", async () => {
    const drag = await startDrag("project");
    mockRect(drag.active, 0, 300);
    drag.move(drag.active.closest("[data-list-motion-scroller]")!, 420);
    expect(drag.armed()).toBe(true);
    drag.drop(420);
    await waitFor(() => expect(drag.setThreadParent).toHaveBeenCalledWith(unparented));
  });

  it("keeps a settled child in place on the blank space below its own shelf", async () => {
    const drag = await startDrag("project", "Child", true);
    mockRect(drag.active, 0, 300);
    mockRect(screen.getByRole("region", { name: "Settled" }), 450, 100);
    const scroller = drag.active.closest("[data-list-motion-scroller]")!;
    drag.move(scroller, 420);
    expect(drag.armed()).toBe(true);
    drag.move(scroller, 560);
    expect(drag.armed()).toBe(false);
    drag.drop(560);
    expect(drag.setThreadParent).not.toHaveBeenCalled();
  });

  it("still keeps a settled child in place after a detour through Pinned", async () => {
    const drag = await startDrag("project", "Child", true);
    mockRect(drag.active, 100, 200);
    mockRect(screen.getByRole("region", { name: "Settled" }), 450, 100);
    const pinned = screen.getByRole("region", { name: "Pinned" });
    drag.move(pinned.querySelector('[data-unparent-shelf="pinned"]')!, 10);
    // The live slot takes the child's row out of Settled, and leaving Pinned mounts a new one.
    expect(pinned.querySelector("[data-live-placement]")).not.toBeNull();
    expect(drag.source.isConnected).toBe(false);
    drag.move(drag.active.closest("[data-list-motion-scroller]")!, 560);
    expect(pinned.querySelector("[data-live-placement]")).toBeNull();
    expect(drag.armed()).toBe(false);
    drag.drop(560);
    expect(drag.setThreadParent).not.toHaveBeenCalled();
  });

  it("unparents in the gap just below its own tree", async () => {
    const drag = await startDrag("project");
    const sibling = screen.getByRole("link", { name: /Open child thread: Sibling/ });
    const list = drag.active.querySelector("ul")!;
    drag.move(sibling, 240);
    vi.mocked(document.elementFromPoint).mockImplementation((_x, y) => (y === 250 ? list : sibling));
    fireEvent.pointerMove(window, { clientX: 40, pointerId: 1, buttons: 1, clientY: 250 });
    expect(drag.armed()).toBe(true);
    drag.drop(250);
    await waitFor(() => expect(drag.setThreadParent).toHaveBeenCalledWith(unparented));
  });

  it.each(["own parent", "sibling"])("changes nothing on the %s", async (area) => {
    const drag = await startDrag("project");
    const target = {
      "own parent": () => card("Parent"),
      sibling: () =>
        screen.getByRole("link", { name: /Open child thread: Sibling/ }).closest("[data-child-thread-row]")!,
    }[area]!();
    mockRect(target, 200, 60);
    // Arm it first, so this also covers coming back to cancel.
    drag.move(drag.active.querySelector('[data-reorder-key^="project:"]')!, 150);
    expect(drag.armed()).toBe(true);
    drag.move(target, 250);
    expect(drag.armed()).toBe(false);
    drag.drop(250);
    expect(drag.setThreadParent).not.toHaveBeenCalled();
  });
});
