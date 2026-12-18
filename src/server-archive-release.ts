import type { ServerContext, ServerHandlers } from "./server-context";
import { canPark, rowParkSignals } from "./lifecycle";
import { runThreadTasks } from "./thread-tasks";

/** Long enough for bb's archive confirmation, short enough that a cancel is forgotten. */
export const ARCHIVE_RELEASE_WINDOW_MS = 5 * 60_000;
export const MAX_ARMED = 1_000;
/** bb's `threads.list` takes at most 200 `threadIds`; stay well under it. */
const LIST_CHUNK = 100;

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
 * expiry during the read or a queued stop takes it away. The arm is removed before the stop, so a thread is
 * stopped at most once per arm. Threads nobody armed (bb's own menus,
 * auto-archive, other plugins) cost one map lookup.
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
  const armed = new Map<string, Arm>();

  const prune = () => {
    const time = now();
    for (const [threadId, arm] of armed) if (arm.expiresAt <= time) armed.delete(threadId);
  };

  const liveArm = (threadId: string) => {
    const arm = armed.get(threadId);
    if (!arm) return undefined;
    if (arm.expiresAt > now()) return arm;
    armed.delete(threadId);
    return undefined;
  };

  /** bb's current rows for those of `threadIds` that are archived; none for a chunk whose read fails. */
  const readArchived = async (threadIds: readonly string[]) => {
    const requested = new Set(threadIds);
    const chunks: string[][] = [];
    for (let start = 0; start < threadIds.length; start += LIST_CHUNK) {
      chunks.push(threadIds.slice(start, start + LIST_CHUNK));
    }
    const pages = await Promise.all(
      chunks.map(
        (chunk) =>
          ctx.bb.sdk.threads
            .list({ threadIds: chunk, archived: true, includeHidden: true, limit: chunk.length })
            .catch(() => []), // A missed release costs memory, not correctness.
      ),
    );
    return pages
      .flat()
      .filter((thread) => requested.has(thread.id) && thread.archivedAt !== null && thread.deletedAt === null);
  };

  /** Re-reads the armed threads and stops the archived, idle ones whose arm is still in place at their stop. */
  const release = async (arms: ReadonlyMap<string, Arm>) => {
    if (arms.size === 0) return;
    const threads = await readArchived([...arms.keys()]);
    const byId = new Map(threads.map((thread) => [thread.id, thread]));
    // Ownership is checked in the worker, right before its stop: a stop queued
    // behind slower ones must still see an unarchive, delete, newer arm or
    // expiry that happened while it waited.
    await runThreadTasks([...byId.keys()], async (threadId) => {
      const arm = liveArm(threadId);
      if (!arm || arm !== arms.get(threadId)) return;
      armed.delete(threadId);
      // A turn in flight is bb's to stop: its archive already does.
      if (!canPark(rowParkSignals(byId.get(threadId)!))) return;
      await ctx.bb.sdk.threads.stop({ threadId });
    });
  };

  const handlers = {
    async releaseRuntimes({ threadIds }) {
      prune();
      const arms = new Map<string, Arm>();
      for (const threadId of threadIds) {
        if (armed.size >= MAX_ARMED && !armed.has(threadId)) break;
        const arm = { expiresAt: now() + ARCHIVE_RELEASE_WINDOW_MS };
        armed.set(threadId, arm);
        arms.set(threadId, arm);
      }
      // With bb's confirmation off, the archive can land before this arm.
      await release(arms);
      return { ok: true };
    },
  } satisfies Pick<ServerHandlers, "releaseRuntimes">;

  ctx.bb.events.on("thread.archived", async ({ thread }) => {
    const arm = liveArm(thread.id);
    if (!arm) return;
    await release(new Map([[thread.id, arm]]));
  });
  // An archive undone or a thread deleted is no longer the archive that was asked for.
  for (const event of ["thread.unarchived", "thread.deleted"] as const) {
    ctx.bb.events.on(event, ({ thread }) => {
      armed.delete(thread.id);
    });
  }

  return { handlers };
}
