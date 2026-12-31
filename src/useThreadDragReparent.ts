import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { useRpc, type PluginSidebarThread } from "@get-bb/plugin-sdk/app";
import type { bbSidebarRpcContract } from "./contract";
import {
  canDragReparentThread,
  createDirectReparentDragHandler,
  type ThreadDragReparentState,
  type UnparentPlacement,
} from "./drag-reparent";
import { threadDisplayTitle } from "./inbox";
import { errorDetail, toast } from "./lib/toast";
import type { createDragPreview } from "./drag-preview";
import type { LifecycleRows } from "./useLifecycleRows";
import type { ListAnimationController } from "./useListMotion";
import { movePinnedId } from "./pinned-order";
import { positionDragCard } from "./DragReparentOverlay";
import type { useInboxReorder } from "./useInboxReorder";
import type { DragReparentContextValue } from "./DragReparentContext";

interface PendingNest {
  id: string;
  from: (string | null)[];
  to: string | null;
  pinnedThreadIds?: string[];
  priorShelf?: string;
  pinSortKey?: string;
  saved?: boolean;
  /** Chosen in the row's menu, which leaves the thread's shelf and pin to bb. */
  fromMenu?: boolean;
  /** bb has shown the pin, so a later unpinned update is a newer choice. */
  pinSeen?: boolean;
  /** Tells this move from a newer one of the same thread. */
  key?: symbol;
}

/** One move's way to settle its own projection, never a newer one's. */
export interface PendingMove {
  /** The server has the move; the row stays put until bb's own update shows it. */
  saved(pinSortKey?: string): void;
  /** The move failed or is over; the row goes where bb has it. */
  cancel(): void;
}

// The host snapshot can arrive before or after the RPC response. Project
// the drop until that snapshot changes, rolling back a rejected move.
export function usePendingNests(threads: readonly PluginSidebarThread[], rows: LifecycleRows["rows"]) {
  const [pending, setPending] = useState<PendingNest[]>([]);
  const clear = useCallback((id: string) => setPending((rows) => rows.filter((row) => row.id !== id)), []);
  const begin = useCallback(
    (move: PendingNest): PendingMove => {
      const key = Symbol(move.id);
      const priorShelf = move.to === null ? JSON.stringify(rows.get(move.id)) : undefined;
      setPending((rows) => {
        const prior = rows.find((row) => row.id === move.id);
        const from = prior ? [...prior.from, ...move.from] : move.from;
        return [...rows.filter((row) => row.id !== move.id), { ...move, from, priorShelf, key }];
      });
      return {
        saved: (pinSortKey) =>
          setPending((rows) => rows.map((row) => (row.key === key ? { ...row, saved: true, pinSortKey } : row))),
        cancel: () => setPending((rows) => rows.filter((row) => row.key !== key)),
      };
    },
    [rows],
  );
  useEffect(() => {
    if (!pending.length) return;
    const live = pending.filter(
      (move) =>
        threads.some((t) => {
          if (t.id !== move.id) return false;
          if (t.parentThreadId !== move.to) return move.from.includes(t.parentThreadId);
          if (move.fromMenu) {
            if (!move.pinnedThreadIds) return false;
            // The pin, its sort key and the cleared shelf each arrive on their own.
            const row = rows.get(t.id);
            const shelved = row && (row.settledAt !== null || row.parkedAt != null || row.snoozedUntil !== null);
            const sameShelf = shelved && JSON.stringify(row) === move.priorShelf;
            // Filed away or unpinned since: the newer choice wins.
            if ((shelved && !sameShelf) || (move.pinSeen && !t.isPinned)) return false;
            return !move.saved || !t.isPinned || t.pinSortKey == null || !!sameShelf;
          }
          // The parent can change before the lifecycle invalidation arrives.
          if (move.to === null && !move.pinnedThreadIds)
            return !move.saved || JSON.stringify(rows.get(t.id)) === move.priorShelf;
          // bb publishes the detach, the default pin and its final position separately.
          return move.pinnedThreadIds && (!move.saved || !t.isPinned || t.pinSortKey !== move.pinSortKey);
        }) &&
        (move.to === null || threads.some((t) => t.id === move.to)),
    );
    const sawPin = (move: PendingNest) =>
      !!move.fromMenu && !move.pinSeen && !!move.pinnedThreadIds && threads.some((t) => t.id === move.id && t.isPinned);
    if (live.length !== pending.length || live.some(sawPin))
      setPending(live.map((move) => (sawPin(move) ? { ...move, pinSeen: true } : move)));
  }, [threads, pending, rows]);
  useEffect(() => {
    // Fall back to host truth if a successful write never gets a live
    // update. A queued or slow write must not expire while still saving.
    if (!pending.some((move) => move.saved)) return;
    const timer = window.setTimeout(() => setPending((rows) => rows.filter((row) => !row.saved)), 10_000);
    return () => window.clearTimeout(timer);
  }, [pending]);
  const projected = useMemo(
    () =>
      pending.length
        ? threads.map((thread) => {
            const move = pending.find(
              (row) =>
                row.id === thread.id &&
                (row.from.includes(thread.parentThreadId) || (row.pinnedThreadIds && thread.parentThreadId === null)),
            );
            // bb's own Pin action reads pinnedAt to tell Unpin from Pin.
            if (move?.pinnedThreadIds)
              return { ...thread, parentThreadId: null, isPinned: true, pinnedAt: thread.pinnedAt ?? Date.now() };
            if (move?.fromMenu && move.to === null) return { ...thread, parentThreadId: null };
            return move
              ? { ...thread, parentThreadId: move.to, isPinned: false, pinnedAt: null, pinSortKey: null }
              : thread;
          })
        : threads,
    [threads, pending],
  );
  return {
    projected,
    returningIds: useMemo(
      () =>
        new Set(
          pending.filter((move) => move.to === null && (!move.fromMenu || move.pinnedThreadIds)).map((move) => move.id),
        ),
      [pending],
    ),
    begin,
    clear,
    pinOrder: pending
      .slice()
      .reverse()
      .find((move) => move.pinnedThreadIds)?.pinnedThreadIds,
  };
}

