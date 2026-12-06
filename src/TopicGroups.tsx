import { useMemo } from "react";
import type { PluginSidebarThread } from "@get-bb/plugin-sdk/app";
import type { InboxThreadOptions } from "./InboxThreadRenderer";
import { Icon } from "./components/Icon";
import { cn } from "./lib/utils";
import { GroupAlertDots, groupAlertPhrase } from "./GroupAlertDots";
import { useInboxActivity, useInboxEnvironment } from "./InboxContext";
import { useListMotion } from "./useListMotion";
import { TRAILING_GLYPH_BOX_CLASS, useWorkingForDisplay } from "./StatusSlot";
import { isQuietRow, layoutTopicGroups, type TopicGroup } from "./topics";
import type { TopicsState } from "./useTopics";

/**
 * The Active shelf grouped under topic headers. A topic with only quiet rows
 * folds to its header, and an open topic keeps its quiet rows behind an
 * "N quiet" line.
 */
export function TopicGroups({
  threads,
  topics,
  renderThread,
}: {
  threads: readonly PluginSidebarThread[];
  topics: TopicsState;
  renderThread: (thread: PluginSidebarThread, options?: InboxThreadOptions) => React.ReactNode;
}) {
  const { childrenByParentId, lifecycle } = useInboxEnvironment();
  const { activeThreadId } = useInboxActivity();
  const isWorking = useWorkingForDisplay();
  const attachListMotionRef = useListMotion<HTMLUListElement>();
  const groups = useMemo(
    () =>
      layoutTopicGroups(threads, {
        topics: topics.topics,
        topicKeys: topics.keys,
        isQuiet: (thread) =>
          isQuietRow(thread, { activeThreadId, childrenByParentId, isWorking, isWoke: lifecycle.wokeFor }),
        expandedTopics: topics.expanded,
        quietExpandedTopics: topics.quietExpanded,
        activeThreadId,
      }),
    [activeThreadId, childrenByParentId, isWorking, lifecycle, threads, topics],
  );
  if (groups.length === 0) return null;
  return (
    <ul ref={attachListMotionRef} className="flex flex-col gap-px">
      {groups.map((group) => (
        <TopicGroupSection key={group.key} group={group} topics={topics}>
          {group.threads.map((thread) => renderThread(thread, { showChildAttention: group.expanded }))}
        </TopicGroupSection>
      ))}
    </ul>
  );
}

function TopicGroupSection({
  group,
  topics,
  children,
}: {
  group: TopicGroup;
  topics: TopicsState;
  children: React.ReactNode;
}) {
  const attachListMotionRef = useListMotion<HTMLUListElement>();
  return (
    <li className="list-none">
      <section aria-label={`${group.name} topic`}>
        <button
          type="button"
          aria-expanded={group.expanded}
          aria-label={`${group.name} (${group.threadCount})${groupAlertPhrase(group.alerts)}`}
          onClick={() => topics.toggleTopic(group.key, group.expanded)}
          className="flex w-full items-center gap-1.5 px-2.5 pb-1 pt-2 text-left text-2xs text-muted-foreground"
        >
          <Icon name="Tag" className="size-3 shrink-0 text-muted-foreground/60" aria-hidden />
          <span className="min-w-0 truncate font-medium">{group.name}</span>
          <span className="shrink-0 text-muted-foreground/50">{group.threadCount}</span>
          <GroupAlertDots alerts={group.alerts} />
          <span className="h-px flex-1 bg-sidebar-border/50" />
          <span className={TRAILING_GLYPH_BOX_CLASS}>
            <Icon
              name="ChevronDown"
              aria-hidden
              className={cn(
                "size-3 text-muted-foreground/50 transition-transform duration-150 ease-out motion-reduce:transition-none",
                group.expanded && "rotate-180",
              )}
            />
          </span>
        </button>
        <ul ref={attachListMotionRef} aria-label={`${group.name} active threads`} className="flex flex-col gap-px">
          {children}
        </ul>
        {group.expanded && group.canFoldQuiet ? (
          <button
            type="button"
            aria-expanded={group.quietExpanded}
            onClick={() => topics.toggleQuiet(group.key)}
            className="w-full px-2.5 py-0.5 text-left text-2xs text-muted-foreground/60 hover:text-foreground"
          >
            {group.quietExpanded ? "Hide quiet" : `${group.hiddenQuietCount} quiet`}
          </button>
        ) : null}
      </section>
    </li>
  );
}
