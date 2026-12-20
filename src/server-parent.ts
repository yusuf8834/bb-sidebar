import { randomUUID } from "node:crypto";
import type { ServerContext, ServerHandlers } from "./server-context";
import type { CleanupThread, createServerLifecycle, StoredLifecycleRow } from "./server-lifecycle";
import { pinnedNeighbors, sortPinnedThreads } from "./pinned-order";
import { canPark } from "./lifecycle";
import { threadTreeIds } from "./thread-tree";
import { INBOX_ORDER_TAG } from "./rpc-tags";

interface Move {
  revision: string;
  expires: number;
  from: string | null;
  to: string | null;
  shelf: StoredLifecycleRow | null;
  pins: string[] | null;
  addedPin?: { pinnedAt: number; pinSortKey: string };
  shelfRevision?: string;
  woken: { row: StoredLifecycleRow; revision: string }[];
  tree: string;
  order?: { before: string[]; after: string[] };
}

function pins(threads: CleanupThread[]) {
  return sortPinnedThreads(threads.filter((t) => t.pinnedAt !== null && t.parentThreadId === null)).map((t) => t.id);
}

// A new sibling, new attention, or a newer pin must not be swept back
// onto a shelf by Undo. Ignore only the branch being moved away.
function treeState(threads: CleanupThread[], root: string, moving: string) {
  const ids = new Set(threadTreeIds(threads, root));
  for (const id of threadTreeIds(threads, moving)) ids.delete(id);
  return JSON.stringify(
    threads
      .filter((t) => ids.has(t.id))
      .map((t) => [t.id, t.parentThreadId, t.pinnedAt, t.latestAttentionAt])
      .sort(),
  );
}

