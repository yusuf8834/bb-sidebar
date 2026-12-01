// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { defaultSidebarSettings, inbox, listProps, loadInboxApp, thread } from "./test-inbox";
import { renderSlot } from "./test-slot";

vi.mock("sonner", async () => (await import("./test-inbox")).sonnerMock());

await loadInboxApp();

const card = (name: string) => screen.getByRole("link", { name }).closest<HTMLElement>("[data-parent-card]")!;
const workflowBadgeIn = (row: HTMLElement) =>
  row.querySelector<HTMLElement>('[aria-live="polite"][aria-atomic="true"]')!;
const badge = (name: string) => workflowBadgeIn(card(name));
const badgeLabel = (name: string, text: string) =>
  within(badge(name)).getByText(text, { selector: ":not([aria-hidden])" });

it.each(["full", "compact-all"])(
  "refreshes the pinned workflow badge independently of the row status (%s)",
  async (threadDisplay) => {
    const running = { runs: [{ status: "running", currentPhase: "Probe" }] };
    const idleRuns = vi.fn<() => unknown>(() => ({ runs: [{ status: "queued", currentPhase: null }] }));
    const childRuns = vi.fn<() => unknown>(() => ({ runs: [{ status: "running", currentPhase: "Demo" }] }));
    const workflowActiveRuns = vi.fn((input: unknown) => {
      const { threadId } = input as { threadId: string };
      if (threadId === "idle") return idleRuns();
      if (threadId === "child") return childRuns();
      return running;
    });
    const view = renderSlot(inbox, listProps, {
      sidebarThreads: {
        status: "ready",
        threads: [
          thread({ id: "idle", title: "Idle origin", isPinned: true }),
          thread({ id: "busy", title: "Busy origin", isPinned: true, indicator: "runtime" }),
          thread({ id: "failed", title: "Failed origin", isPinned: true, indicator: "unread-error", isUnread: true }),
          thread({ id: "child", title: "Unrelated child", parentThreadId: "idle" }),
          thread({ id: "active", title: "Unpinned origin" }),
        ],
        projects: [{ id: "proj_1", name: "bb", isPersonal: false, href: "", settingsHref: "" }],
      },
      rpc: {
        getSidebarSettings: () => ({ ...defaultSidebarSettings, inactiveThreadsEnabled: false, threadDisplay }),
        listLifecycle: () => ({ rows: [] }),
        workflowActiveRuns,
      },
    });

    await waitFor(() => {
      expect(card("Idle origin").classList.contains("h-8")).toBe(threadDisplay === "compact-all");
      expect(badgeLabel("Idle origin", "Workflow queued")).toBeDefined();
      expect(badge("Idle origin").querySelector('[data-icon="Workflow"]')).not.toBeNull();
      expect(within(badge("Idle origin")).queryByText(/queued/i, { selector: "[aria-hidden]" })).toBeNull();
    });
    for (const [title, status] of [
      ["Busy origin", /^Working/],
      ["Failed origin", /^Failed$/],
    ] as const) {
      expect(badgeLabel(title, "Workflow running · Probe")).toBeDefined();
      const visualBadge = within(badge(title));
      expect(visualBadge.getByText("Probe", { selector: "[aria-hidden]" })).toBeDefined();
      expect(visualBadge.queryByText(/running/i, { selector: "[aria-hidden]" })).toBeNull();
      expect(within(card(title)).getByText(status)).toBeDefined();
    }
    const idle = within(card("Idle origin"));
    expect(idle.queryByText(/^Working/)).toBeNull();
    expect(workflowActiveRuns).not.toHaveBeenCalledWith({ threadId: "child" });
    fireEvent.click(idle.getByRole("button", { name: /^1 child thread/ }));
    const child = screen.getByRole("link", { name: /Unrelated child/ });
    const childBadge = workflowBadgeIn(child);
    expect(await within(childBadge).findByText("Demo", { selector: "[aria-hidden]" })).toBeDefined();
    expect(within(childBadge).getByText("Workflow running · Demo", { selector: ".sr-only" })).toBeDefined();
    expect(childBadge.querySelector('[data-icon="Workflow"]')).not.toBeNull();
    childRuns.mockReturnValue({ runs: [] });
    await view.experimental_invalidateRpc(["runs:child"], "workflows");
    expect(childBadge.textContent).toBe("");
    expect(workflowActiveRuns).not.toHaveBeenCalledWith({ threadId: "active" });

    idleRuns.mockReturnValue(running);
    await view.experimental_invalidateRpc(["runs:idle"]);
    expect(badgeLabel("Idle origin", "Workflow queued")).toBeDefined();
    await view.experimental_invalidateRpc(["runs:idle"], "workflows");
    expect(badgeLabel("Idle origin", "Workflow running · Probe")).toBeDefined();
    expect(workflowActiveRuns).toHaveBeenLastCalledWith({ threadId: "idle" });

    idleRuns.mockImplementationOnce(() => {
      throw new Error("Workflows is unavailable");
    });
    await view.experimental_invalidateRpc(["runs:idle"], "workflows");
    expect(badge("Idle origin").textContent).toBe("");
    await view.experimental_invalidateRpc(["runs:idle"], "workflows");
    expect(badgeLabel("Idle origin", "Workflow running · Probe")).toBeDefined();

    idleRuns.mockReturnValue({ runs: [] });
    await view.experimental_invalidateRpc(["runs:idle"], "workflows");
    expect(badge("Idle origin").textContent).toBe("");
    expect(idle.getByRole("button", { name: /^1 child thread/ }).getAttribute("aria-expanded")).toBe("true");
  },
);
