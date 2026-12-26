import type { useSidebarThreads } from "./bb-sdk";
import type { ReactNode } from "react";
import { useBbNavigate, type PluginSidebarThread } from "@get-bb/plugin-sdk/app";
import { ThreadListLoading, ActiveEmptyState, WorkingEmptyState } from "./ThreadInboxEmptyStates";
import {
  CompactShelf,
  DockableShelves,
  CollapsibleShelf,
  ProjectGroups,
  Shelf,
  SETTLED_PAGE_SIZE,
} from "./ThreadInboxShelves";
import type { ActiveSortMode, ProjectViewUnit } from "./inbox-layout";
import { cn } from "./lib/utils";
import { ActiveSortPicker } from "./ActiveSortPicker";
import { usePinnedProjects } from "./usePinnedProjects";
import { ProjectHeaderActions, ProjectScopeControls } from "./ProjectScopeControls";
import type { MachineScopeApi } from "./useMachineScope";
import type { ThreadReorderControls } from "./ThreadCard";
import type { createInboxThreadRenderer } from "./InboxThreadRenderer";
import { useInboxActions, useInboxEnvironment } from "./InboxContext";
import { useDragReparent } from "./DragReparentContext";
import { SCROLL_FADE_CLASS } from "./useScrollFade";
import type { useInboxProjectGroups } from "./useInboxProjectGroups";

export interface ShelfExpansionState {
  active: boolean;
  pinned: boolean;
  working: boolean;
  inactive: boolean;
  parked: boolean;
  snoozed: boolean;
  settled: boolean;
}

interface ShelfThreads {
  threads: readonly PluginSidebarThread[];
  visibleThreads: readonly PluginSidebarThread[];
}

interface ThreadInboxViewProps {
  shelves: Record<"pinned" | "inbox" | "working" | "inactive" | "snoozed" | "parked" | "settled", ShelfThreads>;
  scope: readonly string[];
  machineFilter: MachineScopeApi;
  reorderAnnouncement: string;
  attachScrollFadeRef: (node: HTMLDivElement | null) => void;
  status: ReturnType<typeof useSidebarThreads>["status"];
  expandedChildParentIds: ReadonlySet<string>;
  dockShelvesEnabled: boolean;
  attachShelvesMotionRef: (node: HTMLDivElement | null) => void;
  attachDockMotionRef: (node: HTMLDivElement | null) => void;
  expandedShelves: ShelfExpansionState;
  renderActiveThread: ReturnType<typeof createInboxThreadRenderer>;
  activeSortMode: ActiveSortMode;
  inboxProjectView: readonly ProjectViewUnit[];
  environmentGrouping: Pick<
    ReturnType<typeof useInboxProjectGroups>,
    | "groupEnvironments"
    | "setGroupEnvironments"
    | "groupSingleThreadProjects"
    | "setGroupSingleThreadProjects"
    | "sortProjectThreads"
    | "setSortProjectThreads"
    | "canReorder"
    | "toggleEnvironmentCollapse"
  >;
  reorderControls: (key: string, shelf: "pinned" | "inbox", title: string) => ThreadReorderControls;
  sortedVisibleInbox: readonly PluginSidebarThread[];
  settledLimit: number;
  dragOverlay?: ReactNode;
}

