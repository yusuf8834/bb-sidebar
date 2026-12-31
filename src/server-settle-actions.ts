import type { ServerContext, ServerHandlers } from "./server-context";
import type { createServerLifecycle, StoredLifecycleRow, CleanupThread } from "./server-lifecycle";
import type { createServerSettleCleanup } from "./server-settle-cleanup";
import { randomUUID } from "node:crypto";
import { threadTreeIds } from "./thread-tree";
import { canPark } from "./lifecycle";
import { threadStoredTitle } from "./inbox";
import { sortPinnedThreads } from "./pinned-order";
import { EMPTY_RECLAIM } from "./reclaim";
import { runThreadTasks } from "./thread-tasks";

export function createServerSettleActions(
  ctx: ServerContext,
  lifecycle: ReturnType<typeof createServerLifecycle>,
  cleanup: ReturnType<typeof createServerSettleCleanup>,
) {
  const {
    loadPolicyThreads,
    isThreadUnread,
    threadSignals,
    readOne,
    sameLifecycle,
    withThreadChanges,
    loadSettleTree,
    writeMany,
    publishLifecycleChanges,
    write,
    settleTree,
    wakeAncestors,
  } = lifecycle;
  const { reclaimThreadResources, reclaimResults, cleanupError } = cleanup;
  // Undo belongs to one completed action, not to a later Return to Active.
  // Toasts are short-lived; bound snapshots and expire them after five minutes.
  const settleUndos = new Map<
    string,
    {
      threadId: string;
      settledAt: number;
      expiresAt: number;
      markedRead: Set<string>;
      /** Threads an Undo put back, perhaps before the clean-up was done with them. */
      restored: Set<string>;
      previous: Array<{ threadId: string; parentThreadId: string | null; row: StoredLifecycleRow | null }>;
    }
  >();
  ctx.bb.onDispose(() => settleUndos.clear());
  let lastManualSettleAt = 0;

  const matchesSettle = (row: StoredLifecycleRow | null, settledAt: number) =>
    row?.settledAt === settledAt &&
    row.settledOverride === "settled" &&
    row.parkedAt == null &&
    row.snoozedUntil === null &&
    row.snoozedAt === null;

  const markUnread = async (threadId: string) => {
    try {
      await ctx.bb.sdk.threads.markUnread({ threadId });
    } catch {
      // Best effort: the shelf restore already succeeded.
    }
  };

  const handlers = {
    async settle({ threadId, expectedRevision, replyWhenSaved }) {
      const allThreads = await loadPolicyThreads(true);
      const ids = new Set(threadTreeIds(allThreads, threadId));
      lifecycle.guards.check(threadId, expectedRevision, ids);
      const tree = allThreads.filter((thread) => ids.has(thread.id));
      if (!tree.some((thread) => thread.id === threadId)) throw new Error("Thread is no longer available");
      const { currentTree, now, previous, cleanupRows, cleanupOwner } = await withThreadChanges([...ids], async () => {
        const busy = tree.find((thread) => !canPark(threadSignals(thread)));
        if (busy) throw new Error(`Cannot settle while ${threadStoredTitle(busy)} is working or waiting for input`);
        const beforeRows = new Map(tree.map((thread) => [thread.id, readOne(thread.id)]));
        const pins = sortPinnedThreads(
          allThreads.filter((thread) => thread.pinnedAt !== null && thread.parentThreadId === null),
        );
        const unpinned: CleanupThread[] = [];
        try {
          for (const thread of tree) {
            if (thread.pinnedAt === null) continue;
            await ctx.bb.sdk.threads.unpin({ threadId: thread.id });
            unpinned.push(thread);
          }
          const currentTree = await loadSettleTree(threadId);
          lifecycle.guards.check(threadId, expectedRevision, ids);
          const beforeById = new Map(tree.map((thread) => [thread.id, thread]));
          if (
            currentTree.length !== tree.length ||
            currentTree.some((thread) => {
              const before = beforeById.get(thread.id);
              return (
                !before ||
                thread.parentThreadId !== before.parentThreadId ||
                thread.pinnedAt !== null ||
                thread.latestAttentionAt > before.latestAttentionAt ||
                !canPark(threadSignals(thread)) ||
                !sameLifecycle(readOne(thread.id), beforeRows.get(thread.id)!)
              );
            })
          )
            throw new Error("Thread tree changed while settling. Try again.");
          // Distinguish actions in the same millisecond when checking stale Undo.
          const now = Math.max(Date.now(), lastManualSettleAt + 1);
          lastManualSettleAt = now;
          const previous = currentTree.map((thread) => ({
            threadId: thread.id,
            parentThreadId: thread.parentThreadId,
            row: readOne(thread.id),
          }));
          writeMany(
            currentTree.map((thread) => ({
              threadId: thread.id,
              settledAt: now,
              settledOverride: "settled" as const,
              snoozedUntil: null,
              snoozedAt: null,
            })),
          );
          publishLifecycleChanges(currentTree.map((thread) => thread.id));
          // Capture ownership before yielding back to another shelf action.
          const cleanupRows = new Map(currentTree.map((thread) => [thread.id, readOne(thread.id)]));
          const cleanupOwner = { threadId, row: readOne(threadId) };
          return { currentTree, now, previous, cleanupRows, cleanupOwner };
        } catch (error) {
          const failed: string[] = [];
          for (const original of unpinned.reverse()) {
            try {
              const current = await ctx.bb.sdk.threads.get({ threadId: original.id });
              // Preserve subsequent native pins, parent changes and shelf choices.
              if (
                current.pinnedAt !== null ||
                current.parentThreadId !== original.parentThreadId ||
                !sameLifecycle(readOne(original.id), beforeRows.get(original.id)!)
              )
                continue;
              await ctx.bb.sdk.threads.pin({ threadId: original.id });
              const index = pins.findIndex((thread) => thread.id === original.id);
              await ctx.bb.sdk.threads.reorderPinned({
                threadId: original.id,
                previousThreadId: pins[index - 1]?.id ?? null,
                nextThreadId: pins[index + 1]?.id ?? null,
              });
            } catch {
              failed.push(threadStoredTitle(original));
            }
          }
          if (failed.length)
            throw new Error(`${cleanupError(error)}. Could not restore pins for: ${failed.join(", ")}`);
          throw error;
        }
      });
      // Undo is ready before anything is released: with `replyWhenSaved` the
      // toast offering it shows while the clean-up is still running.
      const undoToken = randomUUID();
      const markedRead = new Set<string>();
      const restored = new Set<string>();
      for (const [token, undo] of settleUndos) {
        if (undo.expiresAt <= Date.now()) settleUndos.delete(token);
      }
      while (settleUndos.size >= 50) settleUndos.delete(settleUndos.keys().next().value!);
      settleUndos.set(undoToken, {
        threadId,
        settledAt: now,
        expiresAt: Date.now() + 5 * 60_000,
        markedRead,
        restored,
        previous,
      });
      // The shelf move is durable before anything is released, so a slow or
      // unreachable host delays the reminder without holding up the settle.
      const releaseTree = async () => {
        const reclaim = { ...EMPTY_RECLAIM };
        await runThreadTasks(
          currentTree.map((thread) => thread.id),
          async (id) => {
            const snapshot = currentTree.find((thread) => thread.id === id);
            const expectedRow = cleanupRows.get(id) ?? null;
            const released = await reclaimThreadResources(id, snapshot, expectedRow, cleanupOwner, undefined, {
              markRead: true,
              onMarkedRead: () => {
                // An Undo that landed while this was on its way missed it.
                if (restored.has(id)) void markUnread(id);
                else markedRead.add(id);
              },
            });
            reclaim.closedTerminals += released.closedTerminals;
            reclaim.keptTerminals += released.keptTerminals;
            reclaim.stoppedRuntime ||= released.stoppedRuntime;
          },
        );
        return reclaim;
      };
      return { ok: true, undoToken, ...(await reclaimResults.reply(releaseTree(), replyWhenSaved)) };
    },
    async unsettle({ threadId, undoToken }) {
      if (undoToken !== undefined) {
        const undo = settleUndos.get(undoToken);
        if (!undo || undo.threadId !== threadId || undo.expiresAt <= Date.now()) {
          throw new Error("This Settle can no longer be undone. Use Return to Active instead.");
        }
        const readBefore = new Set(undo.markedRead);
        const tree = new Map((await loadSettleTree(threadId)).map((thread) => [thread.id, thread]));
        const restored = ctx.db.transaction(() => {
          const ids: string[] = [];
          for (const previous of undo.previous) {
            const thread = tree.get(previous.threadId);
            // Keep newer shelf choices, activity, pinning, and parent changes.
            if (
              !thread ||
              thread.parentThreadId !== previous.parentThreadId ||
              thread.pinnedAt !== null ||
              !canPark(threadSignals(thread)) ||
              !matchesSettle(readOne(thread.id), undo.settledAt)
            )
              continue;
            // A delayed open from before Settle must not dismiss the restored return.
            if (previous.row) {
              const row = previous.row;
              write(row.returnToken ? { ...row, returnToken: randomUUID() } : row, false);
            } else lifecycle.clear(thread.id, false);
            ids.push(thread.id);
          }
          return ids;
        })();
        settleUndos.delete(undoToken);
        if (restored.length === 0) throw new Error("The thread has changed. Nothing was undone.");
        for (const id of restored) undo.restored.add(id);
        publishLifecycleChanges(restored);
        const unreadIds = restored.filter((id) => {
          if (!undo.markedRead.has(id)) return false;
          // Marked read while the tree loaded, so the loaded copy may predate it.
          if (!readBefore.has(id)) return true;
          const thread = tree.get(id);
          return thread !== undefined && !isThreadUnread(thread);
        });
        await runThreadTasks(unreadIds, markUnread, 4);
        return { ok: true };
      }
      const threads = await loadPolicyThreads(true);
      const tree = settleTree(threads, threadId);
      const restoring = tree.filter((thread) => thread.id === threadId || readOne(thread.id)?.settledAt != null);
      ctx.db.transaction(() => {
        for (const thread of restoring) {
          if (thread.id === threadId) {
            write(
              {
                threadId,
                settledAt: null,
                settledOverride: "active",
                snoozedUntil: null,
                snoozedAt: null,
                returnToken: readOne(threadId)?.settledAt != null ? randomUUID() : undefined,
              },
              false,
            );
          } else {
            // Returning the parent is not an independent permanent Active choice
            // for every descendant. They resume their ordinary automatic rules.
            lifecycle.clear(thread.id, false);
          }
        }
      })();
      publishLifecycleChanges(restoring.map((thread) => thread.id));
      const revision = lifecycle.guards.remember(threadId, { tree: new Set(tree.map((thread) => thread.id)) });
      await wakeAncestors(tree.find((thread) => thread.id === threadId)!, {
        threadsById: new Map(threads.map((thread) => [thread.id, thread])),
      });
      return { ok: true, revision };
    },
  } satisfies Pick<ServerHandlers, "settle" | "unsettle">;

  return { handlers };
}
