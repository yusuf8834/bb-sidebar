import { createContext, useContext, useMemo, type CSSProperties, type ReactNode } from "react";
import { useSidebarRead } from "./bb-sdk";
import { Icon } from "./components/Icon";
import { cn } from "./lib/utils";
import { machineColorStyle } from "./machine-appearance";
import {
  automaticMachineColor,
  automaticMachineIcon,
  machineAppearancesById,
  type MachineAppearanceOverride,
  type MachineIconName,
  type ResolvedMachineAppearance,
} from "./machine-appearance-values";

const NO_OVERRIDES: Record<string, MachineAppearanceOverride> = {};

/** Saved per-machine icon and color overrides. Automatic values stand in until loaded. */
export function useMachineAppearanceOverrides(enabled = true) {
  const { data, refresh } = useSidebarRead("getMachineAppearances", { enabled });
  return { overrides: data?.machines ?? NO_OVERRIDES, reload: refresh };
}

interface MachineAppearanceContextValue {
  enabled: boolean;
  backgroundEnabled: boolean;
  showMachineName: boolean;
  appearances: ReadonlyMap<string, ResolvedMachineAppearance>;
}

const MachineAppearanceContext = createContext<MachineAppearanceContextValue | null>(null);

export function MachineAppearanceProvider({
  enabled,
  backgroundEnabled,
  showMachineName,
  hostIds,
  children,
}: {
  enabled: boolean;
  backgroundEnabled: boolean;
  showMachineName: boolean;
  hostIds: readonly string[];
  children: ReactNode;
}) {
  const { overrides } = useMachineAppearanceOverrides(enabled);
  const value = useMemo<MachineAppearanceContextValue>(
    () => ({
      enabled,
      backgroundEnabled: enabled && backgroundEnabled,
      showMachineName,
      appearances: enabled ? machineAppearancesById(hostIds, overrides) : new Map(),
    }),
    [enabled, backgroundEnabled, showMachineName, hostIds, overrides],
  );
  return <MachineAppearanceContext.Provider value={value}>{children}</MachineAppearanceContext.Provider>;
}

interface ResolvedHostDisplay {
  icon: MachineIconName;
  color: string;
  style: CSSProperties;
  backgroundEnabled: boolean;
  showMachineName: boolean;
}

export function useMachineAppearance(hostId: string | undefined): ResolvedHostDisplay | null {
  const context = useContext(MachineAppearanceContext);
  if (!context || !context.enabled || !hostId) return null;
  const resolved = context.appearances.get(hostId) ?? {
    color: automaticMachineColor(hostId),
    icon: automaticMachineIcon(hostId),
  };
  return {
    icon: resolved.icon,
    color: resolved.color,
    style: machineColorStyle(resolved.color),
    backgroundEnabled: context.backgroundEnabled,
    showMachineName: context.showMachineName,
  };
}

function useShowMachineName(): boolean {
  return useContext(MachineAppearanceContext)?.showMachineName ?? false;
}

/** Card background style and marker class when machine card tinting is active. */
export function useMachineCardProps(hostId: string | undefined): {
  style?: CSSProperties;
  className?: string;
} {
  const appearance = useMachineAppearance(hostId);
  if (!appearance?.backgroundEnabled) return {};
  return {
    style: appearance.style,
    className: "bb-sidebar-machine-card",
  };
}

/**
 * Renders the machine icon (and optional machine name) on a thread card.
 * Respects per-machine icon/color overrides and the `showMachineName` setting.
 */
export function MachineBadge({ host, compact = false }: { host: { id: string; name: string }; compact?: boolean }) {
  const appearance = useMachineAppearance(host.id);
  const showName = useShowMachineName() && !compact;
  const iconName: MachineIconName = appearance?.icon ?? "Computer";

  if (!appearance) {
    return (
      <span
        className={cn(
          "inline-flex shrink-0 items-center gap-1 text-muted-foreground/70",
          showName && "max-w-28 truncate",
        )}
        title={`Machine: ${host.name}`}
      >
        <Icon
          name="Computer"
          aria-label={`Machine: ${host.name}`}
          className="size-3 shrink-0 text-muted-foreground/60"
        />
        {showName ? <span className="truncate text-[10px] leading-none">{host.name}</span> : null}
      </span>
    );
  }

  return (
    <span
      style={appearance.style}
      title={`Machine: ${host.name}`}
      data-machine-badge={host.id}
      className={cn(
        "bb-sidebar-machine-fg inline-flex shrink-0 items-center gap-1",
        showName && "bb-sidebar-machine-pill max-w-28 rounded px-1 py-0.5",
      )}
    >
      <Icon name={iconName} aria-label={`Machine: ${host.name}`} className="size-3 shrink-0" />
      {showName ? <span className="truncate text-[10px] font-medium leading-none">{host.name}</span> : null}
    </span>
  );
}
