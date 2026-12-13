import type { PluginSidebarThread } from "@get-bb/plugin-sdk";

export function reconcileProjectScope(scope: string[], projects: readonly { id: string }[]): string[] {
  const available = new Set(projects.map((project) => project.id));
  const remaining = scope.filter((id) => available.has(id));
  return remaining.length === scope.length ? scope : remaining;
}

/**
 * The sort that defines this sidebar: newest thread on top, and NOTHING moves
 * it afterwards. Activity never re-orders the list, so a row holds its place
 * from creation until you park it and the screen only changes when you act.
 * Status is carried by the card, not by position.
 *
 * Ties break on id so the order is total and stable across renders.
 */
export function sortByCreatedAtDescending<T extends { readonly id: string; readonly createdAt: number }>(
  threads: readonly T[],
): T[] {
  return [...threads].sort((left, right) => right.createdAt - left.createdAt || left.id.localeCompare(right.id));
}

/** Newest parked work first, falling back to bb's last activity timestamp. */
export function sortSettledThreads<
  T extends {
    readonly id: string;
    readonly latestAttentionAt: number;
    readonly updatedAt: number;
  },
>(threads: readonly T[], settledAtFor: (thread: T) => number | null): T[] {
  return [...threads].sort((left, right) => {
    const leftAt = settledAtFor(left) ?? Math.max(left.latestAttentionAt, left.updatedAt);
    const rightAt = settledAtFor(right) ?? Math.max(right.latestAttentionAt, right.updatedAt);
    return rightAt - leftAt || left.id.localeCompare(right.id);
  });
}

/** The title as stored, for editing: mentions stay tokens so a rename keeps them. */
export function threadStoredTitle(thread: Pick<PluginSidebarThread, "title" | "titleFallback">): string {
  const title = thread.title?.trim();
  if (title) return title;
  const fallback = thread.titleFallback?.trim();
  return fallback ? fallback : "Untitled thread";
}

/**
 * Whether bb resolved mentions in the title. bb's `displayTitle` is the title,
 * else the fallback, with every mention it knows (threads, projects, sections,
 * folders, files) resolved to a name, so for a named thread it differs from
 * the stored text only when something was resolved. This follows bb's mention
 * syntax instead of copying it.
 */
export function threadTitleHasMentions(thread: PluginSidebarThread): boolean {
  if (!thread.title?.trim() && !thread.titleFallback?.trim()) return false;
  const resolved = thread.displayTitle?.trim();
  return !!resolved && resolved !== threadStoredTitle(thread);
}

/** The title as bb shows it: mentions resolved to names, anything else exactly as stored. */
export function threadDisplayTitle(thread: PluginSidebarThread): string {
  return threadTitleHasMentions(thread) ? thread.displayTitle.trim() : threadStoredTitle(thread);
}

/**
 * Server-built messages quote stored titles, mention tokens and all, because
 * only the app has bb's resolved names. Swap each mention title for its name.
 * Mention tokens make a stored title distinctive, and plain titles are left
 * alone, so nothing else in the text can match.
 */
export function resolveThreadTitlesIn(text: string, threads: readonly PluginSidebarThread[]): string {
  const titles = threads
    .filter(threadTitleHasMentions)
    .map((thread) => [threadStoredTitle(thread), threadDisplayTitle(thread)] as const)
    // A title that contains another is replaced first.
    .sort(([left], [right]) => right.length - left.length);
  return titles.reduce((resolved, [stored, display]) => resolved.split(stored).join(display), text);
}

/** Projects whose name matches the picker query; every project when blank. */
export function filterProjectsByName<T extends { name: string }>(projects: readonly T[], query: string): T[] {
  const normalized = query.trim().toLowerCase();
  if (normalized.length === 0) return [...projects];
  return projects.filter((project) => project.name.toLowerCase().includes(normalized));
}

/** Threads in the chosen projects; an empty selection includes every project. */
export function filterByProjects(
  threads: readonly PluginSidebarThread[],
  projectIds: readonly string[],
): PluginSidebarThread[] {
  if (projectIds.length === 0) return [...threads];
  const selected = new Set(projectIds);
  return threads.filter((thread) => selected.has(thread.projectId));
}

