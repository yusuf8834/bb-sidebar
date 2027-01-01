import { STORAGE_KEYS } from "./lib/storage-keys";
import type { PluginSidebarThread } from "@get-bb/plugin-sdk/app";
import { isThreadWorking } from "./lifecycle";
import { readStoredValue, threadTimestampsCodec, writeStoredValue } from "./lib/storage-codec";
import { relativeTimeLabel } from "./relative-time";

/**
 * When each live thread started its current stretch of work, by thread id.
 *
 * The host reports THAT a thread is working, not since when, so the sidebar
 * keeps its own clock: the first render that sees a thread working stamps it,
 * and the first render that sees it idle clears it. A thread that stops to
 * ask a question and then resumes starts over, which is the duration the user
 * cares about — how long since they last had to look.
 *
 * Stamps survive a reload through local storage. A thread that was already
 * working when the sidebar mounted and has no stored stamp counts from the
 * mount, so a label can read short but never long.
 */
export type WorkingSince = ReadonlyMap<string, number>;

const WORKING_SINCE_STORAGE_KEY = STORAGE_KEYS.workingSince.key;

export const EMPTY_WORKING_SINCE: WorkingSince = new Map();

/**
 * Stamp threads that started working, clear ones that stopped or left the
 * list. Returns `previous` itself when nothing changed so callers can skip a
 * render.
 */
export function reconcileWorkingSince(
  previous: WorkingSince,
  threads: readonly PluginSidebarThread[],
  now: number,
): WorkingSince {
  const next = new Map<string, number>();
  let changed = false;
  for (const thread of threads) {
    if (!isThreadWorking(thread)) continue;
    const existing = previous.get(thread.id);
    if (existing === undefined) {
      changed = true;
      next.set(thread.id, now);
    } else {
      next.set(thread.id, existing);
    }
  }
  if (next.size !== previous.size) changed = true;
  return changed ? next : previous;
}

/**
 * "Working · 5m" once a minute has passed; bare "Working" before that.
 *
 * Reuses the age buckets so a duration and an age read alike. Under a minute
 * the age label says "now", which is the wrong word after a status, so the
 * duration is left off instead.
 */
export function statusWithDuration(label: string, startedAt: number | undefined, now: number): string {
  if (startedAt === undefined) return label;
  const elapsed = relativeTimeLabel(startedAt, now);
  return elapsed === "now" ? label : `${label} · ${elapsed}`;
}

export function readWorkingSince(): WorkingSince {
  return readStoredValue(WORKING_SINCE_STORAGE_KEY, threadTimestampsCodec) ?? EMPTY_WORKING_SINCE;
}

export function writeWorkingSince(workingSince: WorkingSince): void {
  writeStoredValue(WORKING_SINCE_STORAGE_KEY, threadTimestampsCodec, workingSince);
}
