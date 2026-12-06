import type { PluginSidebarThread } from "@get-bb/plugin-sdk";
import type { GroupAlert } from "./inbox-layout";
import { childSubtree, threadNewsKind, type ChildStatusKind, type ThreadWorking } from "./child-status";

/**
 * A topic is a bb section. A thread's topic is the section of its root: the
 * top of its parent chain among threads that are not archived. Child threads
 * and side chats inherit it, so one assignment moves the whole tree.
 */
export interface Topic {
  readonly id: string;
  readonly name: string;
}

/** The key of the group that holds threads with no topic. */
export const NO_TOPIC = "none";

interface TopicThread {
  readonly id: string;
  readonly parentThreadId: string | null;
  readonly sectionId: string | null;
  readonly isArchived: boolean;
  readonly originPluginId?: string | null;
  readonly sourceThreadId?: string | null;
}

/** A side chat bb lists raw has no parent; the sidebar nests it under its source. */
function topicParentId(thread: TopicThread): string | null {
  return thread.parentThreadId ?? (thread.originPluginId === "side-chat" ? (thread.sourceThreadId ?? null) : null);
}

/** Each thread's root: its topmost unarchived ancestor, or itself. Cycles stop the walk. */
export function topicRootIds<T extends TopicThread>(threads: readonly T[]): ReadonlyMap<string, string> {
  const byId = new Map(threads.map((thread) => [thread.id, thread] as const));
  const roots = new Map<string, string>();
  for (const thread of threads) {
    const visited = new Set([thread.id]);
    let root = thread;
    const parentOf = (child: T) => {
      const parentId = topicParentId(child);
      return parentId === null ? undefined : byId.get(parentId);
    };
    let parent = parentOf(root);
    while (parent && !parent.isArchived && !visited.has(parent.id)) {
      visited.add(parent.id);
      root = parent;
      parent = parentOf(root);
    }
    roots.set(thread.id, root.id);
  }
  return roots;
}

/** Each thread's topic key: its root's section id, else NO_TOPIC. */
export function topicKeysByThread<T extends TopicThread>(threads: readonly T[]): ReadonlyMap<string, string> {
  const byId = new Map(threads.map((thread) => [thread.id, thread] as const));
  const keys = new Map<string, string>();
  for (const [threadId, rootId] of topicRootIds(threads)) {
    keys.set(threadId, byId.get(rootId)?.sectionId ?? NO_TOPIC);
  }
  return keys;
}

/** Threads under the chosen topics; an empty selection keeps every thread. */
export function filterByTopic<T extends { readonly id: string }>(
  threads: readonly T[],
  topicKeys: ReadonlyMap<string, string>,
  selected: readonly string[],
): T[] {
  if (selected.length === 0) return [...threads];
  const keys = new Set(selected);
  return threads.filter((thread) => keys.has(topicKeys.get(thread.id) ?? NO_TOPIC));
}

/** Topics deleted in bb leave the selection; the same array comes back when none did. */
export function reconcileTopicScope(selected: string[], topics: readonly Topic[]): string[] {
  const known = new Set([NO_TOPIC, ...topics.map((topic) => topic.id)]);
  return selected.every((key) => known.has(key)) ? selected : selected.filter((key) => known.has(key));
}

/** The topic's display name. A section bb has not listed yet reads as "Topic". */
export function topicName(key: string, topics: readonly Topic[]): string {
  if (key === NO_TOPIC) return "No topic";
  return topics.find((topic) => topic.id === key)?.name ?? "Topic";
}

