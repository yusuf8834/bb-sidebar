import { useMemo } from "react";
import {
  filterKey,
  pinnedFiltersCodec,
  RECENT_FILTER_LIMIT,
  recentFiltersCodec,
  type SavedFilter,
} from "./lib/inbox-preference-codecs";
import { STORAGE_KEYS } from "./lib/storage-keys";
import { usePersistedPreference } from "./lib/use-persisted-preference";

export interface FilterRow {
  kind: "restore";
  id: string;
  name: string;
  filter: SavedFilter;
  pinned: boolean;
}

type Option = { id: string; name: string };

function prepend(filter: SavedFilter, recent: SavedFilter[]) {
  const id = filterKey(filter);
  return [filter, ...recent.filter((item) => filterKey(item) !== id)].slice(0, RECENT_FILTER_LIMIT);
}

export function useFilterHistory(machines: readonly Option[], projects: readonly Option[]) {
  const [recent, setRecent] = usePersistedPreference(STORAGE_KEYS.recentFilters.key, recentFiltersCodec);
  const [pins, setPins] = usePersistedPreference(STORAGE_KEYS.pinnedFilters.key, pinnedFiltersCodec);
  const pinnedIds = useMemo(() => new Set(pins.map(filterKey)), [pins]);

  const rows = useMemo(() => {
    const result: FilterRow[] = [];
    for (const filter of [...pins, ...recent.filter((item) => !pinnedIds.has(filterKey(item)))]) {
      const names = [
        ...filter.machines.map((id) => machines.find((machine) => machine.id === id)?.name),
        ...filter.projects.map((id) => projects.find((project) => project.id === id)?.name),
      ];
      // A partial restore could silently widen the filter. Wait for every ID to be available.
      if (names.includes(undefined)) continue;
      const id = filterKey(filter);
      result.push({ kind: "restore", id, name: names.join(" · "), filter, pinned: pinnedIds.has(id) });
    }
    return result;
  }, [pins, recent, pinnedIds, machines, projects]);

  function remember(filter: SavedFilter) {
    if (!pinnedIds.has(filterKey(filter))) setRecent((current) => prepend(filter, current));
  }

  function togglePin({ id, pinned, filter }: FilterRow) {
    if (pinned) {
      setPins((current) => current.filter((item) => filterKey(item) !== id));
      setRecent((current) => prepend(filter, current));
    } else {
      setPins((current) => [filter, ...current]);
      setRecent((current) => current.filter((item) => filterKey(item) !== id));
    }
  }

  return { rows, remember, togglePin };
}