export function ThreadInboxView({
  shelves,
  scope,
  machineFilter,
  reorderAnnouncement,
  attachScrollFadeRef,
  status,
  expandedChildParentIds,
  dockShelvesEnabled,
  attachShelvesMotionRef,
  attachDockMotionRef,
  expandedShelves,
  renderActiveThread,
  activeSortMode,
  inboxProjectView,
  environmentGrouping,
  reorderControls,
  sortedVisibleInbox,
  settledLimit,
  dragOverlay,
}: ThreadInboxViewProps) {
  const { setExpandedShelves, setActiveSortMode, setSettledLimit, setScope } = useInboxActions();
  const { projects } = useInboxEnvironment();
  const dragReparent = useDragReparent();
  const navigate = useBbNavigate();
  const pins = usePinnedProjects({ projects, status });
  const toggleScope = (projectId: string) =>
    setScope((current) =>
      current.includes(projectId) ? current.filter((id) => id !== projectId) : [...current, projectId],
    );
  const { pinned, inbox, working, inactive, snoozed, parked, settled } = shelves;
  return (
    <div
      data-bb-sidebar-root=""
      data-bb-sidebar-dragging={dragReparent?.isAnyDragActive ? "true" : undefined}
      className="relative flex min-h-0 flex-1 flex-col"
    >
      {/* Project scope is plugin-owned; New thread lives in bb's chrome. */}
      <ProjectScopeControls scope={scope} pins={pins} onToggleScope={toggleScope} machineFilter={machineFilter} />

      <p role="status" aria-live="polite" className="sr-only">
        {reorderAnnouncement}
      </p>

      <div className="relative flex min-h-0 flex-1 flex-col">
        {dragOverlay}
        <div
          data-list-motion-scroller=""
          ref={attachScrollFadeRef}
          className={cn("relative min-h-0 flex-1 overflow-y-auto px-1.5 pb-2", SCROLL_FADE_CLASS)}
        >
          {status === "loading" ? (
            <ThreadListLoading />
          ) : status === "error" ? (
            <p role="status" className="px-2 py-6 text-center text-xs text-muted-foreground">
              Could not load threads.
            </p>
          ) : (
            <DockableShelves
              docked={dockShelvesEnabled}
              attachUpperRef={attachShelvesMotionRef}
              attachLowerRef={attachDockMotionRef}
              upper={
                <>
                  {pinned.threads.length > 0 ? (
                    <CollapsibleShelf
                      label="Pinned"
                      icon="Pin"
                      count={pinned.threads.length}
                      expanded={expandedShelves.pinned}
                      unparentShelf={pinned.visibleThreads.length ? "pinned" : undefined}
                      manualUnparent
                      onToggle={() =>
                        setExpandedShelves((current) => ({
                          ...current,
                          pinned: !current.pinned,
                        }))
                      }
                    >
                      <Shelf label={null}>
                        {pinned.visibleThreads.map((thread) => renderActiveThread(thread, "pinned"))}
                      </Shelf>
                    </CollapsibleShelf>
                  ) : null}
                  {inbox.threads.length > 0 ? (
                    <CollapsibleShelf
                      label="Active"
                      icon="Pulse"
                      count={inbox.threads.length}
                      expanded={expandedShelves.active}
                      unparentShelf="active"
                      manualUnparent={activeSortMode === "manual"}
                      onToggle={() =>
                        setExpandedShelves((current) => ({
                          ...current,
                          active: !current.active,
                        }))
                      }
                      action={
                        <ActiveSortPicker
                          mode={activeSortMode}
                          onModeChange={setActiveSortMode}
                          groupEnvironments={environmentGrouping.groupEnvironments}
                          onGroupEnvironmentsChange={environmentGrouping.setGroupEnvironments}
                          groupSingleThreadProjects={environmentGrouping.groupSingleThreadProjects}
                          onGroupSingleThreadProjectsChange={environmentGrouping.setGroupSingleThreadProjects}
                          sortProjectThreads={environmentGrouping.sortProjectThreads}
                          onSortProjectThreadsChange={environmentGrouping.setSortProjectThreads}
                        />
                      }
                    >
                      {activeSortMode === "project" ? (
                        <ProjectGroups
                          units={inboxProjectView}
                          renderActions={(id, name) => (
                            <ProjectHeaderActions
                              name={name}
                              selected={scope.includes(id)}
                              pinned={pins.pinnedProjects.includes(id)}
                              onNewThread={() => navigate.toCompose({ projectId: id, focusPrompt: true })}
                              onFilter={() => toggleScope(id)}
                              onPin={() => pins.toggleProjectPin(id)}
                            />
                          )}
                          onToggleEnvironment={environmentGrouping.toggleEnvironmentCollapse}
                          canReorder={environmentGrouping.canReorder}
                          reorderControls={(unit, name) =>
                            reorderControls(
                              unit.key,
                              "inbox",
                              `${name} ${unit.environment ? "environment" : "project"}`,
                            )
                          }
                          renderThread={(thread, options) =>
                            renderActiveThread(thread, "inbox", {
                              reorderable: environmentGrouping.canReorder(thread.id),
                              ...options,
                            })
                          }
                        />
                      ) : inbox.visibleThreads.length > 0 ? (
                        <Shelf label={null}>
                          {sortedVisibleInbox.map((thread) => renderActiveThread(thread, "inbox"))}
                        </Shelf>
                      ) : null}
                    </CollapsibleShelf>
                  ) : null}
                  {pinned.threads.length === 0 &&
                  inbox.threads.length === 0 &&
                  working.threads.length === 0 &&
                  inactive.threads.length === 0 ? (
                    <ActiveEmptyState />
                  ) : null}
                  {pinned.threads.length === 0 &&
                  inbox.threads.length === 0 &&
                  working.threads.length > 0 &&
                  inactive.threads.length === 0 ? (
                    <WorkingEmptyState />
                  ) : null}
                </>
              }
              lower={
                <>
                  {working.threads.length > 0 ? (
                    <CollapsibleShelf
                      label="Working"
                      icon="Working"
                      count={working.threads.length}
                      expanded={expandedShelves.working}
                      onToggle={() =>
                        setExpandedShelves((current) => ({
                          ...current,
                          working: !current.working,
                        }))
                      }
                    >
                      <Shelf label={null}>
                        {/* One line, like every shelf after Active. */}
                        {working.visibleThreads.map((thread) =>
                          renderActiveThread(thread, "inbox", {
                            reorderable: false,
                            compact: true,
                            renameShelf: "working",
                          }),
                        )}
                      </Shelf>
                    </CollapsibleShelf>
                  ) : null}
                  {inactive.threads.length > 0 ? (
                    <CollapsibleShelf
                      label="Inactive"
                      icon="PauseCircle"
                      count={inactive.threads.length}
                      expanded={expandedShelves.inactive}
                      onToggle={() =>
                        setExpandedShelves((current) => ({
                          ...current,
                          inactive: !current.inactive,
                        }))
                      }
                    >
                      <Shelf label={null}>
                        {inactive.visibleThreads.map((thread) =>
                          renderActiveThread(thread, "inbox", { reorderable: false, renameShelf: "inactive" }),
                        )}
                      </Shelf>
                    </CollapsibleShelf>
                  ) : null}
                  <CompactShelf
                    label="Snoozed"
                    icon="Clock"
                    threads={snoozed.threads}
                    expanded={expandedShelves.snoozed}
                    onToggle={() =>
                      setExpandedShelves((current) => ({
                        ...current,
                        snoozed: !current.snoozed,
                      }))
                    }
                    shelf="snoozed"
                    expandedChildParentIds={expandedChildParentIds}
                    visibleThreads={snoozed.visibleThreads}
                  />
                  <CompactShelf
                    label="Parked"
                    icon="Car"
                    threads={parked.threads}
                    expanded={expandedShelves.parked}
                    onToggle={() =>
                      setExpandedShelves((current) => ({
                        ...current,
                        parked: !current.parked,
                      }))
                    }
                    shelf="parked"
                    expandedChildParentIds={expandedChildParentIds}
                    visibleThreads={parked.visibleThreads}
                  />
                  <CompactShelf
                    label="Settled"
                    icon="Meditation"
                    threads={settled.threads}
                    expanded={expandedShelves.settled}
                    onToggle={() =>
                      setExpandedShelves((current) => ({
                        ...current,
                        settled: !current.settled,
                      }))
                    }
                    shelf="settled"
                    expandedChildParentIds={expandedChildParentIds}
                    visibleThreads={settled.visibleThreads}
                    settledLimit={settledLimit}
                    onLoadMore={() => setSettledLimit((limit) => limit + SETTLED_PAGE_SIZE)}
                  />
                </>
              }
            />
          )}
        </div>
      </div>
    </div>
  );
}
