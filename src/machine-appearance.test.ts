import { describe, expect, it } from "vitest";
import { automaticMachineColor, automaticMachineIcon, machineAppearancesById } from "./machine-appearance-values";
import { machineColorStyle } from "./machine-appearance";

describe("machine appearance defaults and resolution", () => {
  it("assigns stable automatic colors and icons and avoids collisions across machines", () => {
    const first = machineAppearancesById(["host_zangetsu", "host_kitchen", "host_macbook"], {});
    const second = machineAppearancesById(["host_macbook", "host_zangetsu", "host_kitchen"], {});
    expect([...first.entries()]).toEqual([...second.entries()]);

    const colors = new Set([...first.values()].map((entry) => entry.color));
    const icons = new Set([...first.values()].map((entry) => entry.icon));
    expect(colors.size).toBe(3);
    expect(icons.size).toBe(3);
  });

  it("respects user overrides for color, icon, or both", () => {
    const resolved = machineAppearancesById(["host_a", "host_b"], {
      host_a: { color: "#10b981", icon: "Kitchen" },
      host_b: { color: null, icon: "Rocket" },
    });
    expect(resolved.get("host_a")).toEqual({ color: "#10b981", icon: "Kitchen" });
    expect(resolved.get("host_b")?.icon).toBe("Rocket");
    expect(resolved.get("host_b")?.color).not.toBe("#10b981");
  });

  it("returns distinct light and dark foreground CSS variables from machineColorStyle", () => {
    const style = machineColorStyle("#3b82f6") as Record<string, string>;
    expect(style["--bb-sidebar-machine"]).toBe("#3b82f6");
    expect(style["--bb-sidebar-machine-fg-light"]).toMatch(/^#[0-9a-f]{6}$/);
    expect(style["--bb-sidebar-machine-fg-dark"]).toMatch(/^#[0-9a-f]{6}$/);
    expect(style["--bb-sidebar-machine-fg-light"]).not.toBe(style["--bb-sidebar-machine-fg-dark"]);
  });

  it("produces deterministic automatic fallbacks for a single host id", () => {
    expect(automaticMachineColor("host_1")).toBe(automaticMachineColor("host_1"));
    expect(automaticMachineIcon("host_1")).toBe(automaticMachineIcon("host_1"));
  });
});
