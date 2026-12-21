import { type OrderUnit, movePinnedId } from "./pinned-order";
import type { Dispatch, RefObject, SetStateAction } from "react";
import { sameOrder, type ReorderScope } from "./inbox-layout";
import { inEntryHalf } from "./drag-thread-intent";
import type { createDragPreview } from "./drag-preview";
import type { ListAnimationController } from "./useListMotion";
import type { ReorderReparentBridge } from "./useThreadDragReparent";

export interface InboxDragOrder {
  shelf: "pinned" | "inbox";
  mode: "thread" | "unit";
  movingId: string;
  parentKey?: string | null;
  ids: string[];
}

export interface DragReorderOptions {
  key: string;
  shelf: "pinned" | "inbox";
  target: { isReordering: boolean };
  activeReorderCancelRef: RefObject<(() => void) | null>;
  dragOrderRef: RefObject<InboxDragOrder | null>;
  dragPreviewRef: RefObject<ReturnType<typeof createDragPreview> | null>;
  listAnimationController: ListAnimationController;
  suppressDragClick: (key: string) => void;
  reorderScopeRef: RefObject<(key: string, shelf: "pinned" | "inbox") => ReorderScope>;
  storedOrderUnitsRef: RefObject<OrderUnit[]>;
  setDragOrder: Dispatch<SetStateAction<InboxDragOrder | null>>;
  reparentBridge: ReorderReparentBridge;
  commitReorder: (
    shelf: "pinned" | "inbox",
    mode: "thread" | "unit",
    ids: readonly string[],
    key: string,
    parentKey?: string | null,
  ) => void;
}

// Expanded trees and groups move as one block, but each visible thread
// has its own midpoint. Keep the block reachable through its last row.
export function resolveSlot(
  row: HTMLElement,
  threadId: string | null | undefined,
  y: number,
  direction: number,
  canNest: boolean,
) {
  const slot = row.getBoundingClientRect();
  const group = row.hasAttribute("data-reorder-unit");
  if (!canNest || (!group && !row.querySelector("[data-child-thread-row]"))) {
    const entering = inEntryHalf(slot, y, direction);
    return { entering, parentId: entering && canNest ? threadId : null };
  }

  // The inner visual can still be sliding. Measure its rows relative to
  // the stationary list item so animation cannot change the drop target.
  const visual = row.querySelector<HTMLElement>(":scope > [data-drag-visual]")!;
  const visualY = y + visual.getBoundingClientRect().top - slot.top;
  const cards = visual.querySelectorAll<HTMLElement>("[data-parent-card], [data-child-thread-row]");
  const last = cards[direction > 0 ? cards.length - 1 : 0]?.getBoundingClientRect();
  if (!last?.height) return { entering: inEntryHalf(slot, y, direction), parentId: null };
  const entering = (visualY - (last.top + last.height / 2)) * direction < 0;
  if (entering && y >= slot.top && y < slot.bottom) {
    for (const card of cards) {
      if (!inEntryHalf(card.getBoundingClientRect(), visualY, direction)) continue;
      const link = card.querySelector<HTMLElement>("[data-sidebar-thread-id], [data-child-thread-id]");
      return { entering, parentId: link?.dataset.sidebarThreadId ?? link?.dataset.childThreadId };
    }
  }
  return { entering, parentId: null };
}

