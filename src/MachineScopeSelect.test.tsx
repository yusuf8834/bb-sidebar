// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { renderSlot } from "./test-slot";
import { defaultProviders, inbox, listProps, loadInboxApp, render, thread } from "./test-inbox";

vi.mock("sonner", async () => (await import("./test-inbox")).sonnerMock());

await loadInboxApp();

describe("machine scope Priority+ tab bar", () => {
  afterEach(() => {
    cleanup();
    sessionStorage.clear();
  });

  it("hides the tab bar when there are zero or one machines", async () => {
    render([
      thread({ id: "thr_1", title: "No host thread", host: null }),
      thread({ id: "thr_2", title: "Kitchen thread", host: { id: "host_k", name: "kitchen" } }),
    ]);
    expect(await screen.findByText("Kitchen thread")).toBeTruthy();
    expect(screen.queryByRole("tablist", { name: "Filter by machine" })).toBeNull();
  });

  it("shows tinted tabs for 2-3 machines, filters threads, and resets on All or second click", async () => {
    render([
      thread({ id: "thr_k1", title: "Kitchen work 1", host: { id: "host_k", name: "kitchen" } }),
      thread({ id: "thr_k2", title: "Kitchen work 2", host: { id: "host_k", name: "kitchen" } }),
      thread({ id: "thr_o", title: "Okarun work", host: { id: "host_o", name: "okarun" } }),
      thread({ id: "thr_z", title: "Zangetsu work", host: { id: "host_z", name: "zangetsu" } }),
    ]);

    await screen.findByRole("tablist", { name: "Filter by machine" });
    const tabLabels = () => screen.getAllByRole("tab").map((tab) => tab.textContent);
    expect(tabLabels()).toEqual(["All", "kitchen", "okarun", "zangetsu"]);
    expect(screen.getByRole("tab", { name: "All" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.queryByRole("button", { name: /Show .* more machines/ })).toBeNull();

    // Filter to okarun — visible tab order must stay stable (no jumping)
    fireEvent.click(screen.getByRole("tab", { name: "okarun" }));
    expect(tabLabels()).toEqual(["All", "kitchen", "okarun", "zangetsu"]);
    expect(screen.getByText("Okarun work")).toBeTruthy();
    expect(screen.queryByText("Kitchen work 1")).toBeNull();
    expect(screen.queryByText("Zangetsu work")).toBeNull();
    expect(screen.getByRole("tab", { name: "okarun" }).getAttribute("aria-selected")).toBe("true");

    // Clicking the active machine tab again resets to All without changing order
    fireEvent.click(screen.getByRole("tab", { name: "okarun" }));
    expect(tabLabels()).toEqual(["All", "kitchen", "okarun", "zangetsu"]);
    expect(screen.getByText("Kitchen work 1")).toBeTruthy();
    expect(screen.getByText("Zangetsu work")).toBeTruthy();
    expect(screen.getByRole("tab", { name: "All" }).getAttribute("aria-selected")).toBe("true");
  });

  it("prioritizes current device machine, then server machine, then alphabetical", async () => {
    localStorage.setItem("bb-sidebar:port-link-host:v1", "host_o");
    renderSlot(inbox, listProps, {
      sidebarThreads: {
        status: "ready",
        threads: [
          thread({ id: "thr_z", title: "Zangetsu work", host: { id: "host_z", name: "zangetsu" } }),
          thread({ id: "thr_k", title: "Kitchen work", host: { id: "host_k", name: "kitchen" } }),
          thread({ id: "thr_o", title: "Okarun work", host: { id: "host_o", name: "okarun" } }),
        ],
        projects: [{ id: "proj_1", name: "bb", isPersonal: false, href: "", settingsHref: "" }],
      },
      providers: { status: "ready", providers: defaultProviders },
      rpc: {
        listLifecycle: () => ({ rows: [] }),
        listMachines: () => ({
          hosts: [
            { id: "host_k", name: "kitchen" },
            { id: "host_o", name: "okarun" },
            { id: "host_z", name: "zangetsu" },
          ],
          serverHostId: "host_k",
        }),
      },
    });

    await screen.findByRole("tablist", { name: "Filter by machine" });
    await waitFor(() => {
      expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
        "All",
        "okarun",
        "kitchen",
        "zangetsu",
      ]);
    });
    localStorage.removeItem("bb-sidebar:port-link-host:v1");
  });

  it("spills extra machines into a +N overflow popover and promotes the selected overflow machine", async () => {
    render([
      thread({ id: "thr_1", title: "Alpha work 1", host: { id: "h1", name: "alpha" } }),
      thread({ id: "thr_1b", title: "Alpha work 2", host: { id: "h1", name: "alpha" } }),
      thread({ id: "thr_2", title: "Beta work", host: { id: "h2", name: "beta" } }),
      thread({ id: "thr_3", title: "Gamma work", host: { id: "h3", name: "gamma" } }),
      thread({ id: "thr_4", title: "Delta work", host: { id: "h4", name: "delta" } }),
    ]);

    await screen.findByRole("tablist", { name: "Filter by machine" });
    const moreButton = screen.getByRole("button", { name: "Show 2 more machines" });
    fireEvent.click(moreButton);

    // Pick an overflow machine ("gamma")
    fireEvent.click(await screen.findByRole("option", { name: /gamma/i }));
    expect(screen.getByText("Gamma work")).toBeTruthy();
    expect(screen.queryByText("Alpha work 1")).toBeNull();

    // Selected overflow machine is promoted into the visible tab bar
    const gammaTab = screen.getByRole("tab", { name: "gamma" });
    expect(gammaTab.getAttribute("aria-selected")).toBe("true");

    // Clicking All restores everything
    fireEvent.click(screen.getByRole("tab", { name: "All" }));
    expect(screen.getByText("Alpha work 1")).toBeTruthy();
    expect(screen.getByText("Delta work")).toBeTruthy();
  });
});
