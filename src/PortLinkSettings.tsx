import { useSidebarThreads } from "./bb-sdk";
import { BROWSER_EVENTS } from "./lib/browser-events";
import { STORAGE_KEYS } from "./lib/storage-keys";

import { usePersistedPreference } from "./lib/use-persisted-preference";
import type { PreferenceCodec } from "./lib/use-persisted-preference";
import { SettingRow, SettingsSelect } from "./settings-ui";

const PORT_LINK_HOST_KEY = STORAGE_KEYS.portLinkHost.key;
const CHANGE = BROWSER_EVENTS.portLinkHostChanged;
function subscribe(listener: () => void) {
  window.addEventListener("storage", listener);
  window.addEventListener(CHANGE, listener);
  return () => {
    window.removeEventListener("storage", listener);
    window.removeEventListener(CHANGE, listener);
  };
}
const hostCodec: PreferenceCodec<string | null> = {
  decode: (stored) => stored || null,
  fallback: () => null,
  encode: (host) => host ?? "",
  subscribe,
  notify: () => window.dispatchEvent(new Event(CHANGE)),
};
export function usePortLinkHost() {
  return usePersistedPreference(PORT_LINK_HOST_KEY, hostCodec)[0];
}
export function PortLinkSettings({ onSaved }: { onSaved?: () => void }) {
  const [hostId, setHostId] = usePersistedPreference(PORT_LINK_HOST_KEY, hostCodec);
  const { threads } = useSidebarThreads();
  const hosts = new Map(
    threads.flatMap((thread) => (thread.host ? [[thread.host.id, thread.host.name] as const] : [])),
  );
  return (
    <SettingRow
      title="Open port links on"
      description="Ports on other machines stay as text."
      control={
        <SettingsSelect
          label="Open port links on"
          value={hostId ?? "none"}
          onChange={(key) => {
            setHostId(key === "none" ? null : key);
            onSaved?.();
          }}
          options={[
            { key: "none", title: "No machine" },
            ...(hostId && !hosts.has(hostId) ? [{ key: hostId, title: "Previously selected machine" }] : []),
            ...[...hosts].map(([key, title]) => ({ key, title })),
          ]}
        />
      }
    />
  );
}
