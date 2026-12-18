import { Icon } from "./components/Icon";
import { useInboxActions, useInboxEnvironment } from "./InboxContext";
import { ProjectScopeSelect } from "./ProjectScopeSelect";
import { ProjectFavicon } from "./ProjectFavicon";
import { MachineIcon } from "./MachineIcon";
import { ProjectContextMenu } from "./ProjectContextMenu";
import { projectIconUrl } from "./project-icons";
import type { usePinnedProjects } from "./usePinnedProjects";
import type { MachineScopeApi } from "./useMachineScope";
import { cn } from "./lib/utils";
import { WhatsNew } from "./WhatsNew";
import { useRef, useState, type DragEvent } from "react";

function dropPlacement(event: DragEvent<HTMLButtonElement>) {
  const rect = event.currentTarget.getBoundingClientRect();
  return event.clientX < rect.left + rect.width / 2 ? "before" : "after";
}

type DragKind = "project" | "machine";

export function ProjectScopeControls({
  scope,
  pins,
  onToggleScope,
  machineFilter,
}: {
  scope: readonly string[];
  pins: ReturnType<typeof usePinnedProjects>;
  onToggleScope: (id: string) => void;
  machineFilter?: MachineScopeApi;
}) {
  const scopeTrigger = useRef<HTMLButtonElement>(null);
  const { projects, projectIconRevision } = useInboxEnvironment();
  const { setScope } = useInboxActions();
  const { pinnedProjects, toggleProjectPin, moveProjectPin } = pins;
  const [dragging, setDragging] = useState<{ kind: DragKind; id: string } | null>(null);
  const [dropTarget, setDropTarget] = useState<{ kind: DragKind; id: string; placement: "before" | "after" } | null>(
    null,
  );
  const clearDrag = () => {
    setDragging(null);
    setDropTarget(null);
  };
  const shortcuts = pinnedProjects.flatMap((id) => {
    const project = projects.find((project) => project.id === id);
    return project ? [project] : [];
  });
  const machines = machineFilter?.machines ?? [];
  const machineShortcuts =
    machines.length >= 2 && machineFilter
      ? machineFilter.pinnedMachines.flatMap((id) => {
          const machine = machines.find((entry) => entry.id === id);
          return machine ? [machine] : [];
        })
      : [];

  return (
    <div className="shrink-0 px-2 pb-1">
      <ProjectScopeSelect
        triggerRef={scopeTrigger}
        scope={scope}
        projects={projects}
        projectIconRevision={projectIconRevision}
        onSetScope={setScope}
        onToggleScope={onToggleScope}
        pinnedProjects={pinnedProjects}
        onToggleProjectPin={toggleProjectPin}
        machineFilter={machineFilter}
      />
      {shortcuts.length > 0 || machineShortcuts.length > 0 ? (
        <div role="group" aria-label="Pinned projects" className="flex flex-wrap items-center gap-1 pt-1">
          {machineShortcuts.map((machine) => {
            const active = machineFilter?.machineScope.includes(machine.id) ?? false;
            return (
              <button
                key={machine.id}
                type="button"
                aria-label={`Filter by ${machine.name}`}
                aria-pressed={active}
                aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight"
                title={`${active ? "Remove" : "Add"} ${machine.name} ${active ? "from" : "to"} machine filter. Drag to reorder, or use Alt+Left/Right.`}
                draggable={machineShortcuts.length > 1}
                onDragStart={(event) => {
                  event.stopPropagation();
                  event.dataTransfer.effectAllowed = "move";
                  event.dataTransfer.setData("application/x-bb-sidebar-pinned-machine", machine.id);
                  setDragging({ kind: "machine", id: machine.id });
                }}
                onDragOver={(event) => {
                  if (dragging?.kind !== "machine" || dragging.id === machine.id) return;
                  event.preventDefault();
                  event.stopPropagation();
                  event.dataTransfer.dropEffect = "move";
                  setDropTarget({ kind: "machine", id: machine.id, placement: dropPlacement(event) });
                }}
                onDragLeave={(event) => {
                  if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
                  setDropTarget(null);
                }}
                onDrop={(event) => {
                  if (dragging?.kind !== "machine") return;
                  event.preventDefault();
                  event.stopPropagation();
                  machineFilter?.moveMachinePin(dragging.id, machine.id, dropPlacement(event));
                  clearDrag();
                }}
                onDragEnd={clearDrag}
                onKeyDown={(event) => {
                  if (!event.altKey || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return;
                  event.preventDefault();
                  event.stopPropagation();
                  const offset = event.key === "ArrowLeft" ? -1 : 1;
                  const target = machineShortcuts[machineShortcuts.indexOf(machine) + offset];
                  if (target) machineFilter?.moveMachinePin(machine.id, target.id, offset < 0 ? "before" : "after");
                }}
                onClick={() => machineFilter?.toggleMachineScope(machine.id)}
                className={cn(
                  "relative flex min-h-7 min-w-0 max-w-full select-none items-center gap-1.5 rounded-md px-1.5 py-1 text-xs outline-none hover:bg-sidebar-accent focus-visible:ring-1 focus-visible:ring-ring",
                  active ? "bg-sidebar-accent text-foreground" : "text-muted-foreground",
                  machineShortcuts.length > 1 && "cursor-grab active:cursor-grabbing",
                  dragging?.kind === "machine" && dragging.id === machine.id && "opacity-50",
                )}
              >
                {dropTarget?.kind === "machine" && dropTarget.id === machine.id ? (
                  <span
                    aria-hidden="true"
                    className={cn(
                      "pointer-events-none absolute inset-y-0 w-0.5 rounded-full bg-ring",
                      dropTarget.placement === "before" ? "-left-0.5" : "-right-0.5",
                    )}
                  />
                ) : null}
                <MachineIcon icon={machine.icon} aria-hidden className="size-3 shrink-0" />
                <span className="truncate">{machine.name}</span>
              </button>
            );
          })}
          {shortcuts.length > 0 && machineShortcuts.length > 0 ? (
            <span aria-hidden="true" className="mx-0.5 h-3.5 w-px shrink-0 bg-border" />
          ) : null}
          {shortcuts.map((project) => {
            const active = scope.includes(project.id);
            return (
              <ProjectContextMenu key={project.id} project={project}>
                <button
                  type="button"
                  aria-label={`Filter by ${project.name}`}
                  aria-pressed={active}
                  aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight"
                  title={`${active ? "Remove" : "Add"} ${project.name} ${active ? "from" : "to"} project filter. Drag to reorder, or use Alt+Left/Right.`}
                  draggable={shortcuts.length > 1}
                  onDragStart={(event) => {
                    event.stopPropagation();
                    event.dataTransfer.effectAllowed = "move";
                    event.dataTransfer.setData("application/x-bb-sidebar-pinned-project", project.id);
                    setDragging({ kind: "project", id: project.id });
                  }}
                  onDragOver={(event) => {
                    if (dragging?.kind !== "project" || dragging.id === project.id) return;
                    event.preventDefault();
                    event.stopPropagation();
                    event.dataTransfer.dropEffect = "move";
                    setDropTarget({ kind: "project", id: project.id, placement: dropPlacement(event) });
                  }}
                  onDragLeave={(event) => {
                    if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))
                      return;
                    setDropTarget(null);
                  }}
                  onDrop={(event) => {
                    if (dragging?.kind !== "project") return;
                    event.preventDefault();
                    event.stopPropagation();
                    moveProjectPin(dragging.id, project.id, dropPlacement(event));
                    clearDrag();
                  }}
                  onDragEnd={clearDrag}
                  onKeyDown={(event) => {
                    if (!event.altKey || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return;
                    event.preventDefault();
                    event.stopPropagation();
                    const offset = event.key === "ArrowLeft" ? -1 : 1;
                    const target = shortcuts[shortcuts.indexOf(project) + offset];
                    if (target) moveProjectPin(project.id, target.id, offset < 0 ? "before" : "after");
                  }}
                  onClick={() => onToggleScope(project.id)}
                  className={cn(
                    "relative flex min-h-7 min-w-0 max-w-full select-none items-center gap-1.5 rounded-md px-1.5 py-1 text-xs outline-none hover:bg-sidebar-accent focus-visible:ring-1 focus-visible:ring-ring [&_img]:pointer-events-none",
                    active ? "bg-sidebar-accent text-foreground" : "text-muted-foreground",
                    shortcuts.length > 1 && "cursor-grab active:cursor-grabbing",
                    dragging?.kind === "project" && dragging.id === project.id && "opacity-50",
                  )}
                >
                  {dropTarget?.kind === "project" && dropTarget.id === project.id ? (
                    <span
                      aria-hidden="true"
                      className={cn(
                        "pointer-events-none absolute inset-y-0 w-0.5 rounded-full bg-ring",
                        dropTarget.placement === "before" ? "-left-0.5" : "-right-0.5",
                      )}
                    />
                  ) : null}
                  <ProjectFavicon
                    src={projectIconUrl(project.id, projectIconRevision)}
                    name={project.name}
                    className="size-3"
                  />
                  <span className="truncate">{project.name}</span>
                </button>
              </ProjectContextMenu>
            );
          })}
        </div>
      ) : null}
      <WhatsNew placement="inbox" scopeTrigger={scopeTrigger} />
    </div>
  );
}

