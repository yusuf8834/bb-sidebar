import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "./components/Icon";
import { Popover, PopoverContent, PopoverTrigger } from "./components/Popover";
import { cn } from "./lib/utils";
import { useMachineAppearance } from "./MachineAppearance";
import type { SidebarMachineOption } from "./useMachineScope";

const ALL_TAB_ESTIMATE_PX = 52;
const MORE_TAB_ESTIMATE_PX = 46;
const TAB_GAP_PX = 2;
const DEFAULT_MAX_VISIBLE = 3;

function estimateTabWidth(name: string): number {
  return Math.min(128, Math.max(58, 32 + name.length * 6.8));
}

function partitionMachines(
  machines: readonly SidebarMachineOption[],
  activeId: string | null,
  containerWidth: number,
): { visible: readonly SidebarMachineOption[]; overflow: readonly SidebarMachineOption[] } {
  if (machines.length === 0) return { visible: [], overflow: [] };

  let visible: SidebarMachineOption[];
  let overflow: SidebarMachineOption[];

  if (containerWidth <= 0) {
    if (machines.length <= DEFAULT_MAX_VISIBLE) return { visible: machines, overflow: [] };
    visible = machines.slice(0, DEFAULT_MAX_VISIBLE - 1);
    overflow = machines.slice(DEFAULT_MAX_VISIBLE - 1);
  } else {
    // First check if every machine fits without needing a "+N" button.
    let total = ALL_TAB_ESTIMATE_PX;
    for (const machine of machines) total += TAB_GAP_PX + estimateTabWidth(machine.name);
    if (total <= containerWidth) return { visible: machines, overflow: [] };

    // Otherwise reserve space for the trailing "+N" pill and pack as many as fit in stable order.
    const budget = containerWidth - ALL_TAB_ESTIMATE_PX - TAB_GAP_PX - MORE_TAB_ESTIMATE_PX;
    visible = [];
    let used = 0;
    for (const machine of machines) {
      const width = TAB_GAP_PX + estimateTabWidth(machine.name);
      if (visible.length > 0 && used + width > budget) break;
      visible.push(machine);
      used += width;
    }
    overflow = machines.slice(visible.length);
  }

  // Never move tabs that are already visible. Only if the selected machine is
  // in overflow, swap it into the last visible slot so earlier tabs stay put.
  if (activeId && overflow.some((m) => m.id === activeId)) {
    const active = overflow.find((m) => m.id === activeId)!;
    const displaced = visible[visible.length - 1];
    const nextVisible = [...visible.slice(0, -1), active];
    const nextOverflow = [...(displaced ? [displaced] : []), ...overflow.filter((m) => m.id !== activeId)];
    return { visible: nextVisible, overflow: nextOverflow };
  }

  return { visible, overflow };
}

function MachineTab({
  machine,
  active,
  onSelect,
}: {
  machine: SidebarMachineOption;
  active: boolean;
  onSelect: () => void;
}) {
  const appearance = useMachineAppearance(machine.id);
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      data-active={active ? "" : undefined}
      style={appearance?.style}
      title={`${machine.name} (${machine.count})`}
      onClick={onSelect}
      className={cn(
        "bb-sidebar-machine-tab inline-flex h-6 max-w-32 shrink-0 cursor-pointer items-center gap-1 rounded-md border border-transparent px-1.5 text-[11px] font-medium outline-none transition-colors duration-150 focus-visible:ring-1 focus-visible:ring-ring",
        active
          ? appearance
            ? "bb-sidebar-machine-fg"
            : "border-border/70 bg-background text-foreground"
          : "text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground",
      )}
    >
      <span className={cn("inline-flex shrink-0", appearance && "bb-sidebar-machine-fg")}>
        <Icon name={appearance?.icon ?? "Computer"} aria-hidden className="size-3 shrink-0" />
      </span>
      <span className="truncate">{machine.name}</span>
    </button>
  );
}

