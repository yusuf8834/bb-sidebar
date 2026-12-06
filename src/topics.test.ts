import { describe, expect, it } from "vitest";
import { sidebarThread as thread } from "./test-fixtures";
import {
  NO_TOPIC,
  countByTopic,
  filterByTopic,
  isQuietRow,
  layoutTopicGroups,
  reconcileTopicScope,
  topicOptions,
  topicKeysByThread,
  topicName,
  topicRootIds,
} from "./topics";

const topics = [
  { id: "sec_a", name: "Alpha" },
  { id: "sec_b", name: "Beta" },
];

describe("topicRootIds", () => {
  it("walks to the topmost unarchived ancestor", () => {
    const root = thread({ id: "root" });
    const child = thread({ id: "child", parentThreadId: "root" });
    const grandchild = thread({ id: "grandchild", parentThreadId: "child" });
    expect(topicRootIds([root, child, grandchild])).toEqual(
      new Map([
        ["root", "root"],
        ["child", "root"],
        ["grandchild", "root"],
      ]),
    );
  });
  it("stops below an archived parent and at a missing one", () => {
    const archived = thread({ id: "old", isArchived: true });
    const orphan = thread({ id: "orphan", parentThreadId: "old" });
    const lost = thread({ id: "lost", parentThreadId: "gone" });
    const roots = topicRootIds([archived, orphan, lost]);
    expect(roots.get("orphan")).toBe("orphan");
    expect(roots.get("lost")).toBe("lost");
  });
  it("ends on a cycle", () => {
    const a = thread({ id: "a", parentThreadId: "b" });
    const b = thread({ id: "b", parentThreadId: "a" });
    expect(topicRootIds([a, b]).get("a")).toBe("b");
  });
});

describe("topicKeysByThread", () => {
  it("gives children and side chats their root's section", () => {
    const root = thread({ id: "root", sectionId: "sec_a" });
    const child = thread({ id: "child", parentThreadId: "root", sectionId: "sec_b" });
    const sideChat = thread({ id: "side", parentThreadId: "child", sectionId: null, isHidden: true });
    const loose = thread({ id: "loose" });
    const keys = topicKeysByThread([root, child, sideChat, loose]);
    expect(keys.get("child")).toBe("sec_a");
    expect(keys.get("side")).toBe("sec_a");
    expect(keys.get("loose")).toBe(NO_TOPIC);
  });
  it("follows a raw side chat to its source thread", () => {
    const root = thread({ id: "root", sectionId: "sec_b" });
    const raw = thread({ id: "raw", originPluginId: "side-chat", sourceThreadId: "root", isHidden: true });
    expect(topicKeysByThread([root, raw]).get("raw")).toBe("sec_b");
  });
});

describe("filterByTopic and counts", () => {
  const a = thread({ id: "a", sectionId: "sec_a" });
  const b = thread({ id: "b", sectionId: "sec_b" });
  const c = thread({ id: "c" });
  const keys = topicKeysByThread([a, b, c]);
  it("keeps everything for an empty selection and filters otherwise", () => {
    expect(filterByTopic([a, b, c], keys, [])).toEqual([a, b, c]);
    expect(filterByTopic([a, b, c], keys, ["sec_b"])).toEqual([b]);
    expect(filterByTopic([a, b, c], keys, ["sec_a", NO_TOPIC])).toEqual([a, c]);
  });
  it("lists topics with live rows first, each part in section order", () => {
    const counts = countByTopic([a, c], keys);
    expect(topicOptions(topics, counts)).toEqual([
      { key: "sec_a", name: "Alpha", count: 1 },
      { key: NO_TOPIC, name: "No topic", count: 1 },
      { key: "sec_b", name: "Beta", count: 0 },
    ]);
  });
});

describe("reconcileTopicScope and topicName", () => {
  it("drops a deleted section and keeps the others", () => {
    const kept = ["sec_a", NO_TOPIC];
    expect(reconcileTopicScope(kept, topics)).toBe(kept);
    expect(reconcileTopicScope(["sec_gone", "sec_b"], topics)).toEqual(["sec_b"]);
    expect(reconcileTopicScope([], topics)).toEqual([]);
  });
  it("names known, unknown and missing topics", () => {
    expect(topicName("sec_b", topics)).toBe("Beta");
    expect(topicName("sec_new", topics)).toBe("Topic");
    expect(topicName(NO_TOPIC, topics)).toBe("No topic");
  });
});

