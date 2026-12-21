import { useMemo } from "react";
import type { PluginSidebarThread } from "@get-bb/plugin-sdk/app";
import type { LifecycleApi } from "./useLifecycle";
import {
  filterByMachines,
  filterByProjects,
  hideChildrenOfVisibleParents,
  partitionPinned,
  sortByCreatedAtDescending,
  sortSettledThreads,
  visibleInboxThreads,
} from "./inbox";
import { activeRepresentativeThreadId } from "./inbox-layout";
import { isInactiveThread } from "./inactive";
import { isWorkingTree } from "./working-tree";
import { ancestorsOfAskingThreads, threadNeedsAttention } from "./child-status";
import { useWorkingForDisplay } from "./StatusSlot";

interface InboxShelfThreadsOptions {
  returningIds: ReadonlySet<string>;
  activeThreadId: string | null;
  childrenByParentId: ReadonlyMap<string, readonly PluginSidebarThread[]>;
  inactiveAfterHours: number | null;
  keepUnreadThreadsActive: boolean;
  lifecycle: LifecycleApi;
  now: number;
  renamingShelfLocks: ReadonlyMap<string, "active" | "working" | "inactive">;
  scope: readonly string[];
  machineScope?: readonly string[];
  threads: readonly PluginSidebarThread[];
  workingShelfEnabled: boolean;
}

export function useInboxShelfThreads({
  returningIds,
  activeThreadId,
  childrenByParentId,
  inactiveAfterHours,
  keepUnreadThreadsActive,
  lifecycle,
  now,
  renamingShelfLocks,
  scope,
  machineScope = [],
  threads,
  workingShelfEnabled,
}: InboxShelfThreadsOptions) {
  const isWorking = useWorkingForDisplay();
  return useMemo(() => {
    const allVisible = visibleInboxThreads(threads);
    const scoped = filterByMachines(filterByProjects(allVisible, scope), machineScope);
    // Children are listed inside their parent's row instead of the flat list;
    // an orphan whose parent is not on screen stays here.
    const visible = hideChildrenOfVisibleParents(scoped);
    const active: typeof visible = [];
    const onParkedShelf: typeof visible = [];
    const onSnoozeShelf: typeof visible = [];
    const onSettledShelf: typeof visible = [];
    for (const thread of visible) {
      const shelf = returningIds.has(thread.id) ? "active" : lifecycle.shelfFor(thread);
      if (shelf === "parked") onParkedShelf.push(thread);
      else if (shelf === "snoozed") onSnoozeShelf.push(thread);
      else if (shelf === "settled") onSettledShelf.push(thread);
      else active.push(thread);
    }
    const split = partitionPinned(active);
    // Apply failure visibility only after shelf resolution. A historical
    // failure in a child must not reopen a deliberately settled tree.
    const attentionParents = ancestorsOfAskingThreads(threads, threadNeedsAttention);
    const activeUnpinned: typeof split.inbox = [];
    const working: typeof split.inbox = [];
    const inactive: typeof split.inbox = [];
    for (const thread of split.inbox) {
      const lockedShelf = renamingShelfLocks.get(thread.id);
      const needsAttention = threadNeedsAttention(thread) || attentionParents.has(thread.id);
      // A queue that interrupted a snooze must not disappear again just
      // because the thread was already old when the message was queued.
      const queuedDuringSnooze = thread.queuedWork === "waiting" && lifecycle.wakeAtFor(thread) !== null;
      if (needsAttention || returningIds.has(thread.id) || lifecycle.returnedFor(thread) || lockedShelf === "active") {
        activeUnpinned.push(thread);
        continue;
      }
      if (lockedShelf === "working" && workingShelfEnabled && !lifecycle.wokeFor(thread)) {
        working.push(thread);
        continue;
      }
      if (lockedShelf === "inactive" && !queuedDuringSnooze) {
        inactive.push(thread);
        continue;
      }
      // A thread with work running anywhere under it waits on the Working
      // shelf, unless it just woke from a snooze: that is news for Active,
      // and stays there until opened or dismissed, however long it slept.
      if (
        workingShelfEnabled &&
        !lifecycle.wokeFor(thread) &&
        isWorkingTree(thread, childrenByParentId.get(thread.id) ?? [], childrenByParentId, isWorking)
      ) {
        working.push(thread);
      } else if (
        !queuedDuringSnooze &&
        !lifecycle.wokeFor(thread) &&
        isInactiveThread(thread, now, inactiveAfterHours, keepUnreadThreadsActive)
      ) {
        inactive.push(thread);
      } else {
        activeUnpinned.push(thread);
      }
    }
    const allSplit = partitionPinned(allVisible);
    return {
      activeListThreadId: activeRepresentativeThreadId(threads, activeThreadId, visible),
      // BB supplies pinned rows in the user's persisted pin order.
      pinnedBase: split.pinned,
      inboxBase: sortByCreatedAtDescending(activeUnpinned),
      workingBase: sortByCreatedAtDescending(working),
      inactiveBase: sortByCreatedAtDescending(inactive),
      // Keep a global order behind project-scoped and parked views. Child and
      // parked rows are included because they can become visible later; a
      // reorder elsewhere must not silently discard their old slot.
      allPinnedBase: allSplit.pinned,
      allInboxBase: sortByCreatedAtDescending(allSplit.inbox),
      parked: sortSettledThreads(onParkedShelf, lifecycle.parkedAtFor),
      // Soonest wake first: "what comes back next" is the shelf's question.
      snoozed: [...onSnoozeShelf].sort(
        (left, right) => (lifecycle.wakeAtFor(left) ?? 0) - (lifecycle.wakeAtFor(right) ?? 0),
      ),
      settled: sortSettledThreads(onSettledShelf, lifecycle.settledAtFor),
    };
  }, [
    activeThreadId,
    childrenByParentId,
    inactiveAfterHours,
    isWorking,
    keepUnreadThreadsActive,
    lifecycle,
    now,
    renamingShelfLocks,
    returningIds,
    scope,
    machineScope,
    threads,
    workingShelfEnabled,
  ]);
}
