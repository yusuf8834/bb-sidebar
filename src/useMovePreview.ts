import { useCallback, useRef } from "react";
import type { PluginSidebarThread } from "@get-bb/plugin-sdk/app";
import type { usePendingNests } from "./useThreadDragReparent";

export interface MovePreview {
  /** The server has the move; the row stays put until bb's own update shows it. */
  saved(): void;
  /** The move failed; the row returns to where it was. */
  cancel(): void;
}

export type PreviewMove = (
  thread: PluginSidebarThread,
  move: { pin: true } | { parentThreadId: string | null },
) => MovePreview;

/** Shows a move chosen in a row's menu at once, the way a drop does. */
export function useMovePreview(
  { begin, clear, saved }: ReturnType<typeof usePendingNests>,
  pinnedIds: readonly string[],
): PreviewMove {
  const latestPinnedIds = useRef(pinnedIds);
  latestPinnedIds.current = pinnedIds;
  return useCallback(
    (thread, move) => {
      const { id } = thread;
      const to = "pin" in move ? null : move.parentThreadId;
      // bb puts a new pin above the others.
      const pinnedThreadIds =
        "pin" in move ? [id, ...latestPinnedIds.current.filter((pinnedId) => pinnedId !== id)] : undefined;
      begin({ id, from: [thread.parentThreadId], to, pinnedThreadIds, fromMenu: true });
      return { saved: () => saved(id, to), cancel: () => clear(id) };
    },
    [begin, clear, saved],
  );
}
