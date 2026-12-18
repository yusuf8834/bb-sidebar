import type { ServerContext, ServerHandlers } from "./server-context";
import { canPark, rowParkSignals } from "./lifecycle";

/** Long enough for bb's archive confirmation, short enough that a cancel is forgotten. */
export const ARCHIVE_RELEASE_WINDOW_MS = 5 * 60_000;
export const MAX_ARMED = 1_000;
/** bb's `threads.list` takes at most 200 `threadIds`; stay well under it. */
const LIST_CHUNK = 100;
/** Reads and stops in flight at once, shared by every request and event. */
export const CONCURRENCY = 4;

/** One arm. Identity, not the id, says whether a release still owns it. */
type Arm = { expiresAt: number };

/**
 * Releases the agent sessions of threads the sidebar asked to archive, once
 * bb confirms the archive.
 *
 * bb's archive force-closes a thread's terminals but only stops its runtime
 * when a turn is in flight, so an idle thread archived from the sidebar keeps
 * its agent session loaded. Stopping it takes bb's release path instead.
 * bb's Archive action resolves before its confirmation dialog does, so the
 * app only arms the ids it asked to archive. A `thread.archived` event for an
 * armed id, or an arm that arrives after the archive, re-reads the thread and
 * stops it only if it is still archived and idle, and only if that same arm
 * is still in place right before its stop: an unarchive, delete, newer arm or
 * expiry during the read or a queued stop takes it away. The arm is removed
 * before the stop, so a thread is stopped at most once per arm. Threads nobody
 * armed (bb's own menus, auto-archive, other plugins) cost one map lookup.
 *
 * Requests and events only queue work and return. Reads (up to 100 ids each)
 * and stops share `CONCURRENCY` slots, so a burst of archive events cannot
 * fan out into unbounded SDK calls, and an event never waits on other work.
 *
 * Best effort, not a guarantee. A confirmation that takes longer than
 * `ARCHIVE_RELEASE_WINDOW_MS` misses the release, which only costs memory.
 * A cancelled archive fires no event, so its arm lingers until it expires: an
 * archive of the same thread from anywhere else within that window still
 * releases it. Arms live in memory, so a server restart drops them, and the
 * SDK has no atomic "stop only if idle", so work that starts between the read
 * and the stop can still be stopped.
 */
export function createServerArchiveRelease(ctx: ServerContext, now: () => number = Date.now) {
  type ArchivedRow = Awaited<ReturnType<typeof ctx.bb.sdk.threads.list>>[number];
  const armed = new Map<string, Arm>();
  // One queue and one limit for every read and stop, whether a request or an
  // event asked for it. Ids waiting for a read keep the arm they were queued
  // under, so events for many threads share one batched read.
  const due = new Map<string, Arm>();
  const stops: Array<{ thread: ArchivedRow; arm: Arm }> = [];
  let active = 0;
  let disposed = false;

  const disarm = (threadId: string) => {
    armed.delete(threadId);
    due.delete(threadId);
  };

  const prune = () => {
    const time = now();
    for (const [threadId, arm] of armed) if (arm.expiresAt <= time) disarm(threadId);
  };

  const liveArm = (threadId: string) => {
    const arm = armed.get(threadId);
    if (!arm) return undefined;
    if (arm.expiresAt > now()) return arm;
    disarm(threadId);
    return undefined;
  };

  /** Queues a stop for each archived row whose arm is still the one it was read under. */
  const readArchived = async (arms: ReadonlyMap<string, Arm>) => {
    const threadIds = [...arms.keys()];
    const threads = await ctx.bb.sdk.threads.list({
      threadIds,
      archived: true,
      includeHidden: true,
      limit: threadIds.length,
    });
    for (const thread of threads) {
      const arm = arms.get(thread.id);
      if (!arm || thread.archivedAt === null || thread.deletedAt !== null || liveArm(thread.id) !== arm) continue;
      stops.push({ thread, arm });
    }
  };

  /**
   * Ownership is checked right before the stop: a stop queued behind slower
   * work must still see an unarchive, delete, newer arm or expiry that came
   * while it waited. The arm and any duplicate queued read are taken first, so
   * each arm stops at most once.
   */
  const stopIfOwned = async ({ thread, arm }: { thread: ArchivedRow; arm: Arm }) => {
    if (liveArm(thread.id) !== arm) return;
    disarm(thread.id);
    // A turn in flight is bb's to stop: its archive already does.
    if (!canPark(rowParkSignals(thread))) return;
    await ctx.bb.sdk.threads.stop({ threadId: thread.id });
  };

  const nextJob = (): (() => Promise<void>) | null => {
    const stop = stops.shift();
    if (stop) return () => stopIfOwned(stop);
    if (due.size === 0) return null;
    const chunk = new Map<string, Arm>();
    for (const [threadId, arm] of due) {
      if (chunk.size === LIST_CHUNK) break;
      chunk.set(threadId, arm);
      due.delete(threadId);
    }
    return () => readArchived(chunk);
  };

  const pump = () => {
    while (!disposed && active < CONCURRENCY) {
      const job = nextJob();
      if (!job) return;
      active++;
      // A failed read or stop only misses a release, which costs memory. A
      // synchronous throw becomes a rejection here, so a slot is always freed.
      void Promise.resolve()
        .then(job)
        .catch(() => undefined)
        .finally(() => {
          active--;
          pump();
        });
    }
  };

  ctx.bb.onDispose(() => {
    disposed = true;
    armed.clear();
    due.clear();
    stops.length = 0;
  });

  const handlers = {
    async releaseRuntimes({ threadIds }) {
      if (disposed) return { ok: true };
      prune();
      for (const threadId of threadIds) {
        if (armed.size >= MAX_ARMED && !armed.has(threadId)) break;
        const arm = { expiresAt: now() + ARCHIVE_RELEASE_WINDOW_MS };
        armed.set(threadId, arm);
        // With bb's confirmation off, the archive can land before this arm.
        due.set(threadId, arm);
      }
      pump();
      return { ok: true };
    },
  } satisfies Pick<ServerHandlers, "releaseRuntimes">;

  // Returns at once: the read and stop wait for a slot in the shared queue.
  ctx.bb.events.on("thread.archived", ({ thread }) => {
    const arm = liveArm(thread.id);
    if (!arm) return;
    // Queued even if a read of this id is in flight: that read may predate the archive.
    due.set(thread.id, arm);
    pump();
  });
  // An archive undone or a thread deleted is no longer the archive that was asked for.
  for (const event of ["thread.unarchived", "thread.deleted"] as const) {
    ctx.bb.events.on(event, ({ thread }) => disarm(thread.id));
  }

  return { handlers };
}
