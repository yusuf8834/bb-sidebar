import type { PluginSidebarThread } from "@get-bb/plugin-sdk/app";
import type { PointerEventHandler } from "react";
import { createDragAutoScroll, findScrollContainer, listenForDrag } from "./drag-auto-scroll";
import { createRowEntryTracker, createUnparentArea, inEntryHalf, inMiddleHalf } from "./drag-thread-intent";
import { resolveSlot } from "./drag-reorder-geometry";
import { createDragPreview } from "./drag-preview";
import type { ListAnimationController } from "./useListMotion";
import { threadDisplayTitle } from "./inbox";
import { parentCandidates } from "./parent-threads";

/** How far past the sidebar's right edge a drag must go before yielding to bb's split drag. */
const SIDEBAR_SPLIT_EXIT_PX = 4;
// Allow the same space past the last row as the margin above a shelf header.
const LIST_END_GAP_PX = 12;

type PlacementShelf = "active" | "pinned";

export interface UnparentPlacement {
  shelf: PlacementShelf;
  targetThreadId: string;
  position: "before" | "after";
}

export interface ThreadDragReparentState {
  movingId: string;
  movingTitle: string;
  hasParent: boolean;
  /** Highlighted thread that becomes the new parent on drop. */
  targetParentId: string | null;
  targetParentTitle: string | null;
  /** Real slot in the destination list, retained while hovering over a possible parent. */
  placement: UnparentPlacement | null;
  /** Shelf whose header lights up because dropping here moves the child to its top level. */
  unparentShelf: PlacementShelf | null;
}

/** Whether a labelled card stands in for the dragged row. A live slot shows the outcome by itself. */
export function showsDragCard(drag: ThreadDragReparentState) {
  return !!drag.targetParentId || (!!drag.unparentShelf && !drag.placement);
}

type PointerHitTarget =
  | { kind: "shelf-header"; shelf: PlacementShelf }
  | {
      kind: "thread";
      threadId: string;
      inManualTopLevelShelf: boolean;
      cardElement: HTMLElement;
    }
  | null;

export function canDragReparentThread(thread: Pick<PluginSidebarThread, "originPluginId" | "isArchived">): boolean {
  return !thread.isArchived && thread.originPluginId !== "side-chat";
}

/** Share the same eligible parents across pointer events until the host list changes. */
export function createParentLookup(movingId: string) {
  let snapshot: readonly PluginSidebarThread[] | undefined;
  const parents = new Map<string, PluginSidebarThread>();
  return (threads: readonly PluginSidebarThread[], id: string, dropping: boolean) => {
    if (threads !== snapshot || dropping) {
      snapshot = threads;
      parents.clear();
      const moving = threads.find((thread) => thread.id === movingId);
      if (moving && canDragReparentThread(moving)) {
        for (const thread of parentCandidates(threads, moving)) {
          if (thread.id !== moving.parentThreadId && canDragReparentThread(thread)) parents.set(thread.id, thread);
        }
      }
    }
    return parents.get(id);
  };
}

/** Bridge the one-pixel gap between cards without flashing an empty preview. */
function hitDuringDrag(hit: Element | null, x: number, y: number, movingChild: boolean) {
  if (hit?.tagName !== "UL") return hit;
  const previous = document.elementFromPoint(x, y - 1);
  if (!previous || !hit.contains(previous)) return hit;
  // The gap below an expanded tree belongs to the top-level row, even
  // when the last item above the gap is the child being dragged.
  if (movingChild && hit.closest("[data-manual-unparent-shelf]") && !hit.closest("[data-child-thread-list]")) {
    return previous.closest("[data-drag-visual]")?.querySelector("[data-parent-card]") ?? previous;
  }
  return previous;
}

