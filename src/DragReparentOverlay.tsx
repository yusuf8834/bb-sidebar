import { useLayoutEffect, type RefObject } from "react";
import { DRAG_LIFT_CLASS } from "./drag-preview";
import { showsDragCard, type ThreadDragReparentState } from "./drag-reparent";
import { cn } from "./lib/utils";

// The preview lives inside the sidebar, outside the scrolling list. Moving
// it never changes a row's measurements or the midpoint used for insertion.
export function positionDragCard(card: HTMLElement, y: number) {
  card.style.transform = `translate3d(0, clamp(0px, ${y}px - var(--drag-origin) - 50%, var(--drag-height) - 100%), 0)`;
}

export function DragReparentOverlay({
  reparentDrag,
  dragCardRef,
  cursorYRef,
}: {
  reparentDrag: ThreadDragReparentState | null;
  dragCardRef: RefObject<HTMLDivElement | null>;
  cursorYRef: RefObject<number>;
}) {
  const visible = !!reparentDrag && showsDragCard(reparentDrag);
  useLayoutEffect(() => {
    const card = dragCardRef.current;
    if (!visible || !card?.parentElement) return;
    const bounds = card.parentElement.getBoundingClientRect();
    card.style.setProperty("--drag-origin", `${bounds.top}px`);
    card.style.setProperty("--drag-height", `${bounds.height}px`);
    positionDragCard(card, cursorYRef.current);
  }, [cursorYRef, dragCardRef, visible]);

  if (!visible || !reparentDrag) return null;
  const { movingTitle, targetParentId, targetParentTitle } = reparentDrag;
  const nesting = targetParentId !== null;

  return (
    <div
      ref={dragCardRef}
      data-drag-card={nesting ? "child" : "top"}
      className={cn(
        "pointer-events-none absolute right-2 top-0 z-[60] flex h-10 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-foreground",
        nesting ? "left-9" : "left-2",
        DRAG_LIFT_CLASS,
      )}
    >
      {nesting ? (
        <span aria-hidden className="shrink-0 text-sm text-muted-foreground">
          ↳
        </span>
      ) : null}
      <span className="flex min-w-0 flex-col">
        <span className="truncate">{movingTitle}</span>
        <span className="truncate text-2xs font-normal text-muted-foreground">
          {nesting ? `Nest under ${targetParentTitle}` : "Move to top level"}
        </span>
      </span>
    </div>
  );
}
