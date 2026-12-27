import { useId, useRef, useState } from "react";
import { ACTIVE_SORT_MODES, type ActiveSortMode, type ActiveView } from "./inbox-layout";
import { Icon } from "./components/Icon";
import { Popover, PopoverContent, PopoverTrigger } from "./components/Popover";
import { cn } from "./lib/utils";

const SORT_LABELS: Record<ActiveSortMode, string> = {
  manual: "Manual order",
  activity: "Recent activity",
  waiting: "Waiting longest",
  created: "Date created",
  status: "Last status change",
};

export function ActiveSortPicker({
  view,
  onViewChange,
  groupEnvironments,
  onGroupEnvironmentsChange,
  groupSingleThreadProjects,
  onGroupSingleThreadProjectsChange,
}: {
  view: ActiveView;
  onViewChange: (view: ActiveView) => void;
  groupEnvironments: boolean;
  onGroupEnvironmentsChange: (enabled: boolean) => void;
  groupSingleThreadProjects: boolean;
  onGroupSingleThreadProjectsChange: (enabled: boolean) => void;
}) {
  const { mode, groupByProject } = view;
  const label = `Sort active threads: ${SORT_LABELS[mode]}${groupByProject ? ", grouped by project" : ""}`;
  const heading = groupByProject ? "Sort within projects" : "Sort threads";
  const [open, setOpen] = useState(false);
  const groupName = useId();
  const contentRef = useRef<HTMLDivElement>(null);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={label}
          title={label}
          onKeyDown={(event) => {
            if (!open && ["Enter", " ", "ArrowDown", "ArrowUp"].includes(event.key)) {
              event.preventDefault();
              setOpen(true);
            }
          }}
          className={cn(
            "absolute bottom-1 right-[1.875rem] z-10 flex size-4 items-center justify-between rounded-md border-0 bg-transparent p-0 text-muted-foreground/40 shadow-none transition-colors duration-150 hover:bg-sidebar-accent hover:text-muted-foreground hover:duration-0 focus:outline-none focus:ring-0 focus-visible:ring-1 focus-visible:ring-ring",
            (groupByProject || mode !== "manual") && "bg-sidebar-accent/60 text-muted-foreground/80",
          )}
        >
          <Icon name="ArrowUpDown" className="size-3" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        ref={contentRef}
        align="end"
        aria-label="Sort active threads"
        className="w-60 max-w-[calc(100vw-1rem)] overflow-y-auto max-h-[var(--radix-popover-content-available-height)] p-1"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          contentRef.current?.querySelector<HTMLInputElement>('input[type="radio"]:checked')?.focus();
        }}
      >
        <div className="px-2 pb-1 pt-1.5 text-2xs font-medium text-muted-foreground">{heading}</div>
        <div role="radiogroup" aria-label={heading}>
          {ACTIVE_SORT_MODES.map((value) => (
            <label key={value} className="block cursor-default">
              <input
                type="radio"
                name={groupName}
                value={value}
                checked={mode === value}
                className="peer sr-only"
                onChange={() => onViewChange({ ...view, mode: value })}
                onClick={(event) => {
                  if (event.detail > 0) setOpen(false);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    setOpen(false);
                  }
                }}
              />
              <span className="flex items-center justify-between gap-4 rounded-sm px-2 py-1.5 text-xs hover:bg-state-hover peer-focus-visible:bg-state-hover">
                {SORT_LABELS[value]}
                <OptionCheck checked={mode === value} />
              </span>
            </label>
          ))}
        </div>
        <div className="mt-1 border-t border-border pt-1">
          <GroupingOption
            label="Group by project"
            checked={groupByProject}
            onChange={(checked) => onViewChange({ ...view, groupByProject: checked })}
          />
          {groupByProject && (
            <div className="pl-3">
              <GroupingOption
                label="Group single-thread projects"
                checked={groupSingleThreadProjects}
                onChange={onGroupSingleThreadProjectsChange}
              />
              <GroupingOption
                label="Group by worktree"
                checked={groupEnvironments}
                onChange={onGroupEnvironmentsChange}
              />
            </div>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function GroupingOption({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (enabled: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between gap-2 rounded-sm px-2 py-1.5 text-left text-xs hover:bg-state-hover focus-visible:bg-state-hover focus-visible:outline-none"
    >
      {label}
      <OptionCheck checked={checked} />
    </button>
  );
}

function OptionCheck({ checked }: { checked: boolean }) {
  return (
    <span className="flex size-3.5 shrink-0 items-center justify-center">
      {checked ? <Icon name="Check" className="size-4" aria-hidden /> : null}
    </span>
  );
}