// The gap after Pinned is the next header's top margin. Hit-testing
// reports the following section until the pointer reaches its button.
function placementSection(root: Element | null, hit: Element | null, y: number) {
  const section = hit?.closest("section");
  if (section) {
    const previous = section.previousElementSibling;
    if (hit === section && previous?.matches('[data-manual-unparent-shelf="pinned"]')) {
      const header = section.querySelector(":scope > div > button");
      if (header && y < header.getBoundingClientRect().top) return previous;
    }
    return section.closest("[data-manual-unparent-shelf]");
  }
  if (!hit?.closest("[data-list-motion-scroller]") || !root?.contains(hit)) return null;
  return (
    root.querySelector('[data-manual-unparent-shelf="active"]') ??
    root.querySelector('[data-manual-unparent-shelf="pinned"]:last-child')
  );
}

export function isPointerOutsideSidebarRight(sidebarRoot: Element | null, clientX: number): boolean {
  if (!sidebarRoot) return false;
  const rect = sidebarRoot.getBoundingClientRect();
  // In jsdom without layout, width is 0; skip the boundary check there.
  return rect.width > 0 && clientX > rect.right + SIDEBAR_SPLIT_EXIT_PX;
}

/**
 * Resolve what a pointer at `(clientX, clientY)` is over in the sidebar.
 * Child rows sit inside their parent's `<li>`, so check child rows first.
 */
export function resolveReparentHit(hit: Element | null, clientY: number): PointerHitTarget {
  if (!(hit instanceof Element)) return null;

  const shelfHeader = hit.closest<HTMLElement>("[data-unparent-shelf]");
  const shelf = shelfHeader?.dataset.unparentShelf;
  if (shelf === "active" || shelf === "pinned") return { kind: "shelf-header", shelf };

  const childRow = hit.closest<HTMLElement>("[data-child-thread-row]");
  const childAnchor =
    hit.closest<HTMLElement>("[data-child-thread-id]") ??
    childRow?.querySelector<HTMLElement>("[data-child-thread-id]");
  const childId = childAnchor?.getAttribute("data-child-thread-id");
  if (childAnchor && childId) {
    return {
      kind: "thread",
      threadId: childId,
      inManualTopLevelShelf: false,
      cardElement: childRow ?? childAnchor,
    };
  }

  const parentCard = hit.closest<HTMLElement>("[data-parent-card]");
  const parentCardId = parentCard
    ?.querySelector<HTMLElement>("[data-sidebar-thread-id]")
    ?.getAttribute("data-sidebar-thread-id");
  if (parentCard && parentCardId) {
    return {
      kind: "thread",
      threadId: parentCardId,
      inManualTopLevelShelf: parentCard.closest("[data-manual-unparent-shelf]") !== null,
      cardElement: parentCard,
    };
  }

  const listItem = hit.closest("li");
  if (!listItem || listItem.hasAttribute("data-reorder-unit")) return null;
  const rootId =
    listItem.querySelector<HTMLElement>("[data-sidebar-thread-id]")?.getAttribute("data-sidebar-thread-id") ?? null;
  const childRows = listItem.querySelectorAll<HTMLElement>("[data-child-thread-row]");
  for (const nestedRow of childRows) {
    const rect = nestedRow.getBoundingClientRect();
    if (rect.height > 0 && clientY >= rect.top && clientY <= rect.bottom) {
      const nestedId = nestedRow
        .querySelector<HTMLElement>("[data-child-thread-id]")
        ?.getAttribute("data-child-thread-id");
      if (nestedId) {
        return {
          kind: "thread",
          threadId: nestedId,
          inManualTopLevelShelf: false,
          cardElement: nestedRow,
        };
      }
    }
  }
  const cardElement = listItem.querySelector<HTMLElement>("[data-parent-card]") ?? listItem;
  return rootId
    ? {
        kind: "thread",
        threadId: rootId,
        inManualTopLevelShelf: listItem.closest("[data-manual-unparent-shelf]") !== null,
        cardElement,
      }
    : null;
}