export interface ReorderReparentBridge {
  getThreads: () => readonly PluginSidebarThread[];
  setReparentState: (state: ThreadDragReparentState | null) => void;
  updateCursor: (clientY: number) => void;
  commitReparent: (threadId: string, parentThreadId: string | null, placement?: UnparentPlacement) => void;
}

export function useThreadDragReparent({
  threads,
  isReordering,
  activeDragCancelRef,
  suppressDragClick,
  expandParent,
  setAnnouncement,
  inboxOrder,
  pinnedIds,
  dragPreviewRef,
  listAnimationController,
  nests: { begin, clear },
}: {
  threads: readonly PluginSidebarThread[];
  isReordering: boolean;
  activeDragCancelRef: RefObject<(() => void) | null>;
  suppressDragClick: (key: string) => void;
  expandParent: (parentThreadId: string) => void;
  setAnnouncement: (message: string) => void;
  dragPreviewRef: RefObject<ReturnType<typeof createDragPreview> | null>;
  listAnimationController: ListAnimationController;
  inboxOrder: ReturnType<typeof useInboxReorder>;
  pinnedIds: string[];
  nests: ReturnType<typeof usePendingNests>;
}) {
  const rpc = useRpc<typeof bbSidebarRpcContract>();
  const threadsRef = useRef(threads);
  threadsRef.current = threads;
  const pinnedIdsRef = useRef(pinnedIds);
  pinnedIdsRef.current = pinnedIds;
  const inboxOrderRef = useRef(inboxOrder);
  inboxOrderRef.current = inboxOrder;
  const [expandedTarget, setExpandedTarget] = useState<{ id: string } | null>(null);
  const [reparentDrag, setReparentDrag] = useState<ThreadDragReparentState | null>(null);
  const dragCardRef = useRef<HTMLDivElement | null>(null);
  const cursorYRef = useRef(0);

  // Cancel if the dragged thread vanishes from the host list mid-gesture.
  useEffect(() => {
    if (!reparentDrag) return;
    if (!threads.some((candidate) => candidate.id === reparentDrag.movingId)) {
      activeDragCancelRef.current?.();
    }
  }, [activeDragCancelRef, reparentDrag, threads]);

  const liftRef = useRef<HTMLDivElement | null>(null);
  // Keep the actual row centered on the pointer as it moves between slots.
  const follow = useCallback((y: number) => {
    const card = liftRef.current;
    if (!card?.parentElement) return;
    const top = card.parentElement.getBoundingClientRect().top;
    card.style.transform = `translate3d(0, ${y - top - card.getBoundingClientRect().height / 2}px, 0)`;
  }, []);
  useLayoutEffect(() => {
    const card = liftRef.current;
    if (!card) return;
    follow(cursorYRef.current);
    return () => {
      card.style.removeProperty("transform");
    };
  });
  const updateCursor = useCallback(
    (clientY: number) => {
      cursorYRef.current = clientY;
      follow(clientY);
      if (dragCardRef.current) {
        positionDragCard(dragCardRef.current, cursorYRef.current);
      }
    },
    [follow],
  );

  const commitReparent = useCallback(
    async (threadId: string, parentThreadId: string | null, placement?: UnparentPlacement) => {
      const liveThreads = threadsRef.current;
      const moving = liveThreads.find((candidate) => candidate.id === threadId);
      if (!moving || moving.parentThreadId === parentThreadId) return;

      const previousParentId = moving.parentThreadId;
      const wasPinned = moving.isPinned;
      const movingTitle = threadDisplayTitle(moving);
      const target = parentThreadId ? liveThreads.find((candidate) => candidate.id === parentThreadId) : null;
      const targetTitle = target ? threadDisplayTitle(target) : null;
      let pending: PendingMove | undefined;

      try {
        const { ids, saveOrder, enqueue } = inboxOrderRef.current;
        const pinning = placement?.shelf === "pinned";
        const base = pinning ? pinnedIdsRef.current : ids;
        if (placement && !base.includes(placement.targetThreadId))
          throw new Error("The drop target is no longer available.");
        const order =
          placement &&
          movePinnedId(
            base.includes(threadId) ? base : [...base, threadId],
            threadId,
            placement.targetThreadId,
            placement.position,
          );
        const pinnedThreadIds = pinning ? order : undefined;
        const change = { threadId, parentThreadId, expectedParentId: previousParentId };
        pending = begin({ id: threadId, from: [previousParentId], to: parentThreadId, pinnedThreadIds });
        if (parentThreadId) {
          expandParent(parentThreadId);
          setExpandedTarget({ id: parentThreadId });
        }
        const result =
          order && !pinning
            ? await saveOrder(order, async () => ({
                ...(await rpc.call("setThreadParent", { ...change, inboxThreadIds: order })),
                inboxThreadIds: order,
              }))
            : await enqueue(async () =>
                rpc.call("setThreadParent", pinnedThreadIds ? { ...change, pinnedThreadIds } : change),
              );
        pending.saved(result.pinSortKey);
        setAnnouncement(
          parentThreadId === null
            ? `${movingTitle} moved to ${pinning ? "Pinned" : "top level"}`
            : `${movingTitle} nested under ${targetTitle ?? "thread"}`,
        );

        if (result.unpinFailed) {
          toast.error("Parent updated, but unpinning could not be confirmed", {
            description: "If the thread is still pinned, choose Unpin manually.",
          });
          return;
        }

        let undone = false;
        const undo = async () => {
          if (undone || !result.undoRevision) return;
          undone = true;
          try {
            const revision = result.undoRevision;
            await inboxOrderRef.current.enqueue(async () => rpc.call("undoThreadMove", { threadId, revision }));
            clear(threadId);
            if (previousParentId) expandParent(previousParentId);
            toast.success("Parent restored");
          } catch (error) {
            toast.error("Could not undo parent change", { description: errorDetail(error) });
          }
        };

        const title = pinning
          ? "Moved to Pinned"
          : parentThreadId === null
            ? "Moved to top level"
            : `Nested under ${targetTitle ?? "thread"}`;
        const description = [
          parentThreadId && wasPinned && "Unpinned because child threads cannot be pinned.",
          result.woke && "Moved the parent and any shelved ancestors to Active.",
        ]
          .filter(Boolean)
          .join(" ");
        toast.success(title, {
          description: description || undefined,
          action: result.undoRevision ? { label: "Undo", onClick: () => void undo() } : undefined,
        });
      } catch (error) {
        pending?.cancel();
        if (previousParentId) expandParent(previousParentId);
        toast.error("Could not update parent", { description: errorDetail(error) });
      }
    },
    [begin, clear, expandParent, rpc, setAnnouncement],
  );

  const directPointerDown = useCallback(
    (thread: PluginSidebarThread) => {
      if (!canDragReparentThread(thread)) return undefined;
      return createDirectReparentDragHandler({
        thread,
        dragPreviewRef,
        listAnimationController,
        getThreads: () => threadsRef.current,
        activeDragCancelRef,
        suppressDragClick,
        setReparentState: setReparentDrag,
        updateCursor,
        commitReparent: (threadId, parentThreadId, placement) =>
          void commitReparent(threadId, parentThreadId, placement),
      });
    },
    [activeDragCancelRef, commitReparent, suppressDragClick, updateCursor, dragPreviewRef, listAnimationController],
  );

  const reorderBridge = useMemo<ReorderReparentBridge>(
    () => ({
      getThreads: () => threadsRef.current,
      setReparentState: setReparentDrag,
      updateCursor,
      commitReparent: (threadId, parentThreadId, placement) => void commitReparent(threadId, parentThreadId, placement),
    }),
    [commitReparent, updateCursor],
  );

  const contextValue = useMemo<DragReparentContextValue>(
    () => ({
      reparentDrag,
      liftRef,
      expandedTarget,
      isReordering,
      isAnyDragActive: reparentDrag !== null || isReordering,
      directPointerDown,
    }),
    [directPointerDown, expandedTarget, isReordering, reparentDrag],
  );

  return {
    reparentDrag,
    dragCardRef,
    cursorYRef,
    reorderBridge,
    contextValue,
  };
}
