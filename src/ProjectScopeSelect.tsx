import {
  Fragment,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Ref,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import type { PluginSidebarProject } from "@get-bb/plugin-sdk/app";
import { Icon } from "./components/Icon";
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from "./components/Popover";
import { ProjectFavicon } from "./ProjectFavicon";
import { MachineIcon } from "./MachineIcon";
import { projectIconUrl } from "./project-icons";
import { filterProjectsByName } from "./inbox";
import { useFilterHistory, type FilterRow } from "./useFilterHistory";
import { cn } from "./lib/utils";
import type { MachineScopeApi, SidebarMachineOption } from "./useMachineScope";

const ALL_PROJECTS_LABEL = "All projects";
const ALL_PROJECTS = "__all__";
const GRID_ID = "bb-sidebar-project-scope-grid";
const HINT_ID = `${GRID_ID}-hint`;
const rowId = (index: number) => `${GRID_ID}-row-${index}`;

type ScopeRow =
  | FilterRow
  | { kind: "machine"; id: string; name: string; machine: SidebarMachineOption }
  | { kind: "all-projects"; id: typeof ALL_PROJECTS; name: typeof ALL_PROJECTS_LABEL }
  | { kind: "project"; id: string; name: string };

/**
 * Focusing the filter field raises the on-screen keyboard on touch devices,
 * which covers the list the user opened the picker to tap.
 */
function hasCoarsePointer(): boolean {
  return window.matchMedia?.("(pointer: coarse)").matches === true;
}

function section(item: ScopeRow) {
  if (item.kind === "restore") return item.pinned ? "Pinned filters" : "Recent filters";
  return item.kind === "machine" ? "Machines" : "Projects";
}

function pluralCount(count: number, singular: string, plural: string) {
  return `${count} ${count === 1 ? singular : plural}`;
}

/**
 * Unified scope picker. Shows machines first when two or more machines have
 * live threads, followed by projects, sharing one search field and pin flow.
 */
export function ProjectScopeSelect({
  triggerRef,
  scope,
  projects,
  projectIconRevision,
  onSetScope,
  onToggleScope,
  pinnedProjects,
  onToggleProjectPin,
  machineFilter,
}: {
  triggerRef: Ref<HTMLButtonElement>;
  scope: readonly string[];
  projects: readonly PluginSidebarProject[];
  projectIconRevision: number;
  onSetScope: (ids: string[]) => void;
  onToggleScope: (id: string) => void;
  pinnedProjects: readonly string[];
  onToggleProjectPin: (projectId: string) => void;
  machineFilter?: MachineScopeApi;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeRow, setActiveRow] = useState<ScopeRow>();
  const listRef = useRef<HTMLDivElement>(null);
  const queryRef = useRef<HTMLInputElement>(null);

  const machines = machineFilter?.machines ?? [];
  const showMachines = machines.length >= 2;
  const activeMachineScope = showMachines ? (machineFilter?.machineScope ?? []) : [];
  const pinnedMachines = machineFilter?.pinnedMachines ?? [];

  const machineRows = useMemo<ScopeRow[]>(
    () =>
      showMachines ? machines.map((machine) => ({ kind: "machine", id: machine.id, name: machine.name, machine })) : [],
    [showMachines, machines],
  );
  const projectRows = useMemo<ScopeRow[]>(
    () => [
      { kind: "all-projects", id: ALL_PROJECTS, name: ALL_PROJECTS_LABEL },
      ...projects.map((project) => ({ kind: "project" as const, id: project.id, name: project.name })),
    ],
    [projects],
  );
  const machineMatches = useMemo(() => filterProjectsByName(machineRows, query), [machineRows, query]);
  const projectMatches = useMemo(() => filterProjectsByName(projectRows, query), [projectRows, query]);
  const hasFilter = scope.length > 0 || activeMachineScope.length > 0;
  const history = useFilterHistory(machineRows, projects);
  const filters = useMemo(() => {
    if (query.trim()) return [];
    return hasFilter ? history.rows.filter((row) => row.pinned) : history.rows;
  }, [history.rows, query, hasFilter]);
  const matches = useMemo(
    () => [...filters, ...machineMatches, ...projectMatches],
    [filters, machineMatches, projectMatches],
  );

  const unpinnedProjectScope = scope.filter((id) => !pinnedProjects.includes(id));
  const projectScopeNames = unpinnedProjectScope.map((id) => projects.find((project) => project.id === id)?.name ?? id);
  const pinnedProjectCount = scope.length - unpinnedProjectScope.length;
  const pinnedProjectLabel = pinnedProjectCount > 0 ? pluralCount(pinnedProjectCount, "project", "projects") : "";

  const visiblePinnedMachines = new Set(pinnedMachines.filter((id) => machines.some((machine) => machine.id === id)));
  const unpinnedMachineScope = activeMachineScope.filter((id) => !visiblePinnedMachines.has(id));
  const unpinnedMachineItems = unpinnedMachineScope.map(
    (id) => machines.find((machine) => machine.id === id) ?? { id, name: id, icon: null, count: 0 },
  );
  const pinnedMachineCount = activeMachineScope.length - unpinnedMachineScope.length;
  const pinnedMachineLabel = pinnedMachineCount > 0 ? pluralCount(pinnedMachineCount, "machine", "machines") : "";

  const projectSummary = [...projectScopeNames, pinnedProjectLabel].filter(Boolean).join(" + ");
  const machineSummary = [...unpinnedMachineItems.map((machine) => machine.name), pinnedMachineLabel]
    .filter(Boolean)
    .join(" + ");
  const scopeLabel = !hasFilter ? ALL_PROJECTS_LABEL : [machineSummary, projectSummary].filter(Boolean).join(" · ");

  const isSelected = (row: ScopeRow) => {
    if (row.kind === "restore") return false;
    if (row.kind === "machine") return activeMachineScope.includes(row.id);
    if (row.kind === "all-projects") return scope.length === 0;
    return scope.includes(row.id);
  };
  // Rows move when a filter is pinned or a selection hides the recent filters.
  const highlighted =
    matches.length === 0
      ? -1
      : Math.max(
          0,
          matches.findIndex((row) => row.kind === activeRow?.kind && row.id === activeRow.id),
        );

  useEffect(() => {
    if (!open || highlighted < 0) return;
    listRef.current?.querySelector(`[data-scope-option="${highlighted}"]`)?.scrollIntoView({ block: "nearest" });
  }, [highlighted, open]);

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    setQuery("");
    if (nextOpen) {
      setActiveRow(filters.length ? undefined : matches.find(isSelected));
    }
  };

  const resetAll = () => {
    history.remember({ projects: [...scope], machines: [...activeMachineScope] });
    onSetScope([]);
    machineFilter?.setMachineScope([]);
    setQuery("");
    setActiveRow(undefined);
    if (listRef.current) listRef.current.scrollTop = 0;
    if (!hasCoarsePointer()) queryRef.current?.focus();
  };

  const selectRow = (row: ScopeRow) => {
    if (row.kind === "restore") {
      onSetScope(row.filter.projects);
      machineFilter?.setMachineScope(row.filter.machines);
      handleOpenChange(false);
      return;
    }
    setActiveRow(row);
    if (row.kind === "machine") machineFilter?.toggleMachineScope(row.id);
    else if (row.kind === "all-projects") onSetScope([]);
    else onToggleScope(row.id);
    if (!hasCoarsePointer()) queryRef.current?.focus();
  };

  const handleTriggerKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (open) return;
    if (["Enter", " ", "ArrowDown", "ArrowUp"].includes(event.key)) {
      // Swallowing the key stops the browser from turning it into a click that
      // would toggle the card shut again.
      event.preventDefault();
      handleOpenChange(true);
    }
  };

  const handleQueryKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (matches.length === 0) return;
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActiveRow(matches[(highlighted + step + matches.length) % matches.length]);
      return;
    }
    if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      setActiveRow(event.key === "Home" ? matches[0] : matches.at(-1));
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      const option = matches[highlighted];
      if (option) selectRow(option);
    }
  };

  const renderRow = (row: ScopeRow, index: number) => {
    const selected = isSelected(row);
    const isPinned =
      row.kind === "restore"
        ? row.pinned
        : row.kind === "machine"
          ? pinnedMachines.includes(row.id)
          : row.kind === "project" && pinnedProjects.includes(row.id);
    const pinLabel = `${isPinned ? "Unpin" : "Pin"} ${row.kind === "restore" ? "filter " : ""}${row.name}`;
    return (
      <div
        id={rowId(index)}
        data-scope-option={index}
        role="row"
        aria-label={row.kind === "restore" ? `${row.pinned ? "Pinned" : "Recent"} filter: ${row.name}` : row.name}
        title={row.kind === "restore" ? row.name : undefined}
        aria-selected={selected}
        onPointerMove={() => setActiveRow(row)}
        onClick={() => selectRow(row)}
        className={cn(
          "flex w-full cursor-default select-none items-center rounded-sm pl-2 pr-2 text-xs outline-none",
          index === highlighted && "bg-state-hover text-foreground",
        )}
      >
        <div role="gridcell" className="flex min-w-0 flex-1 items-center gap-1.5 py-1.5">
          <span className="flex min-w-0 flex-1 items-center gap-1.5">
            {row.kind === "machine" ? (
              <MachineIcon icon={row.machine.icon} aria-hidden className="size-3 shrink-0 text-muted-foreground/70" />
            ) : row.kind === "project" ? (
              <ProjectFavicon src={projectIconUrl(row.id, projectIconRevision)} name={row.name} className="size-3" />
            ) : null}
            <span className="truncate">{row.name}</span>
          </span>
        </div>
        <div role="gridcell" className="ml-1 flex shrink-0 items-center gap-1">
          {row.kind === "machine" ? (
            <span className="text-2xs tabular-nums text-muted-foreground/60">{row.machine.count}</span>
          ) : null}
          {row.kind !== "all-projects" ? (
            <button
              type="button"
              tabIndex={index === highlighted ? 0 : -1}
              aria-label={pinLabel}
              title={pinLabel}
              onFocus={() => setActiveRow(row)}
              onClick={(event) => {
                event.stopPropagation();
                if (row.kind === "restore") {
                  history.togglePin(row);
                  setActiveRow(row);
                  if (hasFilter && !hasCoarsePointer()) queryRef.current?.focus();
                } else if (row.kind === "machine") machineFilter?.toggleMachinePin(row.id);
                else onToggleProjectPin(row.id);
              }}
              onKeyDown={(event) => {
                if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
                  handleQueryKeyDown(event);
                  queryRef.current?.focus();
                }
              }}
              className={cn(
                "flex size-7 items-center justify-center rounded-sm outline-none focus-visible:ring-1 focus-visible:ring-ring",
                isPinned ? "text-foreground" : "text-muted-foreground/40",
                !isPinned && index !== highlighted && "opacity-0 focus:opacity-100 [@media(hover:none)]:opacity-100",
              )}
            >
              <Icon name={isPinned ? "PinOff" : "Pin"} className="size-3.5" aria-hidden />
            </button>
          ) : (
            <span aria-hidden="true" className="size-7" />
          )}
          <span
            aria-hidden="true"
            className={row.kind === "restore" ? "hidden" : "flex size-3.5 shrink-0 items-center justify-center"}
          >
            {selected || index === highlighted ? (
              <Icon name="Check" className={cn("size-4", !selected && "text-muted-foreground/40")} />
            ) : null}
          </span>
        </div>
      </div>
    );
  };

  const footerStatus = !hasFilter
    ? ALL_PROJECTS_LABEL
    : scope.length > 0 && activeMachineScope.length > 0
      ? `${pluralCount(activeMachineScope.length, "machine", "machines")} · ${pluralCount(scope.length, "project", "projects")}`
      : activeMachineScope.length > 0
        ? `${pluralCount(activeMachineScope.length, "machine", "machines")} selected`
        : `${pluralCount(scope.length, "project", "projects")} selected`;

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      {/* Anchor to the whole header so Reset never changes the menu width. */}
      <PopoverAnchor asChild>
        <div className="relative flex items-center">
          {/* Ghost trigger: no border, no filled track — it reads as a label
          until you hover it. */}
          <PopoverTrigger asChild>
            <button
              ref={triggerRef}
              type="button"
              aria-haspopup="grid"
              aria-expanded={open}
              aria-label={`Project scope: ${scopeLabel}`}
              title={scopeLabel}
              onKeyDown={handleTriggerKeyDown}
              className="flex min-h-7 min-w-0 flex-1 items-center justify-between gap-1 rounded-md px-1.5 py-1 text-xs font-medium text-muted-foreground outline-none transition-colors duration-150 hover:bg-sidebar-accent hover:duration-0"
            >
              <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 text-left">
                {!hasFilter ? ALL_PROJECTS_LABEL : null}
                {unpinnedMachineItems.map((machine) => (
                  <span key={machine.id} className="flex min-w-0 max-w-full items-center gap-1.5">
                    <MachineIcon icon={machine.icon} aria-hidden className="size-3 shrink-0" />
                    <span className="min-w-0 whitespace-normal [overflow-wrap:anywhere]">{machine.name}</span>
                  </span>
                ))}
                {pinnedMachineCount > 0 ? (
                  <span>{`${unpinnedMachineItems.length > 0 ? "+ " : ""}${pinnedMachineLabel}`}</span>
                ) : null}
                {scope.length > 0 && activeMachineScope.length > 0 ? (
                  <span aria-hidden className="text-muted-foreground/50">
                    ·
                  </span>
                ) : null}
                {unpinnedProjectScope.map((id, index) => (
                  <span key={id} className="flex min-w-0 max-w-full items-center gap-1.5">
                    <ProjectFavicon
                      src={projectIconUrl(id, projectIconRevision)}
                      name={projectScopeNames[index]}
                      className="size-3"
                    />
                    <span className="min-w-0 whitespace-normal [overflow-wrap:anywhere]">
                      {projectScopeNames[index]}
                    </span>
                  </span>
                ))}
                {pinnedProjectCount > 0 ? (
                  <span>{`${unpinnedProjectScope.length > 0 ? "+ " : ""}${pinnedProjectLabel}`}</span>
                ) : null}
              </span>
              <span className="flex shrink-0 items-center gap-1.5">
                {/* Reserve width only; the reset button must not increase the header height. */}
                {hasFilter ? <span aria-hidden className="w-6" /> : null}
                <Icon name="ChevronDown" className="size-4 shrink-0 opacity-50" />
              </span>
            </button>
          </PopoverTrigger>
          {hasFilter ? (
            <button
              type="button"
              aria-label="Reset project filter"
              title="Reset filter"
              onClick={resetAll}
              className="absolute right-7 top-1/2 flex size-6 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-sidebar-accent hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
            >
              <Icon name="ArrowTurnBackward" className="size-3.5" aria-hidden />
            </button>
          ) : null}
        </div>
      </PopoverAnchor>
      <PopoverContent
        className="w-[var(--radix-popover-trigger-width)] min-w-48 p-0"
        onOpenAutoFocus={(event) => {
          if (hasCoarsePointer()) event.preventDefault();
        }}
      >
        <div className="flex items-center gap-1.5 border-b border-border px-2">
          <Icon name="Search" className="size-3 shrink-0 opacity-50" aria-hidden="true" />
          <input
            ref={queryRef}
            role="combobox"
            aria-haspopup="grid"
            aria-label={showMachines ? "Filter machines or projects" : "Filter projects"}
            aria-expanded
            aria-autocomplete="list"
            aria-controls={GRID_ID}
            aria-describedby={HINT_ID}
            aria-activedescendant={highlighted < 0 ? undefined : rowId(highlighted)}
            value={query}
            placeholder={showMachines ? "Filter machines or projects" : "Filter projects"}
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveRow(undefined);
            }}
            onKeyDown={handleQueryKeyDown}
            className="h-8 w-full bg-transparent text-xs text-foreground outline-none placeholder:text-muted-foreground"
          />
        </div>
        <p id={HINT_ID} className="px-3 pb-1 pt-2 text-xs text-muted-foreground">
          {showMachines ? "Select machines or projects" : "Select one or more projects"}
        </p>
        <div
          ref={listRef}
          id={GRID_ID}
          role="grid"
          aria-label={showMachines ? "Machines and projects" : "Projects"}
          aria-multiselectable="true"
          className="max-h-72 overflow-y-auto p-1"
        >
          {matches.length === 0 ? (
            <p className="px-2 py-3 text-center text-xs text-muted-foreground">
              {showMachines ? "No machines or projects found" : "No projects found"}
            </p>
          ) : (
            matches.map((row, index) => {
              const title = section(row);
              const start = index === 0 || title !== section(matches[index - 1]!);
              return (
                <Fragment key={`${row.kind}:${row.id}`}>
                  {start && (filters.length > 0 || showMachines) ? (
                    <>
                      {index > 0 ? <div role="separator" className="my-1 h-px bg-border" /> : null}
                      <div className="px-2 pb-0.5 pt-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground/70">
                        {title}
                      </div>
                    </>
                  ) : null}
                  {renderRow(row, index)}
                </Fragment>
              );
            })
          )}
        </div>
        <div className="flex items-center justify-between gap-2 border-t border-border px-2 py-1.5">
          <span role="status" className="px-1 text-xs text-muted-foreground">
            {footerStatus}
          </span>
          <div className="flex shrink-0 items-center gap-1">
            {hasFilter ? (
              <button
                type="button"
                aria-label="Reset to all projects"
                onClick={resetAll}
                className="rounded-sm px-1 py-0.5 text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              >
                Reset
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => handleOpenChange(false)}
              className="rounded-sm px-1 py-0.5 text-xs font-medium hover:bg-state-hover focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            >
              Done
            </button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