/** How many rows each topic has, keyed like topicKeysByThread. */
export function countByTopic(
  threads: readonly { readonly id: string }[],
  topicKeys: ReadonlyMap<string, string>,
): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  for (const thread of threads) {
    const key = topicKeys.get(thread.id) ?? NO_TOPIC;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

/**
 * Every topic for the topic filter, with its live row count. Topics with
 * rows come first; each part keeps bb's section order with "No topic" last.
 */
export function topicOptions(
  topics: readonly Topic[],
  counts: ReadonlyMap<string, number>,
): { key: string; name: string; count: number }[] {
  const all = [...topics.map((topic) => ({ key: topic.id, name: topic.name })), { key: NO_TOPIC, name: "No topic" }];
  const options = all.map((topic) => ({ ...topic, count: counts.get(topic.key) ?? 0 }));
  return [...options.filter((option) => option.count > 0), ...options.filter((option) => option.count === 0)];
}

interface QuietContext {
  readonly activeThreadId: string | null;
  readonly childrenByParentId: ReadonlyMap<string, readonly PluginSidebarThread[]>;
  readonly isWorking: ThreadWorking;
  readonly isWoke: (thread: PluginSidebarThread) => boolean;
}

function hasNews(thread: PluginSidebarThread, isWorking: ThreadWorking): boolean {
  return thread.isUnread || threadNewsKind(thread) !== null || isWorking(thread);
}

/**
 * A row with nothing to say: read, idle, no question or failure anywhere in
 * its tree, not just woken, and not the open thread. Topic groups fold these
 * behind an "N quiet" line.
 */
export function isQuietRow(thread: PluginSidebarThread, context: QuietContext): boolean {
  if (thread.id === context.activeThreadId || context.isWoke(thread) || hasNews(thread, context.isWorking)) {
    return false;
  }
  const subtree = childSubtree(context.childrenByParentId.get(thread.id) ?? [], context.childrenByParentId);
  return !subtree.some((child) => child.id === context.activeThreadId || hasNews(child, context.isWorking));
}

export interface TopicGroup {
  readonly key: string;
  readonly name: string;
  /** Rows shown under the header, in shelf order. */
  readonly threads: PluginSidebarThread[];
  /** Quiet rows kept behind the "N quiet" line. */
  readonly hiddenQuietCount: number;
  /** Whether the group has quiet rows beside rows with news, so it offers the "N quiet" line. */
  readonly canFoldQuiet: boolean;
  readonly threadCount: number;
  readonly expanded: boolean;
  readonly quietExpanded: boolean;
  /** News in rows the header hides, so a folded topic still shows its alerts. */
  readonly alerts: GroupAlert[];
}

const ALERT_KINDS: readonly Exclude<ChildStatusKind, "working">[] = ["failed", "needs-you", "done"];

function alertsFor(threads: readonly PluginSidebarThread[]): GroupAlert[] {
  const counts = new Map<ChildStatusKind, number>();
  for (const thread of threads) {
    const kind = threadNewsKind(thread);
    if (kind) counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  return ALERT_KINDS.filter((kind) => counts.has(kind)).map((kind) => ({ kind, count: counts.get(kind)! }));
}

interface TopicLayoutOptions {
  readonly topics: readonly Topic[];
  readonly topicKeys: ReadonlyMap<string, string>;
  readonly isQuiet: (thread: PluginSidebarThread) => boolean;
  /** Headers the user opened or closed; a missing key takes the default. */
  readonly expandedTopics: ReadonlyMap<string, boolean>;
  readonly quietExpandedTopics: ReadonlySet<string>;
  readonly activeThreadId: string | null;
}

/**
 * Active rows grouped by topic, in bb's section order with "No topic" last.
 * A topic opens by default only when it has a row that is not quiet, so a
 * topic with nothing going on folds to its header. The open thread always
 * shows, even in a folded group.
 */
export function layoutTopicGroups(threads: readonly PluginSidebarThread[], options: TopicLayoutOptions): TopicGroup[] {
  const byKey = new Map<string, PluginSidebarThread[]>();
  for (const thread of threads) {
    const key = options.topicKeys.get(thread.id) ?? NO_TOPIC;
    const group = byKey.get(key);
    if (group) group.push(thread);
    else byKey.set(key, [thread]);
  }
  const order = [...options.topics.map((topic) => topic.id), NO_TOPIC];
  // A section that bb lists late (or not at all yet) still gets a group.
  for (const key of byKey.keys()) if (!order.includes(key)) order.splice(order.length - 1, 0, key);
  const groups: TopicGroup[] = [];
  for (const key of order) {
    const rows = byKey.get(key);
    if (!rows) continue;
    const quiet = new Set(rows.filter(options.isQuiet).map((thread) => thread.id));
    const expanded = options.expandedTopics.get(key) ?? quiet.size < rows.length;
    const quietExpanded = options.quietExpandedTopics.has(key);
    // Hiding every row would leave an open topic empty, so quiet rows fold
    // only beside a row with news.
    const hideQuiet = !quietExpanded && quiet.size < rows.length;
    const shown = rows.filter((thread) =>
      expanded ? !hideQuiet || !quiet.has(thread.id) : thread.id === options.activeThreadId,
    );
    const shownIds = new Set(shown.map((thread) => thread.id));
    groups.push({
      key,
      name: topicName(key, options.topics),
      threads: shown,
      hiddenQuietCount: expanded ? rows.filter((thread) => quiet.has(thread.id) && !shownIds.has(thread.id)).length : 0,
      canFoldQuiet: quiet.size > 0 && quiet.size < rows.length,
      threadCount: rows.length,
      expanded,
      quietExpanded,
      alerts: expanded ? [] : alertsFor(rows.filter((thread) => !shownIds.has(thread.id))),
    });
  }
  return groups;
}