/** Sibling controls leave collapsing and reordering on the project heading button. */
export function ProjectHeaderActions({
  name,
  selected,
  pinned,
  onNewThread,
  onFilter,
  onPin,
}: {
  name: string;
  selected: boolean;
  pinned: boolean;
  onNewThread: () => void;
  onFilter: () => void;
  onPin: () => void;
}) {
  const buttonClass =
    "flex size-5 items-center justify-center rounded-sm text-muted-foreground/60 hover:bg-sidebar-accent hover:text-foreground aria-pressed:text-primary focus-visible:ring-1 focus-visible:ring-ring";
  return (
    <div className="pointer-events-none absolute inset-y-0 right-7 flex items-center opacity-0 group-hover/heading:pointer-events-auto group-hover/heading:opacity-100 group-focus-within/heading:pointer-events-auto group-focus-within/heading:opacity-100 [@media(hover:none)]:pointer-events-auto [@media(hover:none)]:opacity-100">
      <button
        type="button"
        className={buttonClass}
        aria-label={`New thread in ${name}`}
        title={`New thread in ${name}`}
        onClick={onNewThread}
      >
        <Icon name="Plus" className="size-2.5" aria-hidden />
      </button>
      <button
        type="button"
        className={buttonClass}
        aria-label={`Filter by ${name}`}
        aria-pressed={selected}
        title={selected ? `Remove ${name} from project filter` : `Filter by ${name}`}
        onClick={onFilter}
      >
        <Icon name="Filter" className="size-2.5" aria-hidden />
      </button>
      <button
        type="button"
        className={buttonClass}
        aria-label={`Pin ${name} to top`}
        aria-pressed={pinned}
        title={pinned ? `Unpin ${name}` : `Pin ${name} to top`}
        onClick={onPin}
      >
        <Icon name={pinned ? "PinOff" : "Pin"} className="size-2.5" aria-hidden />
      </button>
    </div>
  );
}
