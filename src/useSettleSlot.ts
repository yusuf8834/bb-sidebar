import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { PluginSidebarThread } from "@get-bb/plugin-sdk/app";

const shelves = ["pinned", "orderedInbox", "working", "inactive", "parked", "snoozed", "settled"] as const;
type Shelf = (typeof shelves)[number];
type Rows = Record<Shelf, PluginSidebarThread[]>;
type Slot = { shelf: Shelf; index: number; thread: PluginSidebarThread };

function locate(rows: Rows, threadId: string): Slot | undefined {
  for (const shelf of shelves) {
    const index = rows[shelf].findIndex((thread) => thread.id === threadId);
    if (index !== -1) return { shelf, index, thread: rows[shelf][index]! };
  }
}

// Only the presentation keeps the departing row. Polls, server actions and
// saved order continue to use the live shelf membership throughout the exit.
export function useSettleSlot(rows: Rows) {
  const latest = useRef(rows);
  useLayoutEffect(() => {
    latest.current = rows;
  });
  const [slot, setSlot] = useState<Slot>();
  const reserveSettleSlot = useCallback((threadId: string, until: AbortSignal) => {
    const source = locate(latest.current, threadId);
    if (!source || until.aborted) return;
    setSlot(source);
    until.addEventListener("abort", () => setSlot((current) => (current === source ? undefined : current)), {
      once: true,
    });
  }, []);

  const display = { ...rows, reserveSettleSlot };
  if (!slot) return display;
  const current = locate(rows, slot.thread.id);
  // Never bring back a deleted, archived or filtered-out thread.
  if (!current || (current.shelf === slot.shelf && current.index === slot.index)) return display;
  display[current.shelf] = rows[current.shelf].slice();
  display[current.shelf].splice(current.index, 1);
  if (current.shelf !== slot.shelf) display[slot.shelf] = rows[slot.shelf].slice();
  display[slot.shelf].splice(slot.index, 0, slot.thread);
  return display;
}
