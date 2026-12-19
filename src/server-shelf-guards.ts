import { randomUUID } from "node:crypto";

// Toasts can outlive a newer shelf choice, even in another client. Use a
// fresh identity rather than the clock: two identical writes can share a
// millisecond, and Wake now deletes its row entirely. Reloads fail closed.
export function createShelfGuards() {
  // Woke can be dismissed long after a toast expires. Keep one identity
  // per visible snooze until the corresponding row changes.
  const snoozes = new Map<string, string>();
  const recent = new Map<string, { revision: string; tree?: ReadonlySet<string> }>();

  function snoozeRevision(threadId: string) {
    let revision = snoozes.get(threadId);
    if (!revision) {
      revision = randomUUID();
      snoozes.set(threadId, revision);
    }
    return revision;
  }

  function remember(threadId: string, tree?: ReadonlySet<string>) {
    // Only Undo needs these, including for rows removed by Wake now.
    while (recent.size >= 100) recent.delete(recent.keys().next().value!);
    const revision = randomUUID();
    recent.set(threadId, { revision, tree });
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
    } else if (snoozes.get(threadId) === expected || entry?.revision === expected) return;
    throw new Error("This thread has changed. Your newer shelf choice was kept.");
  }

  return { snoozeRevision, remember, changed, check };
}
