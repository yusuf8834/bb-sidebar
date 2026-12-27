import { isActiveSortMode } from "../inbox-layout";
import type { ActiveView } from "../inbox-layout";
import type { ShelfExpansionState } from "../ThreadInboxView";
import { MAX_CHILD_EXPANSION, pruneChildExpansion } from "./safe-storage";
import { readStorageRaw } from "./storage-codec";
import { STORAGE_KEYS } from "./storage-keys";
import type { PreferenceCodec } from "./use-persisted-preference";

function scopeIds(value: unknown): string[] | null {
  return Array.isArray(value) && value.every((id) => typeof id === "string" && id.trim().length > 0)
    ? [...new Set(value)]
    : null;
}

export const projectScopeCodec: PreferenceCodec<string[]> = {
  storage: "session",
  fallback: () => [],
  decode: (stored) => scopeIds(JSON.parse(stored ?? "null")),
  encode: JSON.stringify,
};

export interface SavedFilter {
  projects: string[];
  machines: string[];
}

export const RECENT_FILTER_LIMIT = 3;

// Compare selections as sets but keep their original order for display and restore.
export function filterKey(filter: SavedFilter) {
  return JSON.stringify([[...filter.machines].sort(), [...filter.projects].sort()]);
}

function decodeFilters(stored: string | null, limit: number) {
  const parsed: unknown = JSON.parse(stored ?? "null");
  // The first version of recent filters stored just one selection.
  const values = Array.isArray(parsed) ? parsed : [parsed];
  const filters = new Map<string, SavedFilter>();
  for (const value of values) {
    if (!value || typeof value !== "object") continue;
    const projects = scopeIds(value.projects);
    const machines = scopeIds(value.machines);
    if (!projects || !machines || !(projects.length || machines.length)) continue;
    const filter = { projects, machines };
    const key = filterKey(filter);
    if (!filters.has(key)) filters.set(key, filter);
    if (filters.size >= limit) break;
  }
  return [...filters.values()];
}

export const recentFiltersCodec: PreferenceCodec<SavedFilter[]> = {
  storage: "session",
  fallback: () => [],
  decode: (stored) => decodeFilters(stored, RECENT_FILTER_LIMIT),
  encode: JSON.stringify,
};

export const pinnedFiltersCodec: PreferenceCodec<SavedFilter[]> = {
  storage: "local",
  fallback: () => [],
  decode: (stored) => decodeFilters(stored, Infinity),
  encode: JSON.stringify,
};

export const pinnedProjectsCodec: PreferenceCodec<string[]> = {
  ...projectScopeCodec,
  storage: "local",
};

export const machineScopeCodec: PreferenceCodec<string[]> = {
  ...projectScopeCodec,
};

export const pinnedMachinesCodec: PreferenceCodec<string[]> = {
  ...projectScopeCodec,
  storage: "local",
};

export const projectOrderCodec: PreferenceCodec<string[]> = {
  ...projectScopeCodec,
  storage: "local",
};

export const environmentGroupingCodec: PreferenceCodec<boolean> = {
  fallback: () => false,
  decode: (stored) => (stored === "true" ? true : stored === "false" ? false : null),
  encode: String,
};

export const singleThreadProjectGroupingCodec: PreferenceCodec<boolean> = {
  ...environmentGroupingCodec,
  fallback: () => true,
};

export const projectCollapseCodec: PreferenceCodec<Set<string>> = {
  fallback: () => new Set(),
  decode: (stored) => {
    if (!stored) return null;
    const parsed: unknown = JSON.parse(stored);
    return Array.isArray(parsed) ? new Set(parsed.filter((value): value is string => typeof value === "string")) : null;
  },
  encode: (value) => JSON.stringify([...value]),
};

export const childExpansionCodec: PreferenceCodec<Set<string>> = {
  ...projectCollapseCodec,
  decode: (stored) => {
    if (!stored) return null;
    const parsed: unknown = JSON.parse(stored);
    if (!Array.isArray(parsed)) return null;
    const ids = parsed.filter((value): value is string => typeof value === "string");
    // Trim before deduplication, matching the older stored-array reader.
    return new Set(ids.length > MAX_CHILD_EXPANSION ? ids.slice(-MAX_CHILD_EXPANSION) : ids);
  },
  prune: (value) => new Set(pruneChildExpansion([...value])),
};

const DEFAULT_SHELF_EXPANSION: ShelfExpansionState = {
  active: true,
  pinned: true,
  working: true,
  inactive: false,
  parked: false,
  snoozed: false,
  settled: false,
};
export const shelfExpansionCodec: PreferenceCodec<ShelfExpansionState> = {
  fallback: () => DEFAULT_SHELF_EXPANSION,
  decode: (stored) => {
    if (!stored) return null;
    const parsed = JSON.parse(stored) as Partial<ShelfExpansionState>;
    return {
      // Older shapes did not include independently collapsible Active or Pinned.
      active: parsed.active !== false,
      pinned: parsed.pinned !== false,
      working: parsed.working !== false,
      inactive: parsed.inactive === true,
      parked: parsed.parked === true,
      snoozed: parsed.snoozed === true,
      settled: parsed.settled === true,
    };
  },
  encode: JSON.stringify,
};

// Keep the original values for flat lists and manually ordered projects.
// A single preference restores both choices together on reload.
export const activeViewCodec: PreferenceCodec<ActiveView> = {
  fallback: () => ({ mode: "manual", groupByProject: false }),
  decode: (stored) => {
    if (stored === "project") return { mode: "manual", groupByProject: true };
    if (stored && isActiveSortMode(stored)) return { mode: stored, groupByProject: false };
    if (stored?.startsWith("project:")) {
      const mode = stored.slice("project:".length);
      if (isActiveSortMode(mode)) return { mode, groupByProject: true };
    }
    // Read-only migration from the original project grouping preference.
    return { mode: "manual", groupByProject: readStorageRaw(STORAGE_KEYS.activeGrouping.key) === "true" };
  },
  encode: ({ mode, groupByProject }) => {
    if (!groupByProject) return mode;
    return mode === "manual" ? "project" : `project:${mode}`;
  },
};
