import { useEffect, useMemo } from "react";
import type { PluginSidebarThread } from "@get-bb/plugin-sdk/app";
import { useSidebarRead, type useSidebarThreads } from "./bb-sdk";
import { reconcileMachineScope, visibleInboxThreads } from "./inbox";
import { machineScopeCodec } from "./lib/inbox-preference-codecs";
import { STORAGE_KEYS } from "./lib/storage-keys";
import { usePersistedPreference } from "./lib/use-persisted-preference";
import { usePortLinkHost } from "./PortLinkSettings";

export interface SidebarMachineOption {
  id: string;
  name: string;
  count: number;
}

function browserHostnameMatch(machines: readonly SidebarMachineOption[]): string | null {
  if (typeof window === "undefined") return null;
  const host = window.location.hostname.trim().toLowerCase();
  const short = host.split(".")[0] ?? host;
  if (!short || short === "localhost" || /^\d+$/.test(short)) return null;
  return (
    machines.find((machine) => {
      const name = machine.name.trim().toLowerCase();
      return name === host || name === short || name.split(".")[0] === short;
    })?.id ?? null
  );
}

export function useMachineScope({
  threads,
  status,
}: {
  threads: readonly PluginSidebarThread[];
  status: ReturnType<typeof useSidebarThreads>["status"];
}) {
  const [machineScope, setMachineScope] = usePersistedPreference(STORAGE_KEYS.machineScope.key, machineScopeCodec);
  const currentDeviceHostId = usePortLinkHost();

  const rawMachines = useMemo<SidebarMachineOption[]>(() => {
    const byId = new Map<string, SidebarMachineOption>();
    for (const thread of visibleInboxThreads(threads)) {
      if (!thread.host) continue;
      const existing = byId.get(thread.host.id);
      if (existing) existing.count += 1;
      else byId.set(thread.host.id, { id: thread.host.id, name: thread.host.name, count: 1 });
    }
    return [...byId.values()];
  }, [threads]);

  const { data: serverMachines } = useSidebarRead("listMachines", { enabled: rawMachines.length >= 2 });
  const serverHostId = serverMachines?.serverHostId ?? browserHostnameMatch(rawMachines);

  const machines = useMemo<SidebarMachineOption[]>(() => {
    const priority = (id: string) => {
      if (currentDeviceHostId && id === currentDeviceHostId) return 0;
      if (serverHostId && id === serverHostId) return 1;
      return 2;
    };
    return [...rawMachines].sort(
      (left, right) =>
        priority(left.id) - priority(right.id) ||
        left.name.localeCompare(right.name, "en") ||
        (left.id < right.id ? -1 : 1),
    );
  }, [rawMachines, currentDeviceHostId, serverHostId]);

  const hostIds = useMemo(() => machines.map((machine) => machine.id), [machines]);

  useEffect(() => {
    if (status === "ready") setMachineScope((current) => reconcileMachineScope(current, machines));
  }, [machines, status, setMachineScope]);

  return { machines, hostIds, machineScope, setMachineScope } as const;
}
