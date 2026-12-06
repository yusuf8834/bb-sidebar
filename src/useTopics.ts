import { useCallback, useEffect, useMemo } from "react";
import type { PluginSidebarThread } from "@get-bb/plugin-sdk/app";
import type { useSidebarThreads } from "./bb-sdk";
import { NO_TOPIC, reconcileTopicScope, topicKeysByThread, type Topic } from "./topics";
import { topicExpansionCodec, topicQuietExpansionCodec, topicScopeCodec } from "./lib/inbox-preference-codecs";
import { STORAGE_KEYS } from "./lib/storage-keys";
import { usePersistedPreference } from "./lib/use-persisted-preference";

const NO_SECTIONS: ReturnType<typeof useSidebarThreads>["sections"] = [];

/**
 * Topics (bb sections), each thread's topic, the topics the list is filtered
 * to, and which topic headers are open. Sections arrive in bb's order.
 */
export function useTopics({
  threads,
  sections,
  status,
}: {
  threads: readonly PluginSidebarThread[];
  // Hosts before sections reached the sidebar snapshot leave it out.
  sections: ReturnType<typeof useSidebarThreads>["sections"] | undefined;
  status: ReturnType<typeof useSidebarThreads>["status"];
}) {
  const sectionList = sections ?? NO_SECTIONS;
  const topics = useMemo<Topic[]>(
    () => sectionList.map((section) => ({ id: section.id, name: section.name })),
    [sectionList],
  );
  const keys = useMemo(() => topicKeysByThread(threads), [threads]);
  const [scope, setScope] = usePersistedPreference(STORAGE_KEYS.topicScope.key, topicScopeCodec);
  const [expanded, setExpanded] = usePersistedPreference(STORAGE_KEYS.topicExpansion.key, topicExpansionCodec);
  const [quietExpanded, setQuietExpanded] = usePersistedPreference(
    STORAGE_KEYS.topicQuietExpansion.key,
    topicQuietExpansionCodec,
  );
  useEffect(() => {
    // Loading and failed responses cannot tell us whether a section was deleted.
    if (status !== "ready") return;
    setScope((current) => reconcileTopicScope(current, topics));
    const known = new Set([NO_TOPIC, ...topics.map((topic) => topic.id)]);
    setExpanded((current) =>
      [...current.keys()].every((key) => known.has(key))
        ? current
        : new Map([...current].filter(([key]) => known.has(key))),
    );
    setQuietExpanded((current) =>
      [...current].every((key) => known.has(key)) ? current : new Set([...current].filter((key) => known.has(key))),
    );
  }, [status, topics, setScope, setExpanded, setQuietExpanded]);
  const toggleScope = useCallback(
    (key: string) =>
      setScope((current) => (current.includes(key) ? current.filter((item) => item !== key) : [...current, key])),
    [setScope],
  );
  const toggleTopic = useCallback(
    (key: string, isExpanded: boolean) => setExpanded((current) => new Map(current).set(key, !isExpanded)),
    [setExpanded],
  );
  const toggleQuiet = useCallback(
    (key: string) =>
      setQuietExpanded((current) => {
        const next = new Set(current);
        if (!next.delete(key)) next.add(key);
        return next;
      }),
    [setQuietExpanded],
  );
  return { topics, keys, scope, setScope, toggleScope, expanded, quietExpanded, toggleTopic, toggleQuiet };
}

export type TopicsState = ReturnType<typeof useTopics>;