/** Threads on the chosen machines; an empty selection includes every machine. */
export function filterByMachines(
  threads: readonly PluginSidebarThread[],
  hostIds: readonly string[],
): PluginSidebarThread[] {
  if (hostIds.length === 0) return [...threads];
  const selected = new Set(hostIds);
  return threads.filter((thread) => thread.host !== null && selected.has(thread.host.id));
}

/** Drops machines that no longer have live threads, or clears when fewer than two machines exist. */
export function reconcileMachineScope(scope: readonly string[], machines: readonly { id: string }[]): string[] {
  if (scope.length === 0) return scope as string[];
  if (machines.length < 2) return [];
  const valid = new Set(machines.map((machine) => machine.id));
  const next = scope.filter((id) => valid.has(id));
  return next.length === scope.length ? (scope as string[]) : next;
}

/** Archived threads never belong in the inbox. */
export function visibleInboxThreads(threads: readonly PluginSidebarThread[]): PluginSidebarThread[] {
  return threads.filter((thread) => !thread.isArchived);
}

/** Pinned first (they are the user's own ordering), then the static sort. */
export function partitionPinned(threads: readonly PluginSidebarThread[]): {
  pinned: PluginSidebarThread[];
  inbox: PluginSidebarThread[];
} {
  const pinned: PluginSidebarThread[] = [];
  const inbox: PluginSidebarThread[] = [];
  for (const thread of threads) {
    (thread.isPinned ? pinned : inbox).push(thread);
  }
  return { pinned, inbox };
}

interface TreeThread {
  readonly id: string;
  readonly parentThreadId: string | null;
}

/**
 * The row that carries each thread in the sidebar: the thread itself when its
 * parent is not in the list, else the row that carries its parent. Children
 * have no row of their own while their parent is on screen; they are listed
 * inside the parent's row and go wherever that row goes, so they share its
 * shelf. A cycle has no row at all, and its threads map to null.
 *
 * The sidebar and `bb sidebar list` both place threads by this rule.
 */
export function shelfRowIds<T extends TreeThread>(threads: readonly T[]): ReadonlyMap<string, string | null> {
  const byId = new Map(threads.map((thread) => [thread.id, thread] as const));
  const rows = new Map<string, string | null>();
  for (const thread of threads) {
    const visited = new Set<string>();
    let current: T | undefined = thread;
    while (current && current.parentThreadId !== null && byId.has(current.parentThreadId)) {
      visited.add(current.id);
      current = visited.has(current.parentThreadId) ? undefined : byId.get(current.parentThreadId);
    }
    rows.set(thread.id, current?.id ?? null);
  }
  return rows;
}

/**
 * Every thread with the row that carries it (`shelfRowIds`) and that row's
 * shelf, decided once per row. `bb sidebar list` and the live-thread filter
 * place threads this way across all projects; each decides a row's shelf.
 */
export function placeOnRowShelves<T extends TreeThread, Shelf>(
  threads: readonly T[],
  shelfOfRow: (rowThread: T) => Shelf,
): { thread: T; rowThread: T; shelf: Shelf }[] {
  const byId = new Map(threads.map((thread) => [thread.id, thread] as const));
  const rowIds = shelfRowIds(threads);
  const shelves = new Map<string, Shelf>();
  return threads.map((thread) => {
    // A thread in a parent cycle has no sidebar row; it keeps its own.
    const rowThread = byId.get(rowIds.get(thread.id) ?? thread.id)!;
    if (!shelves.has(rowThread.id)) shelves.set(rowThread.id, shelfOfRow(rowThread));
    return { thread, rowThread, shelf: shelves.get(rowThread.id)! };
  });
}

/**
 * Child threads leave the flat list and are listed inside their parent's row
 * instead, behind its child badge.
 *
 * A child is only hidden when its parent is actually on screen. An orphan
 * (parent archived, deleted, or filtered out by the project scope) stays in
 * the list, because hiding it would make it unreachable everywhere.
 */
export function hideChildrenOfVisibleParents<T extends TreeThread>(threads: readonly T[]): T[] {
  const rows = shelfRowIds(threads);
  return threads.filter((thread) => rows.get(thread.id) === thread.id);
}
