import type { ServerContext } from "./server-context";
import { RATE_LIMITS_CHANNEL, type ThreadLimitState, type ThreadRecoveryState } from "./contract";
import { latestFailure, rateLimitDetails } from "./server-rate-limit-details";
import { limitOf } from "./rate-limit-labels";
import { runThreadTasks } from "./thread-tasks";
import { portScanContract } from "./port-scan-contract";
import type { createServerLifecycle } from "./server-lifecycle";

type QueueEntry = Awaited<ReturnType<ServerContext["bb"]["sdk"]["threads"]["queuedMessages"]["list"]>>[number];

/** Per thread, the failed turn whose queued retry or Continue the user cancelled, by its error's event number. */
export const DISMISSED_LIMITS_MIGRATION = `CREATE TABLE IF NOT EXISTS dismissed_limits (
     thread_id   TEXT PRIMARY KEY,
     failed_seq  INTEGER NOT NULL
   )`;

const failedState = (state: QueueEntry["state"]) => state === "failed_exhausted" || state === "failed_retrying";

export function createServerRateLimits({ bb, db }: ServerContext, lifecycle: ReturnType<typeof createServerLifecycle>) {
  const host = bb.hosts.experimental_client({ contract: portScanContract });
  const controller = new AbortController();
  bb.onDispose(() => controller.abort());
  const locks = new Map<string, Promise<unknown>>();
  const changed = () => bb.realtime.publish(RATE_LIMITS_CHANNEL, {});
  // Thread events arrive in bursts and every open sidebar refetches on each ping, so publish the first event at
  // once and fold the rest of each one-second window into a single trailing ping.
  let burst: ReturnType<typeof setTimeout> | undefined;
  let trailing = false;
  const closeBurst = () => {
    burst = undefined;
    if (!trailing || controller.signal.aborted) return;
    trailing = false;
    changed();
    openBurst();
  };
  const openBurst = () => {
    burst = setTimeout(closeBurst, 1000);
    burst.unref();
  };
  const threadChanged = () => {
    if (controller.signal.aborted) return;
    if (burst) {
      trailing = true;
      return;
    }
    changed();
    openBurst();
  };
  bb.onDispose(() => clearTimeout(burst));
  for (const event of ["thread.failed", "thread.active", "thread.idle", "thread.deleted"] as const) {
    bb.events.on(event, threadChanged);
  }
  // bb queues its retry of a failed turn (provider-retry does it for a provider limit) a moment after
  // `thread.failed`, so its own queue events refresh the warning.
  // Adding another message can leave queuedWork at "waiting" throughout.
  const changesWarning = (entry: QueueEntry) =>
    entry.payload.kind === "retry" || lifecycle.readOne(entry.threadId)?.snoozedUntil != null;
  for (const event of ["message.queued", "message.dispatched"] as const) {
    bb.events.on(event, ({ entry }) => {
      if (changesWarning(entry)) threadChanged();
    });
  }
  bb.events.on("thread.failed", ({ thread }) => keepWaitingOnContinue(thread.id));

  function isScheduledContinue(entry: QueueEntry) {
    return (
      entry.originPluginId === bb.pluginId &&
      entry.sendAt !== null &&
      entry.content.length === 1 &&
      entry.content[0]?.type === "text" &&
      entry.content[0].text === "Continue"
    );
  }

  // bb's queue card and CLI can edit the text and send time in place.
  // The original message ID still owns the wait when they cancel it.
  bb.events.on("message.cancelled", async ({ entry }) => {
    const isContinue = isScheduledContinue(entry) || lifecycle.readOne(entry.threadId)?.continueMessageId === entry.id;
    const affectsWarning = isContinue || changesWarning(entry);
    // Before the ping, so no sidebar shows the warning once more in between.
    if (isContinue || entry.payload.kind === "retry") await dismissLimit(entry.threadId);
    await clearScheduledSnooze(entry);
    if (affectsWarning) threadChanged();
  });
  bb.events.on("thread.deleted", ({ thread }) => {
    db.prepare(`DELETE FROM dismissed_limits WHERE thread_id = ?`).run(thread.id);
  });

  const turnEvents = (threadId: string) =>
    bb.sdk.threads.events.list({
      threadId,
      order: "desc",
      limit: "100",
      types: ["provider/error", "system/error", "provider/rateLimits/updated", "turn/started", "turn/completed"],
    });

  /** Cancelling a retry or Continue means the user is done with this failed turn. The next failure is news again. */
  async function dismissLimit(threadId: string) {
    try {
      const events = await turnEvents(threadId);
      if (!rateLimitDetails(events)) return;
      db.prepare(`INSERT OR REPLACE INTO dismissed_limits (thread_id, failed_seq) VALUES (?, ?)`).run(
        threadId,
        latestFailure(events)!.failure.seq,
      );
    } catch {
      // The message is cancelled either way. Only the warning stays.
    }
  }

  function isDismissed(threadId: string, events: Awaited<ReturnType<typeof turnEvents>>) {
    const row = db.prepare(`SELECT failed_seq FROM dismissed_limits WHERE thread_id = ?`).get(threadId) as
      | { failed_seq: number }
      | undefined;
    return row !== undefined && row.failed_seq === latestFailure(events)?.failure.seq;
  }

  async function clearScheduledSnooze({ threadId, id }: QueueEntry) {
    if (lifecycle.readOne(threadId)?.continueMessageId !== id) return false;
    await lifecycle.withPinParentChange(threadId, async () => lifecycle.clear(threadId));
    return true;
  }

  async function queued(threadId: string) {
    const queue = await bb.sdk.threads.queuedMessages.list({ threadId });
    return {
      count: queue.length,
      scheduled: queue.find(isScheduledContinue),
      retry: queue.find((entry) => entry.payload.kind === "retry"),
    };
  }

  function scheduleState(entry: QueueEntry, count: number) {
    return {
      id: entry.id,
      sendAt: entry.sendAt!,
      failed: failedState(entry.state),
      ...(count > 1 && { hasOtherMessages: true }),
    };
  }

  async function read(threadId: string): Promise<ThreadRecoveryState | null> {
    const thread = await bb.sdk.threads.get({ threadId });
    if (thread.archivedAt !== null || thread.deletedAt !== null) return null;
    const { scheduled, retry, count } = await queued(threadId);
    let limit: ThreadLimitState | null = null;
    if (thread.status === "error" || scheduled || retry) {
      const events = await turnEvents(threadId);
      limit = rateLimitDetails(events);
      if (limit?.resetsAt === null && /try again at/i.test(limit.message) && thread.environmentId) {
        try {
          const environment = await bb.sdk.environments.get({ environmentId: thread.environmentId });
          const { timeZone } = await host.call(
            "timeZone",
            {},
            {
              hostId: environment.hostId,
              signal: AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]),
            },
          );
          limit = rateLimitDetails(events, timeZone);
        } catch {
          // Without the provider machine's timezone, keep the manual time picker.
        }
      }
      if (limit && isDismissed(threadId, events)) limit.dismissed = true;
    }
    const retryState = retry ? { id: retry.id, sendAt: retry.sendAt, failed: failedState(retry.state) } : null;
    // A retry of any other failure is reported on its own, for the row's wording; it is not a limit.
    if (!scheduled) return limit ? { ...limit, retry: retryState } : retryState && { retry: retryState };
    return {
      message: limit?.message ?? "Continue scheduled after the provider limit resets",
      resetsAt: limit?.resetsAt ?? null,
      timeZone: limit?.timeZone ?? null,
      scheduled: scheduleState(scheduled, count),
      retry: retryState,
      ...(limit?.dismissed && { dismissed: true }),
    };
  }

  /**
   * A turn that hits the same provider limit while the thread waits on its
   * scheduled Continue, such as a child-completed message bb delivers to a
   * limited parent, says nothing new. Its attention would wake the snooze, so
   * restart the snooze's wake history instead. Only a snooze still matching
   * a pending Continue is kept: a cleared, changed, or failed one is left alone.
   */
  async function keepWaitingOnContinue(threadId: string) {
    if (controller.signal.aborted || !lifecycle.readOne(threadId)?.continueMessageId) return;
    try {
      await withLock(threadId, async () => {
        const { scheduled: entry, count } = await queued(threadId);
        if (count !== 1) return;
        if (!entry?.sendAt || entry.sendAt <= Date.now() || entry.state !== "scheduled") return;
        const events = await turnEvents(threadId);
        if (!rateLimitDetails(events)) return;
        await lifecycle.withPinParentChange(threadId, async () => {
          const row = lifecycle.readOne(threadId);
          if (row?.continueMessageId !== entry.id || row.snoozedUntil !== entry.sendAt) return;
          lifecycle.write({ ...row, snoozedAt: Date.now() });
        });
      });
    } catch {
      // The thread shows as woken, as it would without this; nothing to undo.
    }
  }

  async function withLock<T>(threadId: string, action: () => Promise<T>): Promise<T> {
    const previous = locks.get(threadId);
    const pending = (async () => {
      await previous?.catch(() => {});
      return action();
    })();
    locks.set(threadId, pending);
    try {
      return await pending;
    } finally {
      if (locks.get(threadId) === pending) locks.delete(threadId);
    }
  }

  async function snoozeScheduled(threadId: string, sendAt: number, continueMessageId: string) {
    if (sendAt <= Date.now() + 1000) return;
    await lifecycle.withPinParentChange(threadId, async () => {
      const row = lifecycle.readOne(threadId);
      if (row?.snoozedUntil === sendAt) {
        // Keep manual snoozes independent. If bb replaced a Continue at
        // the same time, transfer its wait without resetting wake history.
        if (row.continueMessageId && row.continueMessageId !== continueMessageId) {
          lifecycle.write({ ...row, continueMessageId });
        }
        return;
      }
      // Snoozed takes precedence over Pinned. Keep bb's pin and sort key so
      // waking or cancelling reveals the thread in its original position.
      lifecycle.write({
        threadId,
        settledAt: null,
        settledOverride: null,
        snoozedUntil: sendAt,
        continueMessageId,
        snoozedAt: Date.now(),
      });
    });
  }

  return {
    async getThreadLimits({ keys }: { keys: string[] }) {
      const result: Record<string, ThreadRecoveryState | null> = {};
      await runThreadTasks([...new Set(keys)], async (threadId) => {
        result[threadId] = await read(threadId);
      });
      return result;
    },
    scheduleLimitContinue({ threadId, sendAt }: { threadId: string; sendAt?: number }) {
      return withLock(threadId, async () => {
        const limit = limitOf(await read(threadId));
        if (!limit) throw new Error("This thread is no longer stopped by a provider limit");
        const { scheduled: existing, count } = await queued(threadId);
        if (existing) {
          if (!failedState(existing.state)) await snoozeScheduled(threadId, existing.sendAt!, existing.id);
          return {
            ...limit,
            scheduled: scheduleState(existing, count),
          };
        }
        // bb already resends the failed turn; a Continue on top of it would start a second turn.
        if (limit.retry) return limit;
        const now = Date.now();
        const at = sendAt ?? (limit.resetsAt === null ? null : Math.max(now + 1000, limit.resetsAt + 30_000));
        if (at === null) throw new Error("Choose a time because the provider did not report its reset time");
        if (at <= now) throw new Error("Choose a future time");
        if (limit.resetsAt !== null && at < limit.resetsAt) throw new Error("Choose a time after the limit resets");
        const result = await bb.sdk.threads.send({
          threadId,
          input: [{ type: "text", text: "Continue", mentions: [] }],
          mode: "queue-if-active",
          sendAt: at,
          originPluginId: bb.pluginId,
        });
        if (result.delivery !== "queued") throw new Error("BB did not queue the scheduled message");
        try {
          await snoozeScheduled(threadId, at, result.queuedMessage.id);
        } finally {
          changed();
        }
        return { ...limit, scheduled: scheduleState(result.queuedMessage, count + 1) };
      });
    },
    /** Cancels the sidebar's own scheduled Continue, or bb's queued retry of the limited turn. */
    cancelLimitContinue({ threadId, queuedMessageId }: { threadId: string; queuedMessageId: string }) {
      return withLock(threadId, async () => {
        const { scheduled: entry, retry } = await queued(threadId);
        if (retry?.id === queuedMessageId) {
          if (retry.state === "claimed") throw new Error("bb's retry is already being sent");
          await bb.sdk.threads.queuedMessages.delete({ threadId, queuedMessageId });
          await dismissLimit(threadId);
          changed();
          return { ok: true as const };
        }
        if (!entry || entry.id !== queuedMessageId) throw new Error("This scheduled Continue is no longer queued");
        if (entry.state === "claimed") throw new Error("The scheduled Continue is already being sent");
        await bb.sdk.threads.queuedMessages.delete({ threadId, queuedMessageId });
        await dismissLimit(threadId);
        await clearScheduledSnooze(entry);
        changed();
        return { ok: true as const };
      });
    },
  };
}
