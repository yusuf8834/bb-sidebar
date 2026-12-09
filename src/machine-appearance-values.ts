/**
 * Shared machine icon catalog, deterministic defaults, and appearance types.
 * Zero React/DOM/Node dependencies so both server and browser can import it.
 */

export const MACHINE_ICON_NAMES = [
  "Computer",
  "Laptop",
  "Server",
  "CloudServer",
  "Cpu",
  "Database",
  "Terminal",
  "HardDrive",
  "Chip",
  "Router",
  "Satellite",
  "Globe",
  "Home",
  "Building",
  "Kitchen",
  "Coffee",
  "Rocket",
  "Airplane",
  "Car",
  "Ship",
  "Smartphone",
  "Tablet",
  "Tv",
  "GameController",
  "Robot",
  "Flash",
  "Fire",
  "Star",
  "Cube",
  "Crown",
  "Shield",
  "Anchor",
  "Tree",
  "Sun",
  "Moon",
  "Bug",
  "Cat",
  "Bird",
] as const;

export type MachineIconName = (typeof MACHINE_ICON_NAMES)[number];

export const MACHINE_ICON_LABELS: Record<MachineIconName, string> = {
  Computer: "Desktop",
  Laptop: "Laptop",
  Server: "Server",
  CloudServer: "Cloud server",
  Cpu: "CPU",
  Database: "Database",
  Terminal: "Terminal",
  HardDrive: "Hard drive",
  Chip: "Chip",
  Router: "Router",
  Satellite: "Satellite",
  Globe: "Globe",
  Home: "Home",
  Building: "Office",
  Kitchen: "Kitchen",
  Coffee: "Coffee",
  Rocket: "Rocket",
  Airplane: "Airplane",
  Car: "Car",
  Ship: "Ship",
  Smartphone: "Phone",
  Tablet: "Tablet",
  Tv: "Display",
  GameController: "Gamepad",
  Robot: "Robot",
  Flash: "Bolt",
  Fire: "Flame",
  Star: "Star",
  Cube: "Cube",
  Crown: "Crown",
  Shield: "Shield",
  Anchor: "Anchor",
  Tree: "Tree",
  Sun: "Sun",
  Moon: "Moon",
  Bug: "Bug",
  Cat: "Cat",
  Bird: "Bird",
};

/** Curated distinct hues for automatic per-machine colors (spread around the wheel). */
export const MACHINE_COLOR_SWATCHES = [
  "#3b82f6", // blue
  "#10b981", // emerald
  "#f59e0b", // amber
  "#8b5cf6", // violet
  "#ec4899", // pink
  "#06b6d4", // cyan
  "#f97316", // orange
  "#84cc16", // lime
  "#6366f1", // indigo
  "#ef4444", // red
  "#14b8a6", // teal
  "#a855f7", // purple
] as const;

/** Default icons rotated across machines when no custom icon is picked. */
const AUTO_MACHINE_ICONS: readonly MachineIconName[] = [
  "Computer",
  "Server",
  "Laptop",
  "CloudServer",
  "Cpu",
  "Terminal",
  "HardDrive",
  "Router",
  "Rocket",
  "Home",
  "Globe",
  "Database",
];

export interface MachineAppearanceOverride {
  color: string | null;
  icon: MachineIconName | null;
}

export interface ResolvedMachineAppearance {
  color: string;
  icon: MachineIconName;
}

function hashId(id: string): number {
  let hash = 2166136261;
  for (const char of id) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return hash >>> 0;
}

export function isMachineIconName(value: unknown): value is MachineIconName {
  return typeof value === "string" && (MACHINE_ICON_NAMES as readonly string[]).includes(value);
}

/** Stable automatic color derived from a machine's host id. */
export function automaticMachineColor(hostId: string, attempt = 0): string {
  const index = (hashId(hostId) + attempt * 5) % MACHINE_COLOR_SWATCHES.length;
  return MACHINE_COLOR_SWATCHES[index]!;
}

/** Stable automatic icon derived from a machine's host id. */
export function automaticMachineIcon(hostId: string, attempt = 0): MachineIconName {
  const index = ((hashId(hostId) >>> 4) + attempt) % AUTO_MACHINE_ICONS.length;
  return AUTO_MACHINE_ICONS[index]!;
}

/**
 * Resolve every known machine to a concrete icon and color, avoiding automatic
 * color and icon collisions across machines when possible.
 */
export function machineAppearancesById(
  hostIds: readonly string[],
  overrides: Readonly<Record<string, MachineAppearanceOverride>>,
): ReadonlyMap<string, ResolvedMachineAppearance> {
  const uniqueIds = [...new Set(hostIds)].sort();
  const usedColors = new Set(
    uniqueIds.flatMap((id) => (overrides[id]?.color ? [overrides[id]!.color!.toLowerCase()] : [])),
  );
  const usedIcons = new Set<MachineIconName>(
    uniqueIds.flatMap((id) => (overrides[id]?.icon ? [overrides[id]!.icon!] : [])),
  );

  const result = new Map<string, ResolvedMachineAppearance>();
  for (const id of uniqueIds) {
    const override = overrides[id];

    let color = override?.color ?? null;
    if (!color) {
      let attempt = 0;
      color = automaticMachineColor(id, 0);
      while (usedColors.has(color.toLowerCase()) && attempt < MACHINE_COLOR_SWATCHES.length) {
        color = automaticMachineColor(id, ++attempt);
      }
      usedColors.add(color.toLowerCase());
    }

    let icon = override?.icon ?? null;
    if (!icon) {
      let attempt = 0;
      icon = automaticMachineIcon(id, 0);
      while (usedIcons.has(icon) && attempt < AUTO_MACHINE_ICONS.length) {
        icon = automaticMachineIcon(id, ++attempt);
      }
      usedIcons.add(icon);
    }

    result.set(id, { color, icon });
  }
  return result;
}
