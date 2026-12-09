import os from "node:os";
import type { ServerContext, ServerHandlers } from "./server-context";
import { MACHINE_APPEARANCE_TAG } from "./rpc-tags";
import { isMachineIconName, type MachineAppearanceOverride } from "./machine-appearance-values";

const GONE_HOST_PHASES = new Set(["destroyed", "removing"]);

function findServerHostId(hosts: readonly { id: string; name: string }[]): string | null {
  const full = os.hostname().trim().toLowerCase();
  const short = full.split(".")[0] ?? full;
  if (!short) return null;
  const match = hosts.find((host) => {
    const name = host.name.trim().toLowerCase();
    return name === full || name === short || name.split(".")[0] === short;
  });
  return match?.id ?? null;
}

export const MACHINE_APPEARANCE_MIGRATION = `CREATE TABLE IF NOT EXISTS machine_appearance (
  host_id TEXT PRIMARY KEY,
  color   TEXT,
  icon    TEXT
)`;

export function createServerMachineAppearance(ctx: ServerContext) {
  const handlers = {
    async listMachines() {
      const hosts = await ctx.bb.sdk.hosts.list();
      const active = hosts
        .filter((host) => !GONE_HOST_PHASES.has(host.lifecycle.phase))
        .map((host) => ({ id: host.id, name: host.name }))
        .sort((left, right) => left.name.localeCompare(right.name, "en") || (left.id < right.id ? -1 : 1));
      return {
        hosts: active,
        serverHostId: findServerHostId(active),
      };
    },
    async getMachineAppearances() {
      const rows = ctx.db.prepare("SELECT host_id, color, icon FROM machine_appearance").all() as Array<{
        host_id: string;
        color: string | null;
        icon: string | null;
      }>;
      const machines: Record<string, MachineAppearanceOverride> = {};
      for (const row of rows) {
        const color =
          typeof row.color === "string" && /^#[0-9a-f]{6}$/i.test(row.color) ? row.color.toLowerCase() : null;
        const icon = isMachineIconName(row.icon) ? row.icon : null;
        if (color !== null || icon !== null) machines[row.host_id] = { color, icon };
      }
      return { machines };
    },
    async setMachineAppearance({ hostId, color, icon }) {
      if (color === null && icon === null) {
        ctx.db.prepare("DELETE FROM machine_appearance WHERE host_id = ?").run(hostId);
      } else {
        ctx.db
          .prepare(
            "INSERT INTO machine_appearance (host_id, color, icon) VALUES (?, ?, ?) ON CONFLICT(host_id) DO UPDATE SET color = excluded.color, icon = excluded.icon",
          )
          .run(hostId, color, icon);
      }
      ctx.bb.rpc.experimental_invalidate([MACHINE_APPEARANCE_TAG]);
      return { ok: true };
    },
  } satisfies Pick<ServerHandlers, "listMachines" | "getMachineAppearances" | "setMachineAppearance">;

  return { handlers };
}