function OverflowMachineItem({
  machine,
  active,
  onSelect,
}: {
  machine: SidebarMachineOption;
  active: boolean;
  onSelect: () => void;
}) {
  const appearance = useMachineAppearance(machine.id);
  return (
    <button
      type="button"
      role="option"
      aria-selected={active}
      onClick={onSelect}
      className={cn(
        "flex w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors hover:bg-accent hover:text-accent-foreground",
        active && "bg-accent/60 font-medium",
      )}
    >
      <span className="inline-flex min-w-0 items-center gap-1.5">
        <span style={appearance?.style} className={cn("inline-flex shrink-0", appearance && "bb-sidebar-machine-fg")}>
          <Icon name={appearance?.icon ?? "Computer"} aria-hidden className="size-3 shrink-0" />
        </span>
        <span className="truncate">{machine.name}</span>
      </span>
      <span className="flex shrink-0 items-center gap-1.5 text-muted-foreground">
        <span className="tabular-nums text-[10px]">{machine.count}</span>
        {active ? <Icon name="Check" aria-hidden className="size-3 text-foreground" /> : null}
      </span>
    </button>
  );
}

/**
 * Single-row Priority+ machine filter tab bar. Hidden when fewer than two
 * machines have threads; overflows gracefully into a trailing "+N" popover
 * as the number of machines grows or the sidebar narrows.
 */
export function MachineScopeSelect({
  scope,
  machines,
  onResetScope,
  onSelectMachine,
}: {
  scope: readonly string[];
  machines: readonly SidebarMachineOption[];
  onResetScope: () => void;
  onSelectMachine: (id: string) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState(0);
  const [moreOpen, setMoreOpen] = useState(false);

  useEffect(() => {
    const node = containerRef.current;
    if (!node) return;
    const update = () => setContainerWidth(node.clientWidth);
    update();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, [machines.length]);

  const activeId = scope[0] ?? null;
  const { visible, overflow } = useMemo(
    () => partitionMachines(machines, activeId, containerWidth),
    [machines, activeId, containerWidth],
  );

  if (machines.length < 2) return null;

  return (
    <div className="pt-1">
      <div
        ref={containerRef}
        role="tablist"
        aria-label="Filter by machine"
        className="bb-sidebar-machine-tray flex min-w-0 items-center gap-0.5 rounded-lg border border-border/60 p-0.5"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeId === null}
          data-active={activeId === null ? "" : undefined}
          onClick={onResetScope}
          className={cn(
            "bb-sidebar-machine-all inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-md border border-transparent px-1.5 text-[11px] font-medium outline-none transition-colors duration-150 focus-visible:ring-1 focus-visible:ring-ring",
            activeId === null
              ? "text-foreground"
              : "text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground",
          )}
        >
          <Icon name="LayoutGrid" aria-hidden className="size-3 shrink-0 opacity-80" />
          <span>All</span>
        </button>
        {visible.map((machine) => (
          <MachineTab
            key={machine.id}
            machine={machine}
            active={activeId === machine.id}
            onSelect={() => {
              if (activeId === machine.id) onResetScope();
              else onSelectMachine(machine.id);
            }}
          />
        ))}
        {overflow.length > 0 ? (
          <Popover open={moreOpen} onOpenChange={setMoreOpen}>
            <PopoverTrigger asChild>
              <button
                type="button"
                aria-haspopup="listbox"
                aria-expanded={moreOpen}
                aria-label={`Show ${overflow.length} more machines`}
                className="ml-auto inline-flex h-6 shrink-0 cursor-pointer items-center gap-0.5 rounded-md border border-transparent px-1.5 text-[11px] font-medium text-muted-foreground outline-none transition-colors hover:bg-sidebar-accent/60 hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
              >
                <span>+{overflow.length}</span>
                <Icon name="ChevronDown" aria-hidden className="size-3 opacity-70" />
              </button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-48 p-1">
              <div role="listbox" aria-label="More machines" className="flex max-h-60 flex-col gap-0.5 overflow-y-auto">
                {overflow.map((machine) => (
                  <OverflowMachineItem
                    key={machine.id}
                    machine={machine}
                    active={activeId === machine.id}
                    onSelect={() => {
                      onSelectMachine(machine.id);
                      setMoreOpen(false);
                    }}
                  />
                ))}
              </div>
            </PopoverContent>
          </Popover>
        ) : null}
      </div>
    </div>
  );
}
