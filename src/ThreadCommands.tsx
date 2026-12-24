import { useCallback, useEffect, useState } from "react";
import { type PluginSidebarThread, useSidebarThreadRowStatuses } from "@get-bb/plugin-sdk/app";
import { useInboxActions, useInboxEnvironment } from "./InboxContext";
import { shelfRowIds, threadDisplayTitle, visibleInboxThreads } from "./inbox";
import { BROWSER_EVENTS } from "./lib/browser-events";
import type { ThreadCommandRequest } from "./lib/thread-commands";
import { toast } from "./lib/toast";
import type { ParkBlocker, ThreadShelf } from "./lifecycle";
import { SnoozePickerDialog } from "./SnoozePickerDialog";

// The live work that keeps the row menu from filing a thread away, in the
// sidebar's own words for it.
const BLOCKED: Record<ParkBlocker, string> = {
  working: "is still working",
  question: "needs you",
  queued: "has a queued message",
};

const FILE_AWAY = {
  snooze: { shelf: "snoozed", verb: "Snooze" },
  "pick-snooze": { shelf: "snoozed", verb: "Snooze" },
  settle: { shelf: "settled", verb: "Settle" },
  park: { shelf: "parked", verb: "Park" },
} as const;

const BRING_BACK = {
  unsnooze: { shelf: "snoozed", verb: "Wake" },
  unsettle: { shelf: "settled", verb: "Un-settle" },
  resume: { shelf: "parked", verb: "Resume" },
} as const;

/** Run palette thread commands through the same actions as the row menu. */
export function ThreadCommands({ threads }: { threads: readonly PluginSidebarThread[] }) {
  const { lifecycle } = useInboxEnvironment();
  const { parkThread, settleThread, snoozeThread } = useInboxActions();
  const rowStatuses = useSidebarThreadRowStatuses();
  // The thread the date picker will snooze, and its shelf when the picker
  // opened. Navigating elsewhere keeps both.
  const [picking, setPicking] = useState<{ threadId: string; shelf: ThreadShelf } | null>(null);

  const runCommand = useCallback(
    (request: ThreadCommandRequest, pickedOn?: ThreadShelf) => {
      // The palette follows the open thread. A filter must neither hide its
      // target nor turn a nested child into an independent shelf owner.
      const shown = visibleInboxThreads(threads);
      const thread = shown.find((candidate) => candidate.id === request.threadId);
      if (!thread) {
        toast.error("This thread is not in the BB Sidebar");
        return;
      }
      // A child has no shelf of its own while its parent's row carries it, so
      // it goes wherever that row goes and its menu offers no shelf actions.
      // Name the row, as `bb sidebar resume` does.
      const rowId = shelfRowIds(shown).get(thread.id) ?? thread.id;
      const row = shown.find((candidate) => candidate.id === rowId) ?? thread;
      const title = threadDisplayTitle(thread);
      const rowTitle = threadDisplayTitle(row);

      if (request.kind === "unsnooze" || request.kind === "unsettle" || request.kind === "resume") {
        const { shelf, verb } = BRING_BACK[request.kind];
        if (lifecycle.shelfFor(row) !== shelf) toast.message(`This thread is not ${shelf}`);
        else if (row !== thread) {
          toast.error(`Could not ${verb.toLowerCase()} thread`, {
            description: `${title} is ${shelf} with ${rowTitle}, the thread it is nested under. ${verb} ${rowTitle} to ${verb.toLowerCase()} the whole tree.`,
          });
        } else void lifecycle[request.kind](thread.id);
        return;
      }

      const { shelf, verb } = FILE_AWAY[request.kind];
      const failure = `Could not ${verb.toLowerCase()} thread`;
      if (row !== thread) {
        toast.error(failure, {
          description: `${title} is nested under ${rowTitle}. ${verb} ${rowTitle} to ${verb.toLowerCase()} the whole tree.`,
        });
        return;
      }
      // A shelved row's menu does not offer the shelf it is already on.
      const current = lifecycle.shelfFor(thread);
      if (current === shelf) {
        toast.message(`This thread is already ${shelf}`);
        return;
      }
      // A newer choice, perhaps from another client, wins over the open picker.
      if (pickedOn !== undefined && current !== pickedOn) {
        toast.error(failure, { description: `${title} is now ${current}` });
        return;
      }
      const blocker = lifecycle.parkBlocker(thread);
      if (blocker) {
        toast.error(failure, { description: `${title} ${BLOCKED[blocker]}` });
        return;
      }
      switch (request.kind) {
        case "snooze":
          snoozeThread(thread, request.snoozedUntil);
          break;
        case "pick-snooze": {
          // Snoozing refuses this too, but only after a date was picked.
          const status = rowStatuses.get(thread.id);
          if (status?.tone === "running") {
            toast.error(failure, { description: `${title} is still running: ${status.label}` });
          } else setPicking({ threadId: thread.id, shelf: current });
          break;
        }
        case "settle":
          void settleThread(thread);
          break;
        case "park":
          parkThread(thread);
          break;
      }
    },
    [threads, lifecycle, rowStatuses, parkThread, settleThread, snoozeThread],
  );

  useEffect(() => {
    const onRequest = (event: Event) => {
      event.preventDefault();
      runCommand((event as CustomEvent<ThreadCommandRequest>).detail);
    };
    window.addEventListener(BROWSER_EVENTS.threadCommand, onRequest);
    return () => window.removeEventListener(BROWSER_EVENTS.threadCommand, onRequest);
  }, [runCommand]);

  return (
    <SnoozePickerDialog
      open={picking !== null}
      onOpenChange={(open) => {
        if (!open) setPicking(null);
      }}
      // Submitting runs the checks again: the thread may have started working
      // or left the list while the dialog was open.
      onSnooze={(snoozedUntil) => {
        if (picking) runCommand({ kind: "snooze", threadId: picking.threadId, snoozedUntil }, picking.shelf);
      }}
    />
  );
}
