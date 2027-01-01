/** Gaps and the midpoint itself belong to insertion. */
export function inEntryHalf(bounds: DOMRect, clientY: number, direction: number) {
  return (
    bounds.height > 0 &&
    clientY >= bounds.top &&
    clientY < bounds.bottom &&
    (clientY - (bounds.top + bounds.height / 2)) * direction < 0
  );
}

/** A child on its way out of its tree nests only here, so a row's edges stay free to unparent. */
export function inMiddleHalf(bounds: DOMRect, clientY: number) {
  return Math.abs(clientY - (bounds.top + bounds.height / 2)) < bounds.height / 4;
}

/** Sorted and grouped Active has no slots to insert into, so its whole section
 * and the blank space below it stand in for its header. The child's own tree
 * doesn't count, nor does space past a lower shelf the child came from. */
export function createUnparentArea(row: Element) {
  const tree = row.closest("[data-drag-visual]")?.parentElement;
  // Keep the shelf, not the row: a live slot in Pinned unmounts the row, and a new one replaces it.
  let home = row.closest("section");
  for (let outer = home; outer; outer = outer.parentElement?.closest("section") ?? null) home = outer;
  return (element: Element | null, clientY: number) => {
    if (element?.closest("[data-unparent-area]")) return !tree?.contains(element);
    if (!element || element.closest("section")) return false;
    const area = element.closest("[data-list-motion-scroller]")?.querySelector("[data-unparent-area]");
    if (!area) return false;
    const end = area.getBoundingClientRect().bottom;
    const from = home?.getBoundingClientRect();
    return clientY >= end && !(from && from.top >= end && clientY >= from.bottom);
  };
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