describe("isQuietRow", () => {
  const context = {
    activeThreadId: null,
    childrenByParentId: new Map(),
    isWorking: () => false,
    isWoke: () => false,
  };
  it("is quiet when read, idle and without news", () => {
    expect(isQuietRow(thread({ id: "a" }), context)).toBe(true);
  });
  it("is loud when unread, open, woke, working, or asking", () => {
    expect(isQuietRow(thread({ id: "a", isUnread: true }), context)).toBe(false);
    expect(isQuietRow(thread({ id: "a" }), { ...context, activeThreadId: "a" })).toBe(false);
    expect(isQuietRow(thread({ id: "a" }), { ...context, isWoke: () => true })).toBe(false);
    expect(isQuietRow(thread({ id: "a" }), { ...context, isWorking: () => true })).toBe(false);
    expect(isQuietRow(thread({ id: "a", hasPendingInteraction: true }), context)).toBe(false);
  });
  it("is loud when a child has news", () => {
    const child = thread({ id: "c", parentThreadId: "a", indicator: "unread-success" });
    expect(isQuietRow(thread({ id: "a" }), { ...context, childrenByParentId: new Map([["a", [child]]]) })).toBe(false);
  });
});

describe("layoutTopicGroups", () => {
  const loud = thread({ id: "loud", sectionId: "sec_b", isUnread: true });
  const quietB = thread({ id: "quietB", sectionId: "sec_b" });
  const quietA = thread({ id: "quietA", sectionId: "sec_a", indicator: "none" });
  const loose = thread({ id: "loose", isUnread: true });
  const all = [loose, quietB, loud, quietA];
  const options = {
    topics,
    topicKeys: topicKeysByThread(all),
    isQuiet: (candidate: { isUnread: boolean }) => !candidate.isUnread,
    expandedTopics: new Map<string, boolean>(),
    quietExpandedTopics: new Set<string>(),
    activeThreadId: null,
  };
  it("orders by section with No topic last and hides quiet rows", () => {
    const groups = layoutTopicGroups(all, options);
    expect(groups.map((group) => group.key)).toEqual(["sec_a", "sec_b", NO_TOPIC]);
    const beta = groups[1]!;
    expect(beta.threads).toEqual([loud]);
    expect(beta.hiddenQuietCount).toBe(1);
    expect(beta.canFoldQuiet).toBe(true);
    expect(beta.expanded).toBe(true);
  });
  it("folds a topic with only quiet rows", () => {
    const alpha = layoutTopicGroups(all, options)[0]!;
    expect(alpha.expanded).toBe(false);
    expect(alpha.threads).toEqual([]);
    expect(alpha.threadCount).toBe(1);
  });
  it("shows quiet rows on request and honors a user toggle", () => {
    const groups = layoutTopicGroups(all, {
      ...options,
      expandedTopics: new Map([
        ["sec_a", true],
        ["sec_b", false],
      ]),
      quietExpandedTopics: new Set(["sec_a"]),
    });
    expect(groups[0]!.threads).toEqual([quietA]);
    expect(groups[0]!.canFoldQuiet).toBe(false);
    expect(groups[1]!.threads).toEqual([]);
    expect(groups[1]!.alerts).toEqual([]);
  });
  it("keeps the open thread in a folded group and alerts for hidden news", () => {
    const done = thread({ id: "done", sectionId: "sec_a", indicator: "unread-success" });
    const groups = layoutTopicGroups([quietA, done], {
      ...options,
      topicKeys: topicKeysByThread([quietA, done]),
      expandedTopics: new Map([["sec_a", false]]),
      activeThreadId: "quietA",
    });
    expect(groups[0]!.threads).toEqual([quietA]);
    expect(groups[0]!.alerts).toEqual([{ kind: "done", count: 1 }]);
  });
});
