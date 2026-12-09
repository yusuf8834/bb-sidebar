// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { renderSlot } from "./test-slot";
import { MachineAppearanceProvider, MachineBadge, useMachineCardProps } from "./MachineAppearance";
import { MachineAppearanceSection } from "./MachineAppearanceSection";
import { DEFAULT_SIDEBAR_SETTINGS } from "./sidebar-settings";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

function CardProbe({ host }: { host: { id: string; name: string } }) {
  const card = useMachineCardProps(host.id);
  return (
    <div data-testid="card" style={card.style} className={card.className}>
      <MachineBadge host={host} />
    </div>
  );
}

describe("MachineAppearance UI", () => {
  afterEach(cleanup);

  it("renders per-machine icon, machine name, and card background class when enabled", async () => {
    renderSlot(
      {
        component: () => (
          <MachineAppearanceProvider
            enabled
            backgroundEnabled
            showMachineName
            hostIds={["host_kitchen", "host_zangetsu"]}
          >
            <CardProbe host={{ id: "host_kitchen", name: "kitchen" }} />
          </MachineAppearanceProvider>
        ),
      },
      {},
      {
        rpc: {
          getMachineAppearances: () => ({
            machines: { host_kitchen: { color: "#10b981", icon: "Kitchen" } },
          }),
        },
      },
    );

    const card = screen.getByTestId("card");
    expect(card.className).toContain("bb-sidebar-machine-card");
    expect(screen.getByText("kitchen")).toBeTruthy();

    await waitFor(() => {
      expect(card.style.getPropertyValue("--bb-sidebar-machine")).toBe("#10b981");
    });
    const icon = card.querySelector('[data-icon="Kitchen"]');
    expect(icon).toBeTruthy();
  });

  it("hides the machine name when showMachineName is false and omits card tint when backgroundEnabled is false", () => {
    renderSlot(
      {
        component: () => (
          <MachineAppearanceProvider
            enabled
            backgroundEnabled={false}
            showMachineName={false}
            hostIds={["host_kitchen"]}
          >
            <CardProbe host={{ id: "host_kitchen", name: "kitchen" }} />
          </MachineAppearanceProvider>
        ),
      },
      {},
      { rpc: { getMachineAppearances: () => ({ machines: {} }) } },
    );

    const card = screen.getByTestId("card");
    expect(card.className).not.toContain("bb-sidebar-machine-card");
    expect(screen.queryByText("kitchen")).toBeNull();
    expect(screen.getByLabelText("Machine: kitchen")).toBeTruthy();
  });

  it("lets users pick an icon and color per machine and reset to automatic in settings", async () => {
    const saved: Array<Record<string, unknown>> = [];
    let machines: Record<string, { color: string | null; icon: string | null }> = {};

    renderSlot(
      { component: () => <MachineAppearanceSection draft={DEFAULT_SIDEBAR_SETTINGS} update={() => {}} /> },
      {},
      {
        rpc: {
          listMachines: () => ({
            hosts: [
              { id: "host_kitchen", name: "kitchen" },
              { id: "host_zangetsu", name: "zangetsu" },
            ],
          }),
          getMachineAppearances: () => ({ machines }),
          setMachineAppearance: (raw: unknown) => {
            const input = raw as Record<string, unknown>;
            saved.push(input);
            const hostId = String(input.hostId);
            if (input.color === null && input.icon === null) {
              const next = { ...machines };
              delete next[hostId];
              machines = next;
            } else {
              machines = {
                ...machines,
                [hostId]: {
                  color: (input.color as string | null) ?? null,
                  icon: (input.icon as string | null) ?? null,
                },
              };
            }
            return { ok: true };
          },
        },
      },
    );

    await screen.findByText("kitchen");
    fireEvent.click(screen.getByRole("button", { name: "Choose icon and color for kitchen" }));
    fireEvent.click(screen.getByRole("button", { name: "Kitchen icon for kitchen" }));

    await waitFor(() => {
      expect(saved).toContainEqual({ hostId: "host_kitchen", color: null, icon: "Kitchen" });
    });

    const resetButton = await screen.findByRole("button", { name: "Reset" });
    fireEvent.click(resetButton);

    await waitFor(() => {
      expect(saved).toContainEqual({ hostId: "host_kitchen", color: null, icon: null });
    });
  });
});
