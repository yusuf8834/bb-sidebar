import { useSidebarThreads, useProviders } from "./bb-sdk";
import { STORAGE_KEYS } from "./lib/storage-keys";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { PluginThreadListProps } from "@get-bb/plugin-sdk/app";
import { useInboxShelfThreads } from "./useInboxShelfThreads";
import type { InboxDragOrder } from "./drag-reorder-geometry";
import { ThreadInboxView } from "./ThreadInboxView";
import { DragReparentOverlay } from "./DragReparentOverlay";
import { useInboxReorderControls } from "./useInboxReorderControls";
import { usePendingNests, useThreadDragReparent } from "./useThreadDragReparent";
import { useQuantizedNow } from "./useQuantizedNow";
import { useProjectIconRevision } from "./useProjectIconRevision";
import { useRenamingShelfLocks } from "./useRenamingShelfLocks";
import { useDragClickSuppression } from "./useDragClickSuppression";
import { useListMotion, createListAnimationController } from "./useListMotion";
import { sortActiveThreads, visibleShelfThreads, projectUnitKey } from "./inbox-layout";
import { InboxProvider, useInboxContextValues } from "./InboxContext";
import { RateLimitsProvider } from "./RateLimits";
import { createInboxThreadRenderer } from "./InboxThreadRenderer";
import { childThreadsByParent, collapsedChildThreads } from "./ChildThreadList";
import { useChildThreadDisplayValue } from "./ChildThreadDisplay";
import { useLifecycle } from "./useLifecycle";
import { useLifecycleRows, type LifecycleRows } from "./useLifecycleRows";
import { useLiveThreads } from "./useLiveThreads";
import { settledThreadIds as resolveSettledThreadIds } from "./live-threads";
import type { createDragPreview } from "./drag-preview";
import { usePinnedReorder } from "./usePinnedReorder";
import { useCollapseChildrenOnSettle } from "./useCollapseChildrenOnSettle";
import { useInboxReorder } from "./useInboxReorder";
import { useInboxProjectGroups } from "./useInboxProjectGroups";
import { environmentUnitKey } from "./environment-groups";
import { useWorkingSince } from "./useWorkingSince";
import { useSidebarSettings } from "./useSidebarSettings";
import { useThreadsWithSideChats } from "./useSideChats";
import { useProjectScope } from "./useProjectScope";
import { useMachineScope } from "./useMachineScope";
import { orderPinnedThreads } from "./pinned-order";
import { parseConfiguredSnoozePresets } from "./lifecycle";
import { parseInactiveAfterHours } from "./inactive";
import { DEFAULT_SIDEBAR_SETTINGS } from "./sidebar-settings";
import { useThreadsWithoutDismissedLimits, useWorkingForDisplay } from "./StatusSlot";
import { useScrollFade } from "./useScrollFade";
import { useSettleSlot } from "./useSettleSlot";
import { useShelveActions } from "./useShelveActions";
import { useMovePreview } from "./useMovePreview";
import { ThreadCommands } from "./ThreadCommands";
import { usePersistedPreference } from "./lib/use-persisted-preference";
import { activeViewCodec, childExpansionCodec, shelfExpansionCodec } from "./lib/inbox-preference-codecs";
const SETTLED_INITIAL_LIMIT = 10;

/**
 * The sidebar's scrolling list. Manual order is durable; optional views sort
 * the same rows without changing their saved positions.
 *
 * The host owns New thread, and thread search lives in bb's quick palette, so
 * this list ignores the deprecated `searchQuery` prop. It adds the plugin's
 * project scope picker.
 */
export function ThreadInbox(props: PluginThreadListProps) {
  const snapshot = useSidebarThreads();
  // Read above the limit provider: it skips settled threads, and the inbox
  // below reads its limit rows to place snoozed ones.
  const lifecycleRows = useLifecycleRows();
  const liveThreads = useLiveThreads(snapshot.threads, lifecycleRows);
  return (
    <RateLimitsProvider threads={snapshot.threads} settledThreadIds={liveThreads.settled}>
      <ThreadInboxContent {...props} snapshot={snapshot} lifecycleRows={lifecycleRows} liveThreads={liveThreads} />
    </RateLimitsProvider>
  );
}

