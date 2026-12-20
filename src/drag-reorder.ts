import type { ThreadReorderControls } from "./ThreadCard";
import { createDragPreview } from "./drag-preview";
import { createDragAutoScroll, findScrollContainer, listenForDrag } from "./drag-auto-scroll";
import { createDragReorderGeometry, type DragReorderOptions } from "./drag-reorder-geometry";
import { createRowEntryTracker, inEntryHalf } from "./drag-thread-intent";
import {
  canDragReparentThread,
  createParentLookup,
  isPointerOutsideSidebarRight,
  resolveReparentHit,
  sameReparentState,
  type ThreadDragReparentState,
} from "./drag-reparent";
import { threadDisplayTitle } from "./inbox";

export function createDragReorderHandler({
  key,
  shelf,
  target,
  activeReorderCancelRef,
  dragOrderRef,
  dragPreviewRef,
  listAnimationController,
  suppressDragClick,
  reorderScopeRef,
  storedOrderUnitsRef,
  setDragOrder,
  reparentBridge,
  commitReorder,
}: DragReorderOptions): ThreadReorderControls["onPointerDown"] {
  return (event) => {
    // Touch has no hover and no spare axis here: the row fills the width, so
    // a finger dragging it is far more likely to mean "scroll the shelf".
    // Reordering by touch needs a long-press to claim the gesture, which
    // this does not implement, so it declines the gesture instead of
    // competing with the scroller for it.
    if (target.isReordering || event.button !== 0 || event.pointerType === "touch") {
      return;
    }

    activeReorderCancelRef.current?.();
    const pointerId = event.pointerId;
    const startX = event.clientX;
    const startY = event.clientY;
    const movingId = key;
    // Captured while the event is still being dispatched, which is the only
    // time `currentTarget` is meaningful.
    const rowAnchor = event.currentTarget;
    let engaged = false;
    let finished = false;
    let previousUserSelect = "";
    let previousCursor = "";
    let listElement: HTMLElement | null = null;
    let scrollContainer: HTMLElement | null = null;
    let pointerX = startX;
    let pointerY = startY;
    const position = { resolvedY: startY, reorderDirection: 0 };
    const reorderAt = createDragReorderGeometry(
      { shelf, key, dragOrderRef, reorderScopeRef, storedOrderUnitsRef, dragPreviewRef, setDragOrder },
      () => ({ scrollContainer, listElement }),
      position,
    );
    const rowEntry = createRowEntryTracker();
    let outsideList = false;
    let sidebarRoot: HTMLElement | null = null;
    let canNest = false;
    let feedback: ThreadDragReparentState | null = null;
    const parentFor = createParentLookup(movingId);
    let movingTitle = "";

    function publish(next: ThreadDragReparentState | null) {
      if (sameReparentState(feedback, next)) return;
      feedback = next;
      reparentBridge.setReparentState(next);
    }

    function resolveAt(x: number, y: number, dropping = false) {
      if (!dragOrderRef.current) return;
      if (isPointerOutsideSidebarRight(sidebarRoot, x)) {
        cancel();
        return;
      }
      const element = document.elementFromPoint(x, y);
      const inside = listElement?.contains(element);
      const section = element?.closest("section");
      const hit = inside || !canNest ? null : resolveReparentHit(element, y);
      const other = hit?.kind === "thread" ? hit : null;
      // Foreign shelf headers and gaps cancel the move just like their rows.
      // Preserve the source list's own edge padding for first/last placement.
      outsideList = !!other || (!inside && !!section && !section.contains(listElement));
      const nestRow = reorderAt(x, y, element, canNest, outsideList);
      dragPreviewRef.current?.follow(y);
      if (!canNest) return;
      const entry = rowEntry(other?.threadId ?? null, position.reorderDirection);
      const parentId =
        other && inEntryHalf(other.cardElement.getBoundingClientRect(), y, entry) ? other.threadId : nestRow;
      const parent = parentId && parentFor(reparentBridge.getThreads(), parentId, dropping);
      if (!parent) {
        publish(null);
        return;
      }
      reparentBridge.updateCursor(y);
      publish({
        movingId,
        movingTitle,
        hasParent: false,
        targetParentId: parent.id,
        targetParentTitle: threadDisplayTitle(parent),
        placement: null,
        unparentShelf: null,
      });
    }

    const autoScroll = createDragAutoScroll(
      () => ({ finished, engaged, scrollContainer, pointerX, pointerY }),
      resolveAt,
    );

    function cleanup(drop = false) {
      removeListeners();
      autoScroll.stop();
      publish(null);
      if (engaged) {
        document.body.style.userSelect = previousUserSelect;
        document.body.style.cursor = previousCursor;
        dragPreviewRef.current?.destroy(drop);
        dragPreviewRef.current = null;
        listAnimationController.resume();
      }
      if (activeReorderCancelRef.current === cancel) {
        activeReorderCancelRef.current = null;
      }
    }

    function cancel() {
      if (finished) return;
      finished = true;
      cleanup();
      if (engaged) {
        dragOrderRef.current = null;
        setDragOrder(null);
      }
    }

    function engage() {
      engaged = true;
      previousUserSelect = document.body.style.userSelect;
      previousCursor = document.body.style.cursor;
      document.body.style.userSelect = "none";
      document.body.style.cursor = "grabbing";
      listAnimationController.suspend();
      suppressDragClick(movingId);
      const thread = reparentBridge.getThreads().find((candidate) => candidate.id === movingId);
      canNest = !!thread && canDragReparentThread(thread);
      if (thread) movingTitle = threadDisplayTitle(thread);
      sidebarRoot = rowAnchor.closest<HTMLElement>("[data-bb-sidebar-root]");
      listElement = rowAnchor.closest("ul");
      scrollContainer = findScrollContainer(listElement);
      position.resolvedY = startY + (scrollContainer?.scrollTop ?? 0);
      if (listElement) {
        dragPreviewRef.current = createDragPreview(listElement, thread ? { anchor: rowAnchor, startY } : undefined);
      }
      const next = {
        shelf,
        movingId,
        ...reorderScopeRef.current(movingId, shelf),
      };
      dragOrderRef.current = next;
      setDragOrder(next);
      autoScroll.start();
    }

    function onPointerMove(moveEvent: PointerEvent) {
      if (finished || moveEvent.pointerId !== pointerId) return;
      // A button let go outside the window never delivers its pointerup.
      if ((moveEvent.buttons & 1) === 0) {
        cancel();
        return;
      }
      pointerX = moveEvent.clientX;
      pointerY = moveEvent.clientY;
      if (!engaged) {
        const deltaX = moveEvent.clientX - startX;
        const deltaY = moveEvent.clientY - startY;
        // Radial distance, but still vertical-dominant: a sideways gesture
        // belongs to the host's drag-to-split, not to reordering.
        if (Math.hypot(deltaX, deltaY) < 6 || Math.abs(deltaY) <= Math.abs(deltaX)) {
          return;
        }
        engage();
      }
      moveEvent.preventDefault();
      resolveAt(pointerX, pointerY);
    }

    function onPointerUp(upEvent: PointerEvent) {
      if (finished || upEvent.pointerId !== pointerId) return;
      // Auto-scroll and host updates both move the list under a pointer
      // that never moved again, so the last pointermove is not necessarily
      // the last word on where this row belongs.
      if (engaged) resolveAt(upEvent.clientX, upEvent.clientY, true);
      if (finished) return;
      const parentId = feedback?.targetParentId;
      const current = dragOrderRef.current;
      finished = true;
      cleanup(!parentId && !outsideList);
      if (!engaged || !current || current.shelf !== shelf) return;

      dragOrderRef.current = null;
      setDragOrder(null);
      if (parentId) {
        reparentBridge.commitReparent(movingId, parentId);
        return;
      }
      // Crossing another shelf must not save a partial reorder in the source list.
      if (outsideList) return;
      commitReorder(shelf, current.mode, current.ids, current.movingId, current.parentKey);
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
    activeReorderCancelRef.current = cancel;
  };
}
