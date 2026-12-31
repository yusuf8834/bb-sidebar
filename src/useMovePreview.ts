import { useCallback, useRef } from "react";
import type { PluginSidebarThread } from "@get-bb/plugin-sdk/app";
import type { PendingMove, usePendingNests } from "./useThreadDragReparent";

export type PreviewMove = (
  thread: PluginSidebarThread,
  move: { pin: true } | { parentThreadId: string | null },
) => PendingMove;

export type UnpinThread = (threadId: string, unpin: () => unknown) => Promise<void>;

/** Shows a move chosen in a row's menu at once, the way a drop does. */
export function useMovePreview(
  { begin }: ReturnType<typeof usePendingNests>,
  pinnedIds: readonly string[],
): { previewMove: PreviewMove; unpinThread: UnpinThread } {
  const latestPinnedIds = useRef(pinnedIds);
  latestPinnedIds.current = pinnedIds;
  const pins = useRef(new Map<string, { answered: Promise<void>; cancel: () => void }>());

  const previewMove = useCallback<PreviewMove>(
    (thread, move) => {
      const { id } = thread;
      const from = [thread.parentThreadId];
      if (!("pin" in move)) return begin({ id, from, to: move.parentThreadId, fromMenu: true });
      // bb puts a new pin above the others.
      const pinnedThreadIds = [id, ...latestPinnedIds.current.filter((pinnedId) => pinnedId !== id)];
      const pending = begin({ id, from, to: null, pinnedThreadIds, fromMenu: true });
      let answer!: () => void;
      const answered = new Promise<void>((resolve) => {
        answer = resolve;
      });
      pins.current.set(id, { answered, cancel: pending.cancel });
      return {
        saved: () => {
          pending.saved();
          answer();
        },
        cancel: () => {
          pending.cancel();
          answer();
        },
      };
    },
    [begin],
  );

  // The row offers Unpin while its pin is still being saved. Sent right away,
  // the unpin could reach bb first and leave the thread pinned.
  const unpinThread = useCallback<UnpinThread>(async (threadId, unpin) => {
    const pin = pins.current.get(threadId);
    if (!pin) return void (await unpin());
    await pin.answered;
    await unpin();
    pin.cancel();
    if (pins.current.get(threadId) === pin) pins.current.delete(threadId);
  }, []);

  return { previewMove, unpinThread };
}