export function sameReparentState(
  left: ThreadDragReparentState | null,
  right: ThreadDragReparentState | null,
): boolean {
  if (left === right) return true;
  if (!left || !right) return false;
  return (
    left.movingId === right.movingId &&
    left.movingTitle === right.movingTitle &&
    left.hasParent === right.hasParent &&
    left.targetParentId === right.targetParentId &&
    left.targetParentTitle === right.targetParentTitle &&
    left.unparentShelf === right.unparentShelf &&
    left.placement?.shelf === right.placement?.shelf &&
    left.placement?.targetThreadId === right.placement?.targetThreadId &&
    left.placement?.position === right.placement?.position
  );
}

interface DirectReparentDragOptions {
  dragPreviewRef: { current: ReturnType<typeof createDragPreview> | null };
  listAnimationController: ListAnimationController;
  thread: PluginSidebarThread;
  getThreads: () => readonly PluginSidebarThread[];
  activeDragCancelRef: { current: (() => void) | null };
  suppressDragClick: (key: string) => void;
  setReparentState: (state: ThreadDragReparentState | null) => void;
  updateCursor: (clientY: number) => void;
  commitReparent: (threadId: string, parentThreadId: string | null, placement?: UnparentPlacement) => void;
}

/**
 * Vertical pointer drag for threads that do not reorder (child rows,
 * time-sorted Active, Working, Inactive, Snoozed, Parked, Settled).
 * Horizontal drags stay with bb's drag-to-split.
 */