function ThreadInboxContent({
  activeThreadId,
  onNavigate,
  isCompactViewport,
  snapshot,
  lifecycleRows,
  liveThreads,
}: PluginThreadListProps & {
  snapshot: ReturnType<typeof useSidebarThreads>;
  lifecycleRows: LifecycleRows;
  liveThreads: ReturnType<typeof useLiveThreads>;
}) {
  const { status, projects } = snapshot;
  const { settled: settledThreadIds, portScope } = liveThreads;
  const sidebarSettings = useSidebarSettings();
  const threads = useThreadsWithSideChats(snapshot.threads, sidebarSettings);
  const workflowSettledThreadIds = useMemo(
    () =>
      settledThreadIds === null || threads === snapshot.threads
        ? settledThreadIds
        : resolveSettledThreadIds(threads, lifecycleRows.rows, Date.now()),
    [settledThreadIds, snapshot.threads, threads, lifecycleRows.rows],
  );
  const workingSince = useWorkingSince(threads, status);
  const { providers } = useProviders();
  const lifecycle = useLifecycle(threads, lifecycleRows, activeThreadId);
  const projectIconRevision = useProjectIconRevision();
  const listAnimationController = useMemo(() => createListAnimationController(!isCompactViewport), [isCompactViewport]);
  const attachShelvesMotionRef = useListMotion<HTMLDivElement>(listAnimationController);
  const attachDockMotionRef = useListMotion<HTMLDivElement>(listAnimationController);
  const attachScrollFadeRef = useScrollFade<HTMLDivElement>();
  const configuredSnoozePresets = sidebarSettings?.snoozePresets ?? DEFAULT_SIDEBAR_SETTINGS.snoozePresets;
  const snoozePresets = useMemo(() => parseConfiguredSnoozePresets(configuredSnoozePresets), [configuredSnoozePresets]);
  const inactiveAfterHours = parseInactiveAfterHours(
    // Keep the loading view active until saved or cached settings are available.
    sidebarSettings?.inactiveThreadsEnabled ?? false,
    String(sidebarSettings?.inactiveAfterHours ?? DEFAULT_SIDEBAR_SETTINGS.inactiveAfterHours),
  );
  const dockShelvesEnabled = sidebarSettings?.dockShelves ?? DEFAULT_SIDEBAR_SETTINGS.dockShelves;
  const workingShelfEnabled = sidebarSettings?.workingShelf ?? DEFAULT_SIDEBAR_SETTINGS.workingShelf;
  const [scope, setScope] = useProjectScope({ projects, status });
  const machineFilter = useMachineScope({ threads, settledThreadIds: workflowSettledThreadIds, status });
  const now = useQuantizedNow();
  const projectNameById = useMemo(() => new Map(projects.map((project) => [project.id, project.name])), [projects]);
  const [expandedChildParentIds, setExpandedChildParentIds] = usePersistedPreference(
    STORAGE_KEYS.childExpansion.key,
    childExpansionCodec,
  );
  const [expandedShelves, setExpandedShelves] = usePersistedPreference(
    STORAGE_KEYS.shelfExpansion.key,
    shelfExpansionCodec,
  );
  const [activeView, setActiveView] = usePersistedPreference(STORAGE_KEYS.activeSort.key, activeViewCodec);
  const [settledLimit, setSettledLimit] = useState(SETTLED_INITIAL_LIMIT);
  const [renamingShelfLocks, setRenamingShelfLocks] = useRenamingShelfLocks(threads, lifecycle);
  const providerById = useMemo(() => new Map(providers.map((provider) => [provider.id, provider])), [providers]);
  const childDisplay = useChildThreadDisplayValue(sidebarSettings, providerById);
  const nests = usePendingNests(threads, lifecycleRows.rows);
  const childrenByParentId = useMemo(
    () => childThreadsByParent(nests.projected, childDisplay.sort),
    [nests.projected, childDisplay.sort],
  );
  const pendingExpandParentIdsRef = useRef<Map<string, number>>(new Map());
  useEffect(() => {
    for (const [id, timer] of pendingExpandParentIdsRef.current) {
      if (childrenByParentId.has(id)) {
        window.clearTimeout(timer);
        pendingExpandParentIdsRef.current.delete(id);
      }
    }
    setExpandedChildParentIds((current) => {
      const next = new Set(
        [...current].filter(
          (threadId) => childrenByParentId.has(threadId) || pendingExpandParentIdsRef.current.has(threadId),
        ),
      );
      return next.size === current.size ? current : next;
    });
  }, [childrenByParentId]);
  useEffect(
    () => () => {
      for (const timer of pendingExpandParentIdsRef.current.values()) window.clearTimeout(timer);
      pendingExpandParentIdsRef.current.clear();
    },
    [],
  );
  const toggleChildExpansion = useCallback((parentThreadId: string) => {
    setExpandedChildParentIds((current) => {
      const next = new Set(current);
      if (next.has(parentThreadId)) next.delete(parentThreadId);
      else next.add(parentThreadId);
      return next;
    });
  }, []);

  const expandChildParent = useCallback((parentThreadId: string) => {
    const existing = pendingExpandParentIdsRef.current.get(parentThreadId);
    if (existing !== undefined) window.clearTimeout(existing);
    const timer = window.setTimeout(() => {
      pendingExpandParentIdsRef.current.delete(parentThreadId);
    }, 5_000);
    pendingExpandParentIdsRef.current.set(parentThreadId, timer);
    setExpandedChildParentIds((current) => {
      if (current.has(parentThreadId)) return current;
      const next = new Set(current);
      next.add(parentThreadId);
      return next;
    });
  }, []);

  const shelves = useInboxShelfThreads({
    returningIds: nests.returningIds,
    activeThreadId,
    childrenByParentId,
    inactiveAfterHours,
    keepUnreadThreadsActive:
      sidebarSettings?.keepUnreadThreadsActive ?? DEFAULT_SIDEBAR_SETTINGS.keepUnreadThreadsActive,
    lifecycle,
    now,
    renamingShelfLocks,
    scope,
    machineScope: machineFilter.machineScope,
    threads: nests.projected,
    workingShelfEnabled,
  });
  const { activeListThreadId, pinnedBase, inboxBase, workingBase, inactiveBase, allPinnedBase, allInboxBase } = shelves;

  const pinnedReorder = usePinnedReorder(allPinnedBase, nests.pinOrder);
  const { previewMove, unpinThread } = useMovePreview(nests, pinnedReorder.ids);
  const inboxReorder = useInboxReorder(allInboxBase);
  // A "unit" drag moves whole project-view units, so its ids are unit keys
  // rather than thread ids.
  const [dragOrder, setDragOrder] = useState<InboxDragOrder | null>(null);
  const dragOrderRef = useRef(dragOrder);
  dragOrderRef.current = dragOrder;
  const dragPreviewRef = useRef<ReturnType<typeof createDragPreview> | null>(null);
  useLayoutEffect(() => {
    dragPreviewRef.current?.play();
  });
  const activeReorderCancelRef = useRef<(() => void) | null>(null);
  const suppressDragClick = useDragClickSuppression(activeReorderCancelRef);
  // A thread can be deleted from anywhere while it is being dragged. Unmounting
  // the whole sidebar already cancels; losing just this row has to as well, or
  // the drag keeps steering an order around an id that is gone. This catches
  // the thread leaving the host's list, not every way a row can stop being a
  // valid drag source — archiving or parking it still leaves the gesture
  // running until the drop rebases it.
  useEffect(() => {
    if (!dragOrder) return;
    const survives = threads.some(
      (thread) =>
        thread.id === dragOrder.movingId ||
        projectUnitKey(thread.projectId) === dragOrder.movingId ||
        (thread.environment?.id && environmentUnitKey(thread.projectId, thread.environment.id) === dragOrder.movingId),
    );
    if (!survives) activeReorderCancelRef.current?.();
  }, [dragOrder, threads]);
  const orderedPins = useMemo(() => {
    const ordered = orderPinnedThreads(pinnedBase, pinnedReorder.ids);
    return orderPinnedThreads(ordered, dragOrder?.shelf === "pinned" ? dragOrder.ids : null);
  }, [dragOrder, pinnedBase, pinnedReorder.ids]);
  // Working and Inactive share Active's manual order so returning threads keep their place.
  const order = inboxReorder.ids;
  const { pinned, orderedInbox, working, inactive, parked, snoozed, settled, reserveSettleSlot } = useSettleSlot({
    pinned: orderedPins,
    orderedInbox: useMemo(() => orderPinnedThreads(inboxBase, order), [inboxBase, order]),
    working: useMemo(() => orderPinnedThreads(workingBase, order), [workingBase, order]),
    inactive: useMemo(() => orderPinnedThreads(inactiveBase, order), [inactiveBase, order]),
    parked: shelves.parked,
    snoozed: shelves.snoozed,
    settled: shelves.settled,
  });
  useCollapseChildrenOnSettle(settled, lifecycle, setExpandedChildParentIds);
  // Keep the root of an attention path reachable when its shelf is folded.
  const isWorking = useWorkingForDisplay();
  const attentionParentIds = useMemo(() => {
    const ids = new Set<string>();
    if (
      !(sidebarSettings?.showRunningChildrenWhenCollapsed ?? DEFAULT_SIDEBAR_SETTINGS.showRunningChildrenWhenCollapsed)
    ) {
      return ids;
    }
    for (const thread of [...pinnedBase, ...inboxBase, ...inactiveBase]) {
      if (
        collapsedChildThreads(childrenByParentId.get(thread.id) ?? [], childrenByParentId, null, true, isWorking)
          .length > 0
      ) {
        ids.add(thread.id);
      }
    }
    return ids;
  }, [
    childrenByParentId,
    inactiveBase,
    inboxBase,
    isWorking,
    pinnedBase,
    sidebarSettings?.showRunningChildrenWhenCollapsed,
  ]);
  const visiblePinned = useMemo(
    () => visibleShelfThreads(pinned, expandedShelves.pinned, activeListThreadId, undefined, attentionParentIds),
    [attentionParentIds, activeListThreadId, expandedShelves.pinned, pinned],
  );
  const projectGroups = useInboxProjectGroups({
    skipNextMotion: listAnimationController.skipNextMotion,
    orderedInbox: useThreadsWithoutDismissedLimits(orderedInbox),
    dragOrder,
    expanded: expandedShelves.active,
    activeThreadId: activeListThreadId,
    attentionIds: attentionParentIds,
    childrenByParentId,
    isWorking,
    projectNameById,
    activeView,
    orderReady: status === "ready" && inboxReorder.loaded,
  });
  const { inbox, visibleInbox, view: inboxProjectView, toggleProjectCollapse } = projectGroups;
  const visibleWorking = useMemo(
    () => visibleShelfThreads(working, expandedShelves.working, activeListThreadId),
    [activeListThreadId, expandedShelves.working, working],
  );
  const visibleInactive = useMemo(
    () => visibleShelfThreads(inactive, expandedShelves.inactive, activeListThreadId, undefined, attentionParentIds),
    [attentionParentIds, activeListThreadId, expandedShelves.inactive, inactive],
  );
  const sortedVisibleInbox = useMemo(
    () => (activeView.groupByProject ? visibleInbox : sortActiveThreads(visibleInbox, activeView.mode)),
    [activeView, visibleInbox],
  );
  // Keyboard reordering moves a row with no pointer to follow and no sound, so
  // the only feedback a screen reader gets is what this region says.
  const [reorderAnnouncement, setReorderAnnouncement] = useState("");
  const dragReparent = useThreadDragReparent({
    threads: nests.projected,
    nests,
    dragPreviewRef,
    listAnimationController,
    isReordering: dragOrder !== null,
    activeDragCancelRef: activeReorderCancelRef,
    suppressDragClick,
    expandParent: expandChildParent,
    setAnnouncement: setReorderAnnouncement,
    inboxOrder: inboxReorder,
    pinnedIds: pinnedReorder.ids,
  });
  const liveDrop = dragReparent.reparentDrag;
  const { liveInbox, livePinned } = useMemo(() => {
    const original = { liveInbox: sortedVisibleInbox, livePinned: visiblePinned };
    if (!liveDrop?.placement) return original;
    const { shelf, targetThreadId, position } = liveDrop.placement;
    const isPinned = shelf === "pinned";
    const rows = (isPinned ? visiblePinned : sortedVisibleInbox).filter((t) => t.id !== liveDrop.movingId);
    const index = rows.findIndex((t) => t.id === targetThreadId);
    const moving = nests.projected.find((t) => t.id === liveDrop.movingId);
    if (!moving || index < 0) return original;
    rows.splice(index + (position === "after" ? 1 : 0), 0, { ...moving, parentThreadId: null, isPinned });
    return isPinned ? { ...original, livePinned: rows } : { ...original, liveInbox: rows };
  }, [liveDrop, sortedVisibleInbox, visiblePinned, nests.projected]);
  const { reorderControls, threadReorderControls } = useInboxReorderControls({
    pinnedReorder,
    inboxReorder,
    projectGroups,
    groupByProject: activeView.groupByProject,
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
    reparentBridge: dragReparent.reorderBridge,
  });

  const visibleParked = useMemo(
    () => visibleShelfThreads(parked, expandedShelves.parked, activeListThreadId),
    [activeListThreadId, expandedShelves.parked, parked],
  );
  const visibleSnoozed = useMemo(
    () => visibleShelfThreads(snoozed, expandedShelves.snoozed, activeListThreadId),
    [activeListThreadId, expandedShelves.snoozed, snoozed],
  );
  const visibleSettled = useMemo(
    () => visibleShelfThreads(settled, expandedShelves.settled, activeListThreadId, settledLimit),
    [activeListThreadId, expandedShelves.settled, settled, settledLimit],
  );
  const wokeThreadIds = useMemo(
    () =>
      new Set(
        [...pinned, ...inbox, ...working, ...inactive]
          .filter((thread) => lifecycle.wokeFor(thread))
          .map((thread) => thread.id),
      ),
    [inactive, inbox, lifecycle, pinned, working],
  );

  const { parkThread, settleThread, snoozeThread } = useShelveActions({
    lifecycle,
    activeThreadId,
    onNavigate,
  });

  // Remove the original child from the displayed tree only. The live
  // relationships used for validation and expansion survive Escape.
  const visibleChildren = useMemo(() => {
    if (!liveDrop?.placement) return childrenByParentId;
    const parentId = nests.projected.find((t) => t.id === liveDrop.movingId)?.parentThreadId;
    if (!parentId) return childrenByParentId;
    const next = new Map(childrenByParentId);
    next.set(
      parentId,
      (next.get(parentId) ?? []).filter((child) => child.id !== liveDrop.movingId),
    );
    return next;
  }, [childrenByParentId, liveDrop, nests.projected]);
  const inboxContext = useInboxContextValues({
    twoLineCompactRows: isCompactViewport && sidebarSettings?.useTwoLinesOnPhones === true,
    providerById,
    projectNameById,
    projectIconRevision,
    projects,
    sidebarSettings,
    snoozePresets,
    lifecycle,
    settledThreadIds: workflowSettledThreadIds,
    childrenByParentId: visibleChildren,
    activeThreadId,
    now,
    onNavigate,
    parkThread,
    previewMove,
    unpinThread,
    reserveSettleSlot,
    settleThread,
    snoozeThread,
    toggleChildExpansion,
    setRenamingShelfLocks,
    setScope,
    setExpandedShelves,
    setActiveView,
    setSettledLimit,
    toggleProjectCollapse,
  });
  const renderActiveThread = createInboxThreadRenderer({
    wokeThreadIds,
    expandedChildParentIds,
    threadReorderControls,
  });

  return (
    <InboxProvider
      value={inboxContext}
      listAnimationController={listAnimationController}
      workingSince={workingSince}
      childDisplay={childDisplay}
      portScope={portScope}
      dragReparent={dragReparent.contextValue}
    >
      <ThreadInboxView
        shelves={{
          pinned: { threads: pinned, visibleThreads: livePinned },
          inbox: { threads: inbox, visibleThreads: visibleInbox },
          working: { threads: working, visibleThreads: visibleWorking },
          inactive: { threads: inactive, visibleThreads: visibleInactive },
          snoozed: { threads: snoozed, visibleThreads: visibleSnoozed },
          parked: { threads: parked, visibleThreads: visibleParked },
          settled: { threads: settled, visibleThreads: visibleSettled },
        }}
        scope={scope}
        machineFilter={machineFilter}
        reorderAnnouncement={reorderAnnouncement}
        attachScrollFadeRef={attachScrollFadeRef}
        status={status === "ready" && lifecycleRows.pending ? "loading" : status}
        expandedChildParentIds={expandedChildParentIds}
        dockShelvesEnabled={dockShelvesEnabled}
        attachShelvesMotionRef={attachShelvesMotionRef}
        attachDockMotionRef={attachDockMotionRef}
        expandedShelves={expandedShelves}
        renderActiveThread={renderActiveThread}
        activeView={activeView}
        inboxProjectView={inboxProjectView}
        environmentGrouping={projectGroups}
        reorderControls={reorderControls}
        sortedVisibleInbox={liveInbox}
        settledLimit={settledLimit}
        dragOverlay={
          <DragReparentOverlay
            reparentDrag={dragReparent.reparentDrag}
            dragCardRef={dragReparent.dragCardRef}
            cursorYRef={dragReparent.cursorYRef}
          />
        }
      />
      <ThreadCommands threads={threads} />
    </InboxProvider>
  );
}
