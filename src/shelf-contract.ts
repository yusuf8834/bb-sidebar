import { z } from "zod";

export const threadIdSchema = z.object({ threadId: z.string().trim().min(1) });
export const revisionSchema = z.string().uuid();
const shelfInput = threadIdSchema.extend({ expectedRevision: revisionSchema.optional() }).strict();
const returnInput = shelfInput
  .extend({ undo: z.literal(true).optional() })
  .refine(({ undo, expectedRevision }) => !undo || expectedRevision !== undefined, "Undo requires a shelf revision");
const shelfResult = z.object({ ok: z.boolean(), revision: revisionSchema });

/** Counts for the parking toast, returned only to the caller. */
const reclaimSchema = z.object({
  closedTerminals: z.number().int().nonnegative(),
  keptTerminals: z.number().int().nonnegative(),
  stoppedRuntime: z.boolean(),
});
// Filing a thread away also stops its agent and closes unused terminals. By
// default the reply waits for that. With `replyWhenSaved` it comes as soon as
// the move is saved, and `getReclaimResult` waits for the rest.
const fileAwayInput = shelfInput.extend({ replyWhenSaved: z.literal(true).optional() });
const released = { reclaim: reclaimSchema.optional(), reclaimToken: z.string().uuid().optional() };

/** Moving threads between shelves; part of `bbSidebarRpcContract`. */
export const shelfContract = {
  settle: {
    input: fileAwayInput,
    output: z.object({ ok: z.boolean(), undoToken: z.string().uuid(), ...released }),
  },
  park: { input: fileAwayInput, output: shelfResult.extend(released) },
  snooze: {
    input: fileAwayInput.extend({
      // Absolute wake time, so a snooze means the same thing on every device.
      snoozedUntil: z.number().int().positive(),
    }),
    output: shelfResult.extend(released),
  },
  getReclaimResult: {
    input: z.object({ reclaimToken: z.string().uuid() }).strict(),
    output: z.object({ reclaim: reclaimSchema }),
  },
  resume: { input: returnInput, output: shelfResult },
  unsettle: {
    input: threadIdSchema.extend({ undoToken: z.string().uuid().optional() }).strict(),
    output: shelfResult.partial({ revision: true }),
  },
  unsnooze: { input: returnInput, output: shelfResult },
  acknowledgeWake: { input: shelfInput.required(), output: z.object({ ok: z.boolean() }) },
};
