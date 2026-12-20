import { useCallback, useRef, type Dispatch, type RefObject, type SetStateAction } from "react";
import type { PluginSidebarThread } from "@get-bb/plugin-sdk/app";
import type { ThreadReorderControls } from "./ThreadCard";
import type { createDragPreview } from "./drag-preview";
import { createDragReorderHandler } from "./drag-reorder";
import type { InboxDragOrder } from "./drag-reorder-geometry";
import { sameOrder, type ActiveSortMode, type ReorderMode, type ReorderScope } from "./inbox-layout";
import { threadDisplayTitle } from "./inbox";
import { movePinnedIdByOffset, rebaseMovedId, type OrderUnit } from "./pinned-order";
import type { ListAnimationController } from "./useListMotion";
import type { ReorderReparentBridge } from "./useThreadDragReparent";

type ActiveShelfKind = "pinned" | "inbox";

interface ReorderTarget {
  ids: readonly string[];
  isReordering: boolean;
  reorder: (...args: never[]) => Promise<boolean>;
}

export function useInboxReorderControls({
  pinnedReorder,
  inboxReorder,
  projectGroups,
  activeSortMode,
  visiblePinned,
  visibleInbox,
  dragOrder,
  dragOrderRef,
  dragPreviewRef,
  activeReorderCancelRef,
  listAnimationController,
  suppressDragClick,
  setDragOrder,
  setReorderAnnouncement,
  reparentBridge,
}: {
  pinnedReorder: {
    ids: readonly string[];
    isReordering: boolean;
    reorder: (nextIds: readonly string[], movingId: string) => Promise<boolean>;
  };
  inboxReorder: {
    ids: readonly string[];
    isReordering: boolean;
    reorder: (nextIds: readonly string[]) => Promise<boolean>;
  };
  projectGroups: {
    orderUnits: OrderUnit[];
    reorderScope: (key: string) => ReorderScope;
    rebaseOrder: (
      liveIds: readonly string[],
      previewIds: readonly string[],
      movingId: string,
      parentKey: string | null,
    ) => string[] | null;
  };
  activeSortMode: ActiveSortMode;
  visiblePinned: readonly PluginSidebarThread[];
  visibleInbox: readonly PluginSidebarThread[];
  dragOrder: InboxDragOrder | null;
  dragOrderRef: RefObject<InboxDragOrder | null>;
  dragPreviewRef: RefObject<ReturnType<typeof createDragPreview> | null>;
  activeReorderCancelRef: RefObject<(() => void) | null>;
  listAnimationController: ListAnimationController;
  suppressDragClick: (key: string) => void;
  setDragOrder: Dispatch<SetStateAction<InboxDragOrder | null>>;
  setReorderAnnouncement: Dispatch<SetStateAction<string>>;
  reparentBridge: ReorderReparentBridge;
}) {
  const reorderTargetsRef = useRef({ pinned: pinnedReorder, inbox: inboxReorder });
  reorderTargetsRef.current = { pinned: pinnedReorder, inbox: inboxReorder };
  const projectGroupsRef = useRef(projectGroups);
  projectGroupsRef.current = projectGroups;
  const storedOrderUnitsRef = useRef(projectGroups.orderUnits);
  storedOrderUnitsRef.current = projectGroups.orderUnits;
  const activeSortModeRef = useRef(activeSortMode);
  activeSortModeRef.current = activeSortMode;

  const reorderScope = useCallback(
    (key: string, shelf: ActiveShelfKind): ReorderScope => {
      if (shelf === "inbox" && activeSortMode === "project") {
        return projectGroups.reorderScope(key);
      }
      return {
        mode: "thread",
        ids: (shelf === "pinned" ? visiblePinned : visibleInbox).map((candidate) => candidate.id),
      };
    },
    [activeSortMode, projectGroups, visibleInbox, visiblePinned],
  );
  const reorderScopeRef = useRef(reorderScope);
  reorderScopeRef.current = reorderScope;

  const commitReorder = useCallback(
    (
      shelf: ActiveShelfKind,
      mode: ReorderMode,
      previewIds: readonly string[],
      movingId: string,
      parentKey: string | null = null,
    ) => {
      if (shelf === "pinned") {
        const live = reorderTargetsRef.current.pinned;
        void live.reorder(rebaseMovedId(live.ids, previewIds, movingId), movingId);
        return;
      }
      const live = reorderTargetsRef.current.inbox;
      const ids =
        activeSortModeRef.current === "project" || mode === "unit"
          ? projectGroupsRef.current.rebaseOrder(live.ids, previewIds, movingId, parentKey)
          : rebaseMovedId(live.ids, previewIds, movingId);
      if (ids) void live.reorder(ids);
    },
    [],
  );

  const reorderControls = useCallback(
    (key: string, shelf: ActiveShelfKind, title: string): ThreadReorderControls => {
      const target: Pick<ReorderTarget, "isReordering"> = reorderTargetsRef.current[shelf];
      return {
        disabled: target.isReordering,
        isDragging: dragOrder?.shelf === shelf && dragOrder.movingId === key,
        onPointerDown: createDragReorderHandler({
          key,
          shelf,
          target,
          activeReorderCancelRef,
          dragOrderRef,
          dragPreviewRef,
          listAnimationController,
          suppressDragClick,
          reorderScopeRef,
          storedOrderUnitsRef,
          setDragOrder,
          reparentBridge,
          commitReorder,
        }),
        onKeyDown: (event) => {
          if (!event.altKey || target.isReordering || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) {
            return;
          }
          event.preventDefault();
          event.stopPropagation();
          const { mode, ids: currentIds, parentKey } = reorderScopeRef.current(key, shelf);
          const ids = movePinnedIdByOffset(currentIds, key, event.key === "ArrowUp" ? -1 : 1);
          const shelfName = shelf === "pinned" ? "Pinned" : "Active";
          setReorderAnnouncement(
            sameOrder(ids, currentIds)
              ? `${title} is already ${event.key === "ArrowUp" ? "first" : "last"} in ${shelfName}`
              : `${title} moved to ${ids.indexOf(key) + 1} of ${ids.length} in ${shelfName}`,
          );
          commitReorder(shelf, mode, ids, key, parentKey);
        },
      };
    },
    [
      pinnedReorder.isReordering,
      inboxReorder.isReordering,
      dragOrder,
      activeReorderCancelRef,
      dragOrderRef,
      dragPreviewRef,
      listAnimationController,
      suppressDragClick,
      setDragOrder,
      reparentBridge,
      setReorderAnnouncement,
      commitReorder,
    ],
  );

  const threadReorderControls = useCallback(
    (thread: PluginSidebarThread, shelf: ActiveShelfKind) =>
      reorderControls(thread.id, shelf, threadDisplayTitle(thread)),
    [reorderControls],
  );

  return { reorderControls, threadReorderControls };
}
