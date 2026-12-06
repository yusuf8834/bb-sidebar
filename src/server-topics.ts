import type { ServerContext, ServerHandlers } from "./server-context";

const SIDE_CHAT_PLUGIN_ID = "side-chat";
const MAX_DEPTH = 64;

interface ParentLinks {
  id: string;
  parentThreadId: string | null;
  sourceThreadId: string | null;
  originPluginId: string | null;
  archivedAt: number | null;
}

/** A side chat is a hidden fork; the sidebar nests it under its source thread. */
function parentOf(thread: ParentLinks): string | null {
  return thread.parentThreadId ?? (thread.originPluginId === SIDE_CHAT_PLUGIN_ID ? thread.sourceThreadId : null);
}

/** A section name, compared the way a person reads it. */
function sameName(left: string, right: string): boolean {
  return left.trim().toLocaleLowerCase() === right.trim().toLocaleLowerCase();
}

/**
 * Topics are bb sections set on a thread's root, the top of its parent chain
 * among threads that are not archived. The sidebar gives children and side
 * chats their root's topic, so one write moves the whole tree.
 */
export function createTopicHandlers(ctx: ServerContext) {
  const { sdk } = ctx.bb;

  async function rootThreadId(threadId: string): Promise<string> {
    let thread: ParentLinks = await sdk.threads.get({ threadId });
    const visited = new Set([thread.id]);
    for (let depth = 0; depth < MAX_DEPTH; depth += 1) {
      const parentId = parentOf(thread);
      if (parentId === null || visited.has(parentId)) break;
      let parent: ParentLinks;
      try {
        parent = await sdk.threads.get({ threadId: parentId });
      } catch {
        // A deleted parent leaves this thread as the top of its tree.
        break;
      }
      if (parent.archivedAt !== null) break;
      visited.add(parent.id);
      thread = parent;
    }
    return thread.id;
  }

  const handlers = {
    async setThreadTopic({ threadId, topic }) {
      const rootId = await rootThreadId(threadId);
      if (topic === null) {
        await sdk.threads.update({ threadId: rootId, sectionId: null });
        return { rootThreadId: rootId, topic: null, created: false };
      }
      const sections = await sdk.threadSections.list();
      let section =
        "sectionId" in topic
          ? sections.find((candidate) => candidate.id === topic.sectionId)
          : sections.find((candidate) => sameName(candidate.name, topic.name));
      if (!section && "sectionId" in topic) throw new Error(`No topic with id ${topic.sectionId}`);
      const created = !section;
      section ??= await sdk.threadSections.create({ name: (topic as { name: string }).name.trim() });
      await sdk.threads.update({ threadId: rootId, sectionId: section.id });
      return { rootThreadId: rootId, topic: { id: section.id, name: section.name }, created };
    },
  } satisfies Pick<ServerHandlers, "setThreadTopic">;
  return {
    handlers,
    /** Every topic, in bb's section order. */
    async listTopics(): Promise<{ id: string; name: string }[]> {
      return (await sdk.threadSections.list()).map(({ id, name }) => ({ id, name }));
    },
  };
}