export function createDragReorderGeometry(
  {
    shelf,
    key,
    dragOrderRef,
    reorderScopeRef,
    storedOrderUnitsRef,
    dragPreviewRef,
    setDragOrder,
  }: Pick<
    DragReorderOptions,
    "shelf" | "key" | "dragOrderRef" | "reorderScopeRef" | "storedOrderUnitsRef" | "dragPreviewRef" | "setDragOrder"
  >,
  readState: () => { scrollContainer: HTMLElement | null; listElement: HTMLElement | null },
  position: { resolvedY: number; reorderDirection: number },
) {
  let enteringSlot: string | null = null;
  return function reorderAt(
    clientX: number,
    clientY: number,
    hit: Element | null,
    canNest: boolean,
    outsideList: boolean,
  ) {
    const { scrollContainer, listElement } = readState();
    const current = dragOrderRef.current;
    if (!current || current.shelf !== shelf) return;
    // Content coordinates include auto-scroll. Keep the last direction
    // when the pointer is stationary: a tall neighbour can occupy the
    // cursor after a swap, but must not swap back without a reversal.
    const contentY = clientY + (scrollContainer?.scrollTop ?? 0);
    if (contentY !== position.resolvedY) position.reorderDirection = Math.sign(contentY - position.resolvedY);
    position.resolvedY = contentY;
    if (outsideList) {
      enteringSlot = null;
      return;
    }
    const visibleIds = reorderScopeRef.current(key, shelf).ids;
    // Fractional row heights can make elementFromPoint report a neighbour
    // even while the pointer is in the gap. Resolve that gap to the row
    // just crossed, including a jump straight to it without a prior move.
    const direction = position.reorderDirection;
    if (hit && listElement?.contains(hit) && direction) {
      const bounds = hit.closest("li")?.getBoundingClientRect();
      if (
        hit === listElement ||
        (bounds?.height && (direction > 0 ? clientY < bounds.top : clientY >= bounds.bottom))
      ) {
        const crossed = document.elementFromPoint(clientX, clientY - direction * 2);
        if (listElement.contains(crossed)) hit = crossed;
      }
    }
    const hitRow = hit instanceof Element ? hit.closest("li") : null;
    // A whole project is one target among the top-level units; inside
    // a project's own drag, its header is not a row at all.
    let unitRow = hit instanceof Element ? hit.closest<HTMLElement>("[data-reorder-unit]") : null;
    while (unitRow && !visibleIds.includes(unitRow.dataset.reorderUnit ?? "")) {
      unitRow = unitRow.parentElement?.closest<HTMLElement>("[data-reorder-unit]") ?? null;
    }
    const row =
      current.mode === "unit" ? (unitRow ?? hitRow) : hitRow?.hasAttribute("data-reorder-unit") ? null : hitRow;
    const targetThreadId = row
      ?.querySelector<HTMLAnchorElement>("[data-sidebar-thread-id]")
      ?.getAttribute("data-sidebar-thread-id");
    const targetId =
      current.mode === "unit" && unitRow
        ? unitRow.getAttribute("data-reorder-unit")
        : current.mode === "unit"
          ? storedOrderUnitsRef.current.find(
              (unit) => visibleIds.includes(unit.key) && !!targetThreadId && unit.ids.includes(targetThreadId),
            )?.key
          : targetThreadId;

    const previousSlot = enteringSlot;
    enteringSlot = null;
    let nestRow: string | null | undefined;
    let nextIds: string[] | null = null;
    if (row && targetId && visibleIds.includes(targetId) && current.movingId !== targetId) {
      const targetDirection = Math.sign(current.ids.indexOf(targetId) - current.ids.indexOf(current.movingId));
      // Measure the stable slot, never the animated card. The half facing
      // the source offers nesting until the cursor reaches the midpoint.
      const { entering, parentId } = resolveSlot(row, targetThreadId, clientY, targetDirection, canNest);
      if (targetDirection === direction || (entering && previousSlot === targetId)) {
        if (entering) enteringSlot = targetId;
        nestRow = parentId;
        // A fast jump may have crossed several other rows already.
        const before = entering ? targetDirection > 0 : targetDirection < 0;
        nextIds = movePinnedId(current.ids, current.movingId, targetId, before ? "before" : "after");
      }
    } else if (!targetId && listElement) {
      // Headers, padding and the run-off below the last row are not rows,
      // so hit-testing alone strands a drag aimed at either end of a
      // shelf. Resolve those against the list box instead — but only
      // directly above or below it, or a pointer parked off to the side
      // of the sidebar would keep snapping the row to an end.
      const listRect = listElement.getBoundingClientRect();
      const within = clientX >= listRect.left && clientX <= listRect.right;
      const before = within && clientY < listRect.top && position.reorderDirection < 0;
      const after = within && clientY > listRect.bottom && position.reorderDirection > 0;
      const edgeId = before
        ? current.ids.find((id) => id !== current.movingId)
        : after
          ? [...current.ids].reverse().find((id) => id !== current.movingId)
          : undefined;
      if (edgeId) {
        nextIds = movePinnedId(current.ids, current.movingId, edgeId, before ? "before" : "after");
      }
    }

    if (nextIds && !sameOrder(nextIds, current.ids)) {
      dragPreviewRef.current?.capture();
      const next = { ...current, ids: nextIds };
      dragOrderRef.current = next;
      setDragOrder(next);
    }
    return nestRow;
  };
}
