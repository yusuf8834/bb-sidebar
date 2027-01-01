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
async function startDrag(sort: string, moving = "Child") {
  localStorage.setItem("bb-sidebar:active-sort:v1", sort);
  localStorage.setItem("bb-sidebar:environment-grouping:v1", "true");
  localStorage.setItem("bb-sidebar:child-expansion:v1", JSON.stringify(["p"]));
  const setThreadParent = vi.fn(() => ({ ok: true as const, undoRevision }));
  renderReadyInbox({
    threads: [
      thread({ id: "p", title: "Parent", environment: environment("one") }),
      thread({ id: "c", title: "Child", parentThreadId: "p", environment: environment("one") }),
      thread({ id: "d", title: "Sibling", parentThreadId: "p", environment: environment("one") }),
      thread({ id: "o", title: "Other", environment: environment("two") }),
      thread({ id: "q", title: "Another", environment: environment("two") }),
    ],
    rpc: { listInboxOrder: () => ({ inboxThreadIds: ["p", "o", "q"] }), setThreadParent },
  });
  const source = await screen.findByRole("link", { name: new RegExp(`Open child thread: ${moving}`) });
  const active = screen.getByRole("region", { name: "Active" });
  const header = active.querySelector('[data-unparent-shelf="active"]')!;
  const pointer = { clientX: 40, pointerId: 1 };
  fireEvent.pointerDown(source, { ...pointer, button: 0, clientY: 110 });
  return {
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
  it.each(["project header", "worktree header", "list gap", "far half"])("unparents on a %s", async (area) => {
    const drag = await startDrag("project");
    const other = card("Other");
    mockRect(other, 200, 60);
    const target = {
      "project header": () => drag.active.querySelector('[data-reorder-key^="project:"]')!,
      "worktree header": () => screen.getByRole("button", { name: /^two \(2\)/ }),
      "list gap": () => drag.active.querySelector("ul")!,
      "far half": () => other,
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

  it("still nests on the near half of another thread", async () => {
    const drag = await startDrag("project");
    const other = card("Other");
    mockRect(other, 200, 60);
    drag.move(other, 210);
    expect(drag.armed()).toBe(false);
    expect(other.hasAttribute("data-nest-drop-target")).toBe(true);
    drag.drop(210);
    await waitFor(() => expect(drag.setThreadParent).toHaveBeenCalledWith({ ...unparented, parentThreadId: "o" }));
  });

  it.each(["own parent", "sibling", "outside Active"])("changes nothing on the %s", async (area) => {
    const drag = await startDrag("project");
    const target = {
      "own parent": () => card("Parent"),
      sibling: () =>
        screen.getByRole("link", { name: /Open child thread: Sibling/ }).closest("[data-child-thread-row]")!,
      "outside Active": () => drag.active.closest("[data-list-motion-scroller]")!,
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