export function createDirectReparentDragHandler({
  thread,
  dragPreviewRef,
  listAnimationController,
  getThreads,
  activeDragCancelRef,
  suppressDragClick,
  setReparentState,
  updateCursor,
  commitReparent,
}: DirectReparentDragOptions): PointerEventHandler<HTMLElement> {
  return (event) => {
    if (!canDragReparentThread(thread) || event.button !== 0 || event.pointerType === "touch") {
      return;
    }

    activeDragCancelRef.current?.();
    const pointerId = event.pointerId;
    const startX = event.clientX;
    const startY = event.clientY;
    const movingId = thread.id;
    const movingTitle = threadDisplayTitle(thread);
    const hasParent = thread.parentThreadId !== null;
    const rowAnchor = event.currentTarget;
    const inUnparentArea = createUnparentArea(rowAnchor);

    let engaged = false;
    let finished = false;
    let previousUserSelect = "";
    let previousCursor = "";
    let sidebarRoot: HTMLElement | null = null;
    let scrollContainer: HTMLElement | null = null;
    let pointerX = startX;
    let pointerY = startY;
    let previewList: HTMLElement | null = null;
    let lastContentY = startY;
    let direction = 0;
    let currentState: ThreadDragReparentState | null = null;
    const rowEntry = createRowEntryTracker();
    const parentFor = createParentLookup(movingId);

    function resolveAt(clientX: number, clientY: number, dropping = false) {
      updateCursor(clientY);
      dragPreviewRef.current?.follow(clientY);
      if (isPointerOutsideSidebarRight(sidebarRoot, clientX)) {
        cancel();
        return;
      }
      const liveThreads = getThreads();
      const liveMoving = liveThreads.find((candidate) => candidate.id === movingId);
      if (!liveMoving || !canDragReparentThread(liveMoving)) {
        cancel();
        return;
      }
      const isChildMoving = liveMoving.parentThreadId !== null;
      const contentY = clientY + (scrollContainer?.scrollTop ?? 0);
      const pointed = document.elementFromPoint(clientX, clientY);
      const element = hitDuringDrag(pointed, clientX, clientY, isChildMoving);
      const inArea = isChildMoving && inUnparentArea(pointed, clientY);
      const hit = resolveReparentHit(element, clientY);
      if (contentY !== lastContentY) direction = Math.sign(contentY - lastContentY);
      lastContentY = contentY;
      const entry = rowEntry(hit?.kind === "thread" ? hit.threadId : null, direction);
      const headerShelf = hit?.kind === "shelf-header" && isChildMoving ? hit.shelf : null;
      let placement: UnparentPlacement | null = null;
      let parentId: string | null | undefined;
      const section = isChildMoving ? placementSection(sidebarRoot, element, clientY) : null;
      const shelf = section?.getAttribute("data-manual-unparent-shelf") === "pinned" ? "pinned" : "active";
      const list = section?.querySelector<HTMLElement>(":scope > section > ul");
      const previous = list === previewList ? currentState?.placement : null;
      const slot = element?.closest("li");
      const lifted = list?.querySelector<HTMLElement>("[data-live-placement]");
      if (previous && lifted && slot && slot.parentElement === list) {
        // Once lifted into a list, hit-test the same stationary list slots
        // as a root drag. A sliding neighbour cannot undo a swap on release.
        placement = previous;
        if (slot !== lifted) {
          const toward = lifted.compareDocumentPosition(slot) & Node.DOCUMENT_POSITION_FOLLOWING ? 1 : -1;
          const id = slot.querySelector<HTMLElement>("[data-sidebar-thread-id]")?.dataset.sidebarThreadId;
          const { entering, parentId: target } = resolveSlot(slot, id, clientY, toward, true);
          const bounds = slot.getBoundingClientRect();
          const inGap = toward > 0 ? clientY < bounds.top : clientY >= bounds.bottom;
          if (id && !inGap && (direction === toward || (entering && currentState?.targetParentId))) {
            parentId = target;
            const before = entering ? toward > 0 : toward < 0;
            placement = { shelf, targetThreadId: id, position: before ? "before" : "after" };
          }
        }
      } else if (hit?.kind === "thread") {
        const rect = hit.cardElement.getBoundingClientRect();
        if (inArea ? inMiddleHalf(rect, clientY) : inEntryHalf(rect, clientY, entry)) parentId = hit.threadId;
        if (list && hit.inManualTopLevelShelf && hit.threadId !== movingId) {
          const middle = rect.top + rect.height / 2;
          const before = rect.height ? clientY < middle || (clientY === middle && entry < 0) : entry < 0;
          placement = { shelf, targetThreadId: hit.threadId, position: before ? "before" : "after" };
        }
      } else if (list) {
        const rect = list.getBoundingClientRect();
        const below =
          (!element?.closest("section") || section?.nextElementSibling === element) &&
          clientX >= rect.left &&
          clientX <= rect.right &&
          clientY >= rect.bottom &&
          clientY <= rect.bottom + LIST_END_GAP_PX;
        if (headerShelf || below) {
          const roots = list.querySelectorAll<HTMLElement>(
            ":scope > li:not([data-live-placement]) [data-sidebar-thread-id]",
          );
          const edge = roots[headerShelf ? 0 : roots.length - 1]?.dataset.sidebarThreadId;
          if (edge) placement = { shelf, targetThreadId: edge, position: headerShelf ? "before" : "after" };
        }
      }
      const parent = parentId && parentFor(liveThreads, parentId, dropping);
      // Keep the first target still until the midpoint has been crossed.
      if (parent && !previous) placement = null;
      const unparentShelf = headerShelf ?? (inArea && !parent && !placement ? "active" : null);
      const targetParentId = parent ? parent.id : null;
      const targetParentTitle = parent ? threadDisplayTitle(parent) : null;
      const next: ThreadDragReparentState = {
        movingId,
        movingTitle,
        hasParent: isChildMoving,
        targetParentId,
        targetParentTitle,
        placement,
        unparentShelf,
      };
      if (!sameReparentState(currentState, next)) {
        if (previewList && list !== previewList) stopPreview();
        if (placement && list) {
          if (!dragPreviewRef.current) {
            previewList = list;
            listAnimationController.suspend();
            dragPreviewRef.current = createDragPreview(list, { startY: clientY });
          }
          dragPreviewRef.current.capture();
        } else stopPreview();
        currentState = next;
        setReparentState(next);
      }
    }

    const autoScroll = createDragAutoScroll(
      () => ({ finished, engaged, scrollContainer, pointerX, pointerY }),
      resolveAt,
    );

    function stopPreview(drop = false) {
      if (!dragPreviewRef.current) return;
      dragPreviewRef.current.destroy(drop);
      dragPreviewRef.current = null;
      previewList = null;
      listAnimationController.resume();
    }
    function cleanup(drop = false) {
      stopPreview(drop);
      removeListeners();
      autoScroll.stop();
      if (engaged) {
        document.body.style.userSelect = previousUserSelect;
        document.body.style.cursor = previousCursor;
      }
      if (activeDragCancelRef.current === cancel) {
        activeDragCancelRef.current = null;
      }
    }

    function cancel() {
      if (finished) return;
      finished = true;
      cleanup();
      if (engaged) {
        currentState = null;
        setReparentState(null);
      }
    }

    function engage(clientY: number) {
      engaged = true;
      previousUserSelect = document.body.style.userSelect;
      previousCursor = document.body.style.cursor;
      document.body.style.userSelect = "none";
      document.body.style.cursor = "grabbing";
      suppressDragClick(movingId);
      sidebarRoot = rowAnchor.closest<HTMLElement>("[data-bb-sidebar-root]");
      scrollContainer =
        findScrollContainer(rowAnchor) ??
        sidebarRoot?.querySelector<HTMLElement>("[data-list-motion-scroller]") ??
        null;
      lastContentY = startY + (scrollContainer?.scrollTop ?? 0);
      currentState = {
        movingId,
        movingTitle,
        hasParent,
        targetParentId: null,
        targetParentTitle: null,
        placement: null,
        unparentShelf: null,
      };
      setReparentState(currentState);
      updateCursor(clientY);
      autoScroll.start();
    }

    function onPointerMove(moveEvent: PointerEvent) {
      if (finished || moveEvent.pointerId !== pointerId) return;
      if ((moveEvent.buttons & 1) === 0) {
        cancel();
        return;
      }
      pointerX = moveEvent.clientX;
      pointerY = moveEvent.clientY;
      if (!engaged) {
        const deltaX = moveEvent.clientX - startX;
        const deltaY = moveEvent.clientY - startY;
        if (Math.hypot(deltaX, deltaY) < 6 || Math.abs(deltaY) <= Math.abs(deltaX)) {
          return;
        }
        engage(moveEvent.clientY);
      }
      moveEvent.preventDefault();
      resolveAt(moveEvent.clientX, moveEvent.clientY);
    }

    function onPointerUp(upEvent: PointerEvent) {
      if (finished || upEvent.pointerId !== pointerId) return;
      if (engaged) resolveAt(upEvent.clientX, upEvent.clientY, true);
      const committed = currentState;
      finished = true;
      cleanup(!!committed?.placement && !committed.targetParentId);
      if (!engaged) return;
      currentState = null;
      setReparentState(null);
      if (!committed) return;
      if (committed.targetParentId !== null) {
        commitReparent(movingId, committed.targetParentId);
      } else if (committed.hasParent && (committed.placement || committed.unparentShelf)) {
        commitReparent(movingId, null, committed.placement ?? undefined);
      }
    }

    function onPointerCancel(cancelEvent: PointerEvent) {
      if (cancelEvent.pointerId === pointerId) cancel();
    }

    function onKeyDown(keyEvent: KeyboardEvent) {
      if (keyEvent.key === "Escape") cancel();
    }

    function onVisibilityChange() {
      if (document.visibilityState === "hidden") cancel();
    }

    const removeListeners = listenForDrag({
      onPointerMove,
      onPointerUp,
      onPointerCancel,
      onKeyDown,
      cancel,
      onVisibilityChange,
    });
    activeDragCancelRef.current = cancel;
  };
}
