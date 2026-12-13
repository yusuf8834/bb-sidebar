import { useCallback, useEffect, useMemo } from "react";
import type { PluginSidebarThread } from "@get-bb/plugin-sdk/app";
import type { useSidebarThreads } from "./bb-sdk";
import { hideChildrenOfVisibleParents, reconcileMachineScope, visibleInboxThreads } from "./inbox";
import { machineScopeCodec, pinnedMachinesCodec } from "./lib/inbox-preference-codecs";
import { STORAGE_KEYS } from "./lib/storage-keys";
import { usePersistedPreference } from "./lib/use-persisted-preference";
import { movePinnedId } from "./pinned-order";
import { usePortLinkHost } from "./PortLinkSettings";

export interface SidebarMachineOption {
  id: string;
  name: string;
  icon: string | null;
  count: number;
}

/**
 * Live-thread machines, session-scoped machine filter, and device-pinned machine
 * shortcuts. Skips settled threads and stays empty until lifecycle rows load.
 */
export function useMachineScope({
  threads,
  settledThreadIds,
  status,
}: {
  threads: readonly PluginSidebarThread[];
  settledThreadIds: ReadonlySet<string> | null;
  status: ReturnType<typeof useSidebarThreads>["status"];
}) {
  const [machineScope, setMachineScope] = usePersistedPreference(STORAGE_KEYS.machineScope.key, machineScopeCodec);
  const [pinnedMachines, setPinnedMachines] = usePersistedPreference(
    STORAGE_KEYS.pinnedMachines.key,
    pinnedMachinesCodec,
  );
  const currentDeviceHostId = usePortLinkHost();

  const machines = useMemo<SidebarMachineOption[]>(() => {
    if (settledThreadIds === null) return [];
    const live = hideChildrenOfVisibleParents(
      visibleInboxThreads(threads).filter((thread) => !settledThreadIds.has(thread.id)),
    );
    const byId = new Map<string, SidebarMachineOption>();
    for (const thread of live) {
      if (!thread.host) continue;
      const existing = byId.get(thread.host.id);
      if (existing) {
        existing.count += 1;
        if (!existing.icon && thread.host.experimental_icon) existing.icon = thread.host.experimental_icon;
      } else {
        byId.set(thread.host.id, {
          id: thread.host.id,
          name: thread.host.name,
          icon: thread.host.experimental_icon ?? null,
          count: 1,
        });
      }
    }
    const priority = (id: string) => (currentDeviceHostId && id === currentDeviceHostId ? 0 : 1);
    return [...byId.values()].sort(
      (left, right) =>
        priority(left.id) - priority(right.id) ||
        left.name.localeCompare(right.name, "en") ||
        (left.id < right.id ? -1 : 1),
    );
  }, [threads, settledThreadIds, currentDeviceHostId]);

  useEffect(() => {
    if (status === "ready" && settledThreadIds !== null) {
      setMachineScope((current) => reconcileMachineScope(current, machines));
    }
  }, [machines, settledThreadIds, status, setMachineScope]);

  const toggleMachineScope = useCallback(
    (hostId: string) =>
      setMachineScope((current) =>
        current.includes(hostId) ? current.filter((id) => id !== hostId) : [...current, hostId],
      ),
    [setMachineScope],
  );
  const resetMachineScope = useCallback(() => setMachineScope([]), [setMachineScope]);
  const toggleMachinePin = useCallback(
    (hostId: string) =>
      setPinnedMachines((current) =>
        current.includes(hostId) ? current.filter((id) => id !== hostId) : [...current, hostId],
      ),
    [setPinnedMachines],
  );
  const moveMachinePin = useCallback(
    (hostId: string, targetId: string, placement: "before" | "after") =>
      setPinnedMachines((current) => movePinnedId(current, hostId, targetId, placement)),
    [setPinnedMachines],
  );

  return {
    machines,
    machineScope,
    toggleMachineScope,
    resetMachineScope,
    pinnedMachines,
    toggleMachinePin,
    moveMachinePin,
  } as const;
}

export type MachineScopeApi = ReturnType<typeof useMachineScope>;
