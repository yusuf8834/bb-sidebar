/** Gaps and the midpoint itself belong to insertion. */
export function inEntryHalf(bounds: DOMRect, clientY: number, direction: number) {
  return (
    bounds.height > 0 &&
    clientY >= bounds.top &&
    clientY < bounds.bottom &&
    (clientY - (bounds.top + bounds.height / 2)) * direction < 0
  );
}

/** The top-level card whose tree holds this child, so dropping there changes nothing. */
export function ownTree(row: Element) {
  return row.closest("[data-drag-visual]")?.parentElement ?? null;
}

/** Sorted and grouped Active has no slots to insert into, so its whole
 * section stands in for its header, except over the child's own tree. */
export function inUnparentArea(element: Element | null, tree: Element | null) {
  return !!element?.closest("[data-unparent-area]") && !tree?.contains(element);
}

/** Outside the source list there is no ordering slot to tell us which side
 * we entered. Keep that direction until we leave the row, even on release. */
export function createRowEntryTracker() {
  let row: string | null = null;
  let entry = 0;
  return (id: string | null, direction: number) => {
    if (row !== id) {
      row = id;
      entry = direction;
    }
    return entry;
  };
}
