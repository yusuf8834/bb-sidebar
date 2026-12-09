import { describe, expect, it } from "vitest";
import plugin from "./server";
import { disposers, loadPlugin } from "./test-server";

describe("server machine appearance", () => {
  it("lists active hosts sorted by name, skipping destroyed and removing hosts", async () => {
    const harness = await loadPlugin();
    harness.inspection.sdk.stub("hosts.list", async () => [
      { id: "host_z", name: "zangetsu", lifecycle: { phase: "running" } },
      { id: "host_k", name: "kitchen", lifecycle: { phase: "running" } },
      { id: "host_old", name: "retired", lifecycle: { phase: "destroyed" } },
      { id: "host_rm", name: "leaving", lifecycle: { phase: "removing" } },
    ]);

    const result = await harness.behavior.callRpc("listMachines", {});
    expect(result).toMatchObject({
      hosts: [
        { id: "host_k", name: "kitchen" },
        { id: "host_z", name: "zangetsu" },
      ],
    });
  });

  it("persists, reloads, and clears per-machine icon and color overrides", async () => {
    const harness = await loadPlugin();
    await expect(harness.behavior.callRpc("getMachineAppearances", {})).resolves.toEqual({ machines: {} });

    await harness.behavior.callRpc("setMachineAppearance", {
      hostId: "host_kitchen",
      color: "#10B981",
      icon: "Kitchen",
    });

    const reloaded = await harness.lifecycle.reload(plugin);
    const restored = reloaded.harness;
    disposers.push(() => restored.lifecycle.dispose());

    await expect(restored.behavior.callRpc("getMachineAppearances", {})).resolves.toEqual({
      machines: { host_kitchen: { color: "#10b981", icon: "Kitchen" } },
    });

    await restored.behavior.callRpc("setMachineAppearance", {
      hostId: "host_kitchen",
      color: null,
      icon: null,
    });
    await expect(restored.behavior.callRpc("getMachineAppearances", {})).resolves.toEqual({ machines: {} });
  });
});
