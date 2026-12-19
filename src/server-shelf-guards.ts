import { randomUUID } from "node:crypto";
import type { StoredLifecycleRow } from "./server-lifecycle";

interface ShelfRevision {
  revision: string;
  previousActive?: StoredLifecycleRow;
  tree?: ReadonlySet<string>;
}

// Toasts can outlive a newer shelf choice, even in another client. Use a
// fresh identity rather than the clock: two identical writes can share a
// millisecond. Reloads invalidate outstanding Undo actions.
export function createShelfGuards() {
  // Woke can be dismissed long after a toast expires. Keep one identity
  // per visible snooze until the corresponding row changes.
  const snoozes = new Map<string, ShelfRevision>();
  const recent = new Map<string, ShelfRevision>();

  function snoozeRevision(threadId: string, previousActive?: StoredLifecycleRow) {
    let entry = snoozes.get(threadId);
    if (!entry) {
      entry = { revision: randomUUID(), previousActive };
      snoozes.set(threadId, entry);
    }
    return entry.revision;
  }

  function remember(threadId: string, snapshot: Omit<ShelfRevision, "revision"> = {}) {
    // Only Undo needs these, including for rows removed by Wake now.
    while (recent.size >= 100) recent.delete(recent.keys().next().value!);
    const revision = randomUUID();
    recent.set(threadId, { revision, ...snapshot });
    return revision;
  }

  function changed(threadId: string) {
    snoozes.delete(threadId);
    recent.delete(threadId);
    // Undo of Un-settle would settle the whole tree again.
    for (const [root, entry] of recent) {
      if (entry.tree?.has(threadId)) recent.delete(root);
    }
  }

  function check(threadId: string, expected: string | undefined, tree?: ReadonlySet<string>) {
    if (expected === undefined) return;
    const entry = recent.get(threadId);
    if (tree) {
      const previous = entry?.tree;
      if (entry?.revision === expected && previous?.size === tree.size && [...tree].every((id) => previous.has(id)))
        return;
    } else {
      const snooze = snoozes.get(threadId);
      if (snooze?.revision === expected) return snooze.previousActive;
      if (entry?.revision === expected) return entry.previousActive;
    }
    throw new Error("This thread has changed. Your newer shelf choice was kept.");
  }

  return { snoozeRevision, remember, changed, check };
}
