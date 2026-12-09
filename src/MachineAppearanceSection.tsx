import { useMemo, useState } from "react";
import { useRpc } from "@get-bb/plugin-sdk/app";
import { useSidebarRead } from "./bb-sdk";
import { Icon } from "./components/Icon";
import { errorDetail, toast } from "./lib/toast";
import { cn } from "./lib/utils";
import type { bbSidebarRpcContract } from "./contract";
import { useMachineAppearanceOverrides } from "./MachineAppearance";
import { machineColorStyle } from "./machine-appearance";
import {
  automaticMachineColor,
  automaticMachineIcon,
  MACHINE_COLOR_SWATCHES,
  MACHINE_ICON_LABELS,
  MACHINE_ICON_NAMES,
  machineAppearancesById,
  type MachineIconName,
} from "./machine-appearance-values";
import {
  SettingsGroup,
  SettingsSection,
  SwitchRow,
  secondaryButtonClass,
  type SettingsDraftSectionProps,
} from "./settings-ui";

function MachineCustomizationList() {
  const rpc = useRpc<typeof bbSidebarRpcContract>();
  const { data: machinesData, error: machinesError } = useSidebarRead("listMachines");
  const { overrides, reload } = useMachineAppearanceOverrides();
  const [expandedHostId, setExpandedHostId] = useState<string | null>(null);
  const [savingHostId, setSavingHostId] = useState<string | null>(null);

  const hosts = machinesData?.hosts ?? [];
  const hostIds = useMemo(() => hosts.map((host) => host.id), [hosts]);
  const resolved = useMemo(() => machineAppearancesById(hostIds, overrides), [hostIds, overrides]);

  const save = async (hostId: string, color: string | null, icon: MachineIconName | null, message: string) => {
    if (savingHostId) return;
    setSavingHostId(hostId);
    try {
      await rpc.call("setMachineAppearance", { hostId, color, icon });
      await reload();
      toast.success(message);
    } catch (error) {
      toast.error("Could not save machine appearance", { description: errorDetail(error) });
    } finally {
      setSavingHostId(null);
    }
  };

  if (machinesError) {
    return <p className="px-4 py-3 text-sm text-muted-foreground">Could not load machines.</p>;
  }
  if (!machinesData) {
    return <p className="px-4 py-3 text-sm text-muted-foreground">Loading machines...</p>;
  }
  if (hosts.length === 0) {
    return <p className="px-4 py-3 text-sm text-muted-foreground">No machines are connected to this server.</p>;
  }

  return (
    <div className="divide-y divide-border/70">
      {hosts.map((host) => {
        const override = overrides[host.id];
        const current = resolved.get(host.id) ?? {
          color: automaticMachineColor(host.id),
          icon: automaticMachineIcon(host.id),
        };
        const style = machineColorStyle(current.color);
        const isOpen = expandedHostId === host.id;
        const isSaving = savingHostId === host.id;
        const isCustomized = Boolean(override?.color || override?.icon);

        return (
          <div key={host.id} className="px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <span
                  style={style}
                  className="bb-sidebar-machine-pill inline-flex items-center gap-1.5 rounded-md border border-border/50 px-2 py-1"
                >
                  <span className="bb-sidebar-machine-fg inline-flex items-center gap-1.5">
                    <Icon name={current.icon} aria-hidden className="size-3.5 shrink-0" />
                    <span className="truncate text-xs font-medium">{host.name}</span>
                  </span>
                </span>
                {!isCustomized ? <span className="text-xs text-muted-foreground">Automatic</span> : null}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="color"
                  aria-label={`Color for ${host.name}`}
                  value={current.color}
                  disabled={isSaving}
                  onChange={(event) => {
                    const nextColor = event.target.value;
                    void save(host.id, nextColor, override?.icon ?? null, `Saved color for ${host.name}`);
                  }}
                  className="h-8 w-10 cursor-pointer rounded border border-border bg-background p-0.5 disabled:cursor-wait"
                />
                <button
                  type="button"
                  aria-expanded={isOpen}
                  aria-label={`${isOpen ? "Close" : "Choose"} icon and color for ${host.name}`}
                  className={secondaryButtonClass}
                  onClick={() => setExpandedHostId(isOpen ? null : host.id)}
                >
                  {isOpen ? "Done" : "Icon & color"}
                </button>
                {isCustomized ? (
                  <button
                    type="button"
                    disabled={isSaving}
                    className={secondaryButtonClass}
                    onClick={() => void save(host.id, null, null, `Reset ${host.name} to automatic`)}
                  >
                    Reset
                  </button>
                ) : null}
              </div>
            </div>

            {isOpen ? (
              <div className="mt-3 space-y-3 border-t border-border/60 pt-3">
                <div>
                  <div className="mb-1.5 text-xs font-medium text-muted-foreground">Quick colors</div>
                  <div
                    className="flex flex-wrap items-center gap-1.5"
                    role="group"
                    aria-label={`Preset colors for ${host.name}`}
                  >
                    {MACHINE_COLOR_SWATCHES.map((swatch) => {
                      const selected = current.color.toLowerCase() === swatch.toLowerCase();
                      return (
                        <button
                          key={swatch}
                          type="button"
                          disabled={isSaving}
                          aria-label={`Use color ${swatch} for ${host.name}`}
                          aria-pressed={selected}
                          style={{ backgroundColor: swatch }}
                          onClick={() =>
                            void save(host.id, swatch, override?.icon ?? null, `Saved color for ${host.name}`)
                          }
                          className={cn(
                            "size-5 cursor-pointer rounded-full border border-border/80 transition-transform hover:scale-110 disabled:cursor-wait",
                            selected && "ring-2 ring-foreground ring-offset-2 ring-offset-background",
                          )}
                        />
                      );
                    })}
                  </div>
                </div>
                <div>
                  <div className="mb-1.5 text-xs font-medium text-muted-foreground">Icon</div>
                  <div
                    className="grid grid-cols-8 gap-1 sm:grid-cols-10"
                    role="group"
                    aria-label={`Icons for ${host.name}`}
                  >
                    {MACHINE_ICON_NAMES.map((iconName) => {
                      const selected = current.icon === iconName;
                      return (
                        <button
                          key={iconName}
                          type="button"
                          disabled={isSaving}
                          title={MACHINE_ICON_LABELS[iconName]}
                          aria-label={`${MACHINE_ICON_LABELS[iconName]} icon for ${host.name}`}
                          aria-pressed={selected}
                          style={style}
                          onClick={() =>
                            void save(host.id, override?.color ?? null, iconName, `Saved icon for ${host.name}`)
                          }
                          className={cn(
                            "bb-sidebar-machine-fg flex size-8 cursor-pointer items-center justify-center rounded-md border border-transparent transition-colors hover:bg-sidebar-accent disabled:cursor-wait",
                            selected && "border-foreground/40 bg-sidebar-accent",
                          )}
                        >
                          <Icon name={iconName} aria-hidden className="size-4" />
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

export function MachineAppearanceSection({ draft, update, status }: SettingsDraftSectionProps) {
  return (
    <SettingsSection title="Machine appearance" status={status}>
      <SwitchRow
        title="Machine icons & colors"
        description="Assign a distinct icon and color to each machine for pills, filter tabs, and icons."
        checked={draft.machineAppearanceEnabled}
        onChange={(checked) => update("machineAppearanceEnabled", checked)}
      >
        {draft.machineAppearanceEnabled ? (
          <div className="border-l-2 border-border">
            <SwitchRow
              title="Tint card backgrounds"
              description="Also tint each thread card's entire background with its machine's color in light and dark mode."
              checked={draft.machineBackgroundEnabled}
              onChange={(checked) => update("machineBackgroundEnabled", checked)}
            />
          </div>
        ) : null}
      </SwitchRow>
      <SwitchRow
        title="Show machine name on cards"
        description="Display the machine's name beside its icon in a colored pill on thread cards."
        checked={draft.showMachineName}
        onChange={(checked) => update("showMachineName", checked)}
      />
      <SettingsGroup title="Customize machines">
        <MachineCustomizationList />
      </SettingsGroup>
    </SettingsSection>
  );
}
