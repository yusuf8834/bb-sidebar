import { randomUUID } from "node:crypto";
import { EMPTY_RECLAIM, type ReclaimSummary } from "./reclaim";

const MAX_RESULTS = 100;

/**
 * Clean-ups that outlive the reply of the shelf move that started them.
 *
 * Stopping an agent and closing its terminals takes as long as the thread's
 * machine needs. The app only has to know the move is saved, so it asks for
 * the reply then and collects what was released with the token afterwards.
 */
export function createReclaimResults() {
  const results = new Map<string, Promise<ReclaimSummary>>();
  return {
    /** The part of a shelf move's reply that says what was released, now or later. */
    async reply(reclaim: Promise<ReclaimSummary>, replyWhenSaved: true | undefined) {
      if (!replyWhenSaved) return { reclaim: await reclaim };
      const reclaimToken = randomUUID();
      while (results.size >= MAX_RESULTS) results.delete(results.keys().next().value!);
      // Nobody may ever ask, so a failure must not go unhandled.
      results.set(
        reclaimToken,
        reclaim.catch(() => ({ ...EMPTY_RECLAIM })),
      );
      return { reclaimToken };
    },
    /** Waits for the clean-up. A token lost to a plugin reload has nothing to report. */
    async take(reclaimToken: string): Promise<ReclaimSummary> {
      const result = await results.get(reclaimToken);
      results.delete(reclaimToken);
      return result ?? { ...EMPTY_RECLAIM };
    },
  };
}