export function createParentHandlers(ctx: ServerContext, lifecycle: ReturnType<typeof createServerLifecycle>) {
  const { guards, readOne, loadPolicyThreads, withThreadChanges, wakeAncestors, readInboxOrder, replaceInboxOrder } =
    lifecycle;
  const sdk = ctx.bb.sdk.threads;
  // The host can see archived or hidden descendants missing from a sidebar snapshot.
  async function updateParent(threadId: string, parentThreadId: string | null) {
    try {
      await sdk.update({ threadId, parentThreadId });
    } catch (error) {
      const body = (
        error as { body?: { details?: { reason?: string }; error?: { details?: { reason?: string } } } } | null
      )?.body;
      if ((body?.error ?? body)?.details?.reason === "too_deep") {
        throw new Error("This move would exceed bb’s four-level limit. Choose a parent higher in the tree.", {
          cause: error,
        });
      }
      throw error;
    }
  }
  const moves = new Map<string, Move>();
  ctx.bb.onDispose(() => moves.clear());
  const stale = () => new Error("The thread or its shelf changed. Your newer changes were kept.");

  function saveOrder(ids: string[]) {
    replaceInboxOrder(ids);
    ctx.bb.rpc.experimental_invalidate([INBOX_ORDER_TAG]);
  }

  function markActive(threadId: string, settledOverride: "active" | null, returnToken?: string) {
    lifecycle.write({
      threadId,
      parkedAt: null,
      settledAt: null,
      settledOverride,
      returnToken,
      snoozedUntil: null,
      snoozedAt: null,
    });
  }

  async function pinAt(threadId: string, ids: string[], previousParent: string | null) {
    let pinned = false;
    try {
      const pin = await sdk.pin({ threadId });
      pinned = true;
      const ordered = await sdk.reorderPinned({ threadId, ...pinnedNeighbors(ids, threadId) });
      const key = ordered.find((t) => t.id === threadId)?.pinSortKey;
      if (pin.pinnedAt == null || key == null) throw new Error("Could not confirm the pin position.");
      markActive(threadId, "active");
      return { pinnedAt: pin.pinnedAt, pinSortKey: key };
    } catch (cause) {
      // A stale neighbour or failed pin must not leave a detached child behind.
      try {
        if (pinned) await sdk.unpin({ threadId });
        await updateParent(threadId, previousParent);
      } catch {
        throw new Error("Could not pin this thread or restore its original parent. Check its current position.", {
          cause,
        });
      }
      throw cause;
    }
  }

  return {
    async pin({ threadId }) {
      return lifecycle.withPinParentChange(threadId, async () => {
        const thread = await sdk.get({ threadId });
        if (thread.parentThreadId != null) throw new Error("Child threads cannot be pinned");
        await sdk.pin({ threadId });
        markActive(threadId, "active");
        return { ok: true };
      });
    },
    async setThreadParent({ threadId, parentThreadId, expectedParentId, inboxThreadIds, pinnedThreadIds }) {
      return lifecycle.withPinParentChange(threadId, async () => {
        const thread = await sdk.get({ threadId });
        const drag = expectedParentId !== undefined;
        if (drag && expectedParentId !== thread.parentThreadId) throw stale();
        if (pinnedThreadIds && thread.pinnedAt != null) throw stale();
        if (parentThreadId === thread.parentThreadId) return { ok: true };
        const restorePin = drag && thread.pinnedAt != null && thread.parentThreadId === null;
        const originalPins = restorePin ? pins(await loadPolicyThreads(true)) : null;
        const shelf = readOne(threadId);
        const order = inboxThreadIds && { before: readInboxOrder(), after: inboxThreadIds };
        // Validate before unpinning or saving the child's insertion slot.
        await updateParent(threadId, parentThreadId);
        const addedPin = pinnedThreadIds ? await pinAt(threadId, pinnedThreadIds, thread.parentThreadId) : undefined;
        // A sorted Active header has no order. The Parent menu omits
        // expectedParentId. A newer shelf choice during the update wins.
        const returning =
          drag && parentThreadId === null && !addedPin && lifecycle.sameLifecycle(readOne(threadId), shelf);
        if (returning) {
          // A manual return stays visible until opened. Match Resume and
          // Unsettle without permanently opting ordinary children out of auto-settle.
          const override = shelf?.settledAt != null || shelf?.parkedAt != null || shelf?.settledOverride === "active";
          markActive(threadId, override ? "active" : null, randomUUID());
        }
        const shelfRevision = addedPin || returning ? guards.remember(threadId) : undefined;
        moves.delete(threadId);
        if (order) saveOrder(order.after);
        const woken: Move["woken"] = [];
        const parentRow = parentThreadId == null ? null : readOne(parentThreadId);
        let tree = "";
        if (
          parentThreadId &&
          parentRow &&
          (parentRow.settledAt !== null || parentRow.parkedAt != null || parentRow.snoozedUntil !== null)
        ) {
          await wakeAncestors(
            { id: threadId, parentThreadId },
            {
              onWake: drag ? (row) => woken.push({ row, revision: guards.remember(row.threadId) }) : undefined,
            },
          );
        }
        if (parentThreadId != null && thread.pinnedAt != null) {
          try {
            await sdk.unpin({ threadId });
          } catch (error) {
            ctx.bb.log.error(
              `Parent updated but unpinning failed for thread ${threadId}, parent ${parentThreadId}: ${error instanceof Error ? error.message : String(error)}`,
            );
            return { ok: true, unpinFailed: true as const };
          }
        }
        if (!drag) return { ok: true };
        const root = woken.at(-1)?.row.threadId;
        if (root) {
          try {
            tree = treeState(await loadPolicyThreads(true), root, threadId);
          } catch {
            // Already committed. Do not promise an unsafe Undo.
            return { ok: true, woke: true };
          }
        }
        const revision = randomUUID();
        while (moves.size >= 100) moves.delete(moves.keys().next().value!);
        moves.set(threadId, {
          revision,
          expires: Date.now() + 300_000,
          from: thread.parentThreadId,
          to: parentThreadId,
          shelf,
          pins: originalPins,
          addedPin,
          shelfRevision,
          woken,
          tree,
          order,
        });
        return {
          ok: true,
          undoRevision: revision,
          woke: woken.length > 0,
          ...(addedPin && { pinSortKey: addedPin.pinSortKey }),
        };
      });
    },
    async undoThreadMove({ threadId, revision }) {
      const move = moves.get(threadId);
      if (!move || move.revision !== revision || move.expires < Date.now()) throw stale();
      const wokenIds = move.woken.map(({ row }) => row.threadId);
      return withThreadChanges([threadId, ...wokenIds], async () => {
        const root = wokenIds.at(-1);
        const all = root || move.pins ? await loadPolicyThreads(true) : [];
        if (
          root &&
          (treeState(all, root, threadId) !== move.tree ||
            all.some((t) => wokenIds.includes(t.id) && !canPark(lifecycle.threadSignals(t))))
        )
          throw stale();
        const current = await sdk.get({ threadId });
        if (current.parentThreadId !== move.to) throw stale();
        if (move.addedPin) {
          const pin = await lifecycle.loadPolicyThread(threadId, true);
          if (pin?.pinnedAt !== move.addedPin.pinnedAt || pin.pinSortKey !== move.addedPin.pinSortKey) throw stale();
        } else if (
          current.pinnedAt != null ||
          (!move.shelfRevision && !lifecycle.sameLifecycle(readOne(threadId), move.shelf))
        )
          throw stale();
        const checkShelves = () => {
          guards.check(threadId, move.shelfRevision);
          for (const { row, revision } of move.woken) guards.check(row.threadId, revision);
        };
        checkShelves();
        await updateParent(threadId, move.from);
        moves.delete(threadId);
        if (move.addedPin) await sdk.unpin({ threadId });
        if (move.shelfRevision) {
          guards.check(threadId, move.shelfRevision);
          if (move.shelf)
            lifecycle.write(move.shelf.returnToken ? { ...move.shelf, returnToken: randomUUID() } : move.shelf);
          else lifecycle.clear(threadId);
        }
        if (move.order && JSON.stringify(readInboxOrder()) === JSON.stringify(move.order.after))
          saveOrder(move.order.before);
        if (root) {
          checkShelves();
          lifecycle.writeMany(move.woken.map(({ row }) => row));
          lifecycle.publishLifecycleChanges(wokenIds);
        }
        if (move.pins) {
          // Native pin leaves the original Park or Snooze row intact.
          // Anchor to a surviving neighbour without moving other pins.
          const ids = pins(all).filter((id) => id !== threadId);
          const index = move.pins.indexOf(threadId);
          const next = move.pins.slice(index + 1).find((id) => ids.includes(id));
          ids.splice(next ? ids.indexOf(next) : ids.length, 0, threadId);
          try {
            await sdk.pin({ threadId });
            if (ids.length > 1) await sdk.reorderPinned({ threadId, ...pinnedNeighbors(ids, threadId) });
          } catch (cause) {
            throw new Error("Parent restored, but the original pin position could not be restored.", { cause });
          }
        }
        return { ok: true };
      });
    },
  } satisfies Pick<ServerHandlers, "pin" | "setThreadParent" | "undoThreadMove">;
}
