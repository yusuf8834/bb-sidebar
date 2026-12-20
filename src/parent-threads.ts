interface ParentThread {
  id: string;
  parentThreadId: string | null;
  isArchived: boolean;
}

// bb's MAX_THREAD_HIERARCHY_DEPTH counts the root and every non-deleted
// descendant, including archived children. The SDK exposes no depth limit.
const MAX_LEVELS = 4;

export function parentCandidates<T extends ParentThread>(threads: readonly T[], thread: ParentThread): T[] {
  const byId = new Map(threads.map((candidate) => [candidate.id, candidate]));
  const children = new Map<string, string[]>();
  for (const candidate of threads) {
    if (candidate.parentThreadId === null) continue;
    const siblings = children.get(candidate.parentThreadId) ?? [];
    siblings.push(candidate.id);
    children.set(candidate.parentThreadId, siblings);
  }
  const excluded = new Set<string>();
  const pending = [{ id: thread.id, levels: 1 }];
  let height = 1;
  while (pending.length > 0) {
    const { id, levels } = pending.pop()!;
    if (excluded.has(id)) continue;
    excluded.add(id);
    height = Math.max(height, levels);
    for (const child of children.get(id) ?? []) pending.push({ id: child, levels: levels + 1 });
  }
  return threads.filter((candidate) => {
    if (excluded.has(candidate.id)) return false;
    if (candidate.id === thread.parentThreadId) return true;
    if (candidate.isArchived) return false;
    // Like bb, stop at a missing ancestor. A cycle exhausts the budget.
    let parent: T | undefined = candidate;
    for (let levels = height; levels < MAX_LEVELS && parent; levels++) {
      if (parent.parentThreadId === null) return true;
      parent = byId.get(parent.parentThreadId);
      if (!parent) return true;
    }
    return false;
  });
}
