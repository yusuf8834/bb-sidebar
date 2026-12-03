// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { defaultSidebarSettings, deferred, inbox, listProps, loadInboxApp, thread } from "./test-inbox";
import { renderSlot } from "./test-slot";

vi.mock("sonner", async () => (await import("./test-inbox")).sonnerMock());

await loadInboxApp();

const card = (name: string) => screen.getByRole("link", { name }).closest<HTMLElement>("[data-parent-card]")!;
const workflowBadgeIn = (row: HTMLElement) =>
  row.querySelector<HTMLElement>('[aria-live="polite"][aria-atomic="true"]')!;
const badge = (name: string) => workflowBadgeIn(card(name));
const badgeLabel = (name: string, text: string) =>
  within(badge(name)).getByText(text, { selector: ":not([aria-hidden])" });
const workflowIcon = '[data-icon="Workflow"]';
const workflowLink = (name: string, description: string) => screen.getByRole("link", { name, description });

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
      expect(badgeLabel("Idle origin", "Workflow queued for Idle origin")).toBeDefined();
      expect(workflowLink("Idle origin", "Workflow queued for Idle origin")).toBeDefined();
      expect(badge("Idle origin").querySelector(workflowIcon)).not.toBeNull();
      expect(within(badge("Idle origin")).queryByText(/queued/i, { selector: "[aria-hidden]" })).toBeNull();
    });
    for (const [title, status] of [
      ["Busy origin", /^Working/],
      ["Failed origin", /^Failed$/],
    ] as const) {
      expect(badgeLabel(title, `Workflow running for ${title} · Probe`)).toBeDefined();
      expect(workflowLink(title, `Workflow running for ${title} · Probe`)).toBeDefined();
      const visualBadge = within(badge(title));
      // The row shows the icon alone; the phase is in the description and the hover card.
      expect(visualBadge.queryByText("Probe", { selector: "[aria-hidden]" })).toBeNull();
      expect(badge(title).querySelector(workflowIcon)).not.toBeNull();
      expect(visualBadge.queryByText(/running/i, { selector: "[aria-hidden]" })).toBeNull();
      expect(within(card(title)).getByText(status)).toBeDefined();
    }
    const idle = within(card("Idle origin"));
    expect(idle.queryByText(/^Working/)).toBeNull();
    expect(workflowActiveRuns).not.toHaveBeenCalledWith({ threadId: "child" });
    fireEvent.click(idle.getByRole("button", { name: /^1 child thread/ }));
    const childName = "Open child thread: Unrelated child";
    const child = screen.getByRole("link", { name: childName });
    const childBadge = workflowBadgeIn(child);
    await waitFor(() => expect(workflowLink(childName, "Workflow running for Unrelated child · Demo")).toBe(child));
    expect(within(childBadge).queryByText("Demo", { selector: "[aria-hidden]" })).toBeNull();
    expect(childBadge.textContent).toContain("Workflow running for Unrelated child · Demo");
    expect(childBadge.querySelector(workflowIcon)).not.toBeNull();
    childRuns.mockReturnValue({ runs: [] });
    await view.experimental_invalidateRpc(["runs:child"], "workflows");
    expect(workflowLink(childName, "No active workflow for Unrelated child")).toBe(child);
    expect(childBadge.textContent).toBe("No active workflow for Unrelated child");
    expect(childBadge.querySelector(workflowIcon)).toBeNull();
    expect(workflowActiveRuns).not.toHaveBeenCalledWith({ threadId: "active" });

    idleRuns.mockReturnValue(running);
    await view.experimental_invalidateRpc(["runs:idle"]);
    expect(badgeLabel("Idle origin", "Workflow queued for Idle origin")).toBeDefined();
    await view.experimental_invalidateRpc(["runs:idle"], "workflows");
    expect(badgeLabel("Idle origin", "Workflow running for Idle origin · Probe")).toBeDefined();
    expect(workflowActiveRuns).toHaveBeenLastCalledWith({ threadId: "idle" });

    idleRuns.mockImplementationOnce(() => {
      throw new Error("Workflows is unavailable");
    });
    await view.experimental_invalidateRpc(["runs:idle"], "workflows");
    expect(badge("Idle origin").textContent).toBe("");
    expect(badge("Idle origin").querySelector(workflowIcon)).toBeNull();
    expect(
      screen.queryByRole("link", { name: "Idle origin", description: "No active workflow for Idle origin" }),
    ).toBeNull();
    await view.experimental_invalidateRpc(["runs:idle"], "workflows");
    expect(badgeLabel("Idle origin", "Workflow running for Idle origin · Probe")).toBeDefined();

    idleRuns.mockReturnValue({ runs: [] });
    await view.experimental_invalidateRpc(["runs:idle"], "workflows");
    expect(badge("Idle origin").textContent).toBe("No active workflow for Idle origin");
    expect(workflowLink("Idle origin", "No active workflow for Idle origin")).toBeDefined();
    expect(badge("Idle origin").querySelector(workflowIcon)).toBeNull();
    expect(idle.getByRole("button", { name: /^1 child thread/ }).getAttribute("aria-expanded")).toBe("true");
  },
);

it("prefers running over queued, preserves order within a status, and exposes the full phase on focus", async () => {
  const phase = "Verify the generated compatibility report against the production SDK surface";
  const queued = [
    { status: "queued", currentPhase: "First queued phase" },
    { status: "queued", currentPhase: "Second queued phase" },
  ];
  const workflowActiveRuns = vi.fn<() => { runs: unknown }>(() => ({
    runs: [
      null,
      { currentPhase: "Missing status" },
      { status: "completed", currentPhase: "Terminal phase" },
      queued[0],
      { status: "running", currentPhase: `  ${phase}  ` },
      queued[1],
      { status: "running", currentPhase: "Second running phase" },
    ],
  }));
  const name = "Release origin";
  const view = renderSlot(inbox, listProps, {
    sidebarThreads: {
      status: "ready",
      threads: [thread({ id: "release", title: name, isPinned: true })],
      projects: [],
    },
    rpc: { listLifecycle: () => ({ rows: [] }), workflowActiveRuns },
  });
  const link = await screen.findByRole("link", { name, description: `Workflow running for ${name} · ${phase}` });
  expect(within(badge(name)).queryByText(phase, { selector: "[aria-hidden]" })).toBeNull();
  act(() => link.focus());
  const details = await screen.findByRole("dialog", { name: "Thread details" });
  const phaseDetails = within(details).getByText(phase, { exact: false });
  expect(phaseDetails.closest(".truncate, .line-clamp-1, .line-clamp-2")).toBeNull();
  expect(workflowActiveRuns).toHaveBeenCalledTimes(1);
  fireEvent.keyDown(link, { key: "Escape" });

  workflowActiveRuns.mockReturnValue({ runs: queued });
  await view.experimental_invalidateRpc(["runs:release"], "workflows");
  expect(badgeLabel(name, `Workflow queued for ${name}`)).toBeDefined();
  expect(workflowLink(name, `Workflow queued for ${name} · First queued phase`)).toBe(link);
  expect(within(badge(name)).queryByText("First queued phase", { selector: "[aria-hidden]" })).toBeNull();
  expect(within(badge(name)).queryByText("Second queued phase")).toBeNull();

  workflowActiveRuns.mockReturnValue({ runs: [{ status: "running", currentPhase: "  \t " }] });
  await view.experimental_invalidateRpc(["runs:release"], "workflows");
  expect(workflowLink(name, `Workflow running for ${name}`)).toBe(link);
  expect(badge(name).querySelector(workflowIcon)).not.toBeNull();

  workflowActiveRuns.mockReturnValue({ runs: "not an array" });
  await view.experimental_invalidateRpc(["runs:release"], "workflows");
  expect(badge(name).textContent).toBe("");
  expect(badge(name).querySelector(workflowIcon)).toBeNull();

  workflowActiveRuns.mockReturnValue({ runs: [{ status: "completed", currentPhase: "Terminal phase" }] });
  await view.experimental_invalidateRpc(["runs:release"], "workflows");
  expect(workflowLink(name, `No active workflow for ${name}`)).toBe(link);
  expect(badge(name).querySelector(workflowIcon)).toBeNull();
});

it("tears down a hidden child's read and keeps exactly one read for a child still visible when collapsed", async () => {
  const workflowActiveRuns = vi.fn((input: unknown) => {
    const { threadId } = input as { threadId: string };
    return { runs: [{ status: "running", currentPhase: `Check ${threadId}` }] };
  });
  const view = renderSlot(inbox, listProps, {
    sidebarThreads: {
      status: "ready",
      threads: [
        thread({ id: "parent", title: "Parent", isPinned: true }),
        thread({ id: "quiet", title: "Quiet child", parentThreadId: "parent" }),
        thread({ id: "visible", title: "Visible child", parentThreadId: "parent", indicator: "runtime" }),
      ],
      projects: [],
    },
    rpc: {
      getSidebarSettings: () => ({ ...defaultSidebarSettings, showRunningChildrenWhenCollapsed: true }),
      listLifecycle: () => ({ rows: [] }),
      workflowActiveRuns,
    },
  });
  const readIds = () => workflowActiveRuns.mock.calls.map(([input]) => (input as { threadId: string }).threadId).sort();
  const toggle = within(card("Parent")).getByRole("button", { name: /^2 child threads/ });
  const quietLink = "Open child thread: Quiet child";
  const visibleLink = /^Open child thread: Visible child/;
  await screen.findByRole("link", {
    name: visibleLink,
    description: "Workflow running for Visible child · Check visible",
  });
  expect(readIds()).toEqual(["parent", "visible"]);
  expect(screen.queryByRole("link", { name: quietLink })).toBeNull();

  fireEvent.click(toggle);
  await screen.findByRole("link", { name: quietLink, description: "Workflow running for Quiet child · Check quiet" });
  expect(readIds()).toEqual(["parent", "quiet", "visible"]);

  fireEvent.click(toggle);
  expect(screen.queryByRole("link", { name: quietLink })).toBeNull();
  expect(screen.getByRole("link", { name: visibleLink })).toBeDefined();
  await view.experimental_invalidateRpc(["runs:unrelated"], "workflows");
  expect(readIds()).toEqual(["parent", "quiet", "visible"]);
  await view.experimental_invalidateRpc(["runs:quiet", "runs:visible"], "workflows");
  expect(readIds()).toEqual(["parent", "quiet", "visible", "visible"]);

  fireEvent.click(toggle);
  await waitFor(() => expect(readIds()).toEqual(["parent", "quiet", "quiet", "visible", "visible"]));
  expect(workflowLink(quietLink, "Workflow running for Quiet child · Check quiet")).toBeDefined();

  await view.experimental_invalidateRpc(["runs:quiet", "runs:visible"], "workflows");
  expect(readIds()).toEqual(["parent", "quiet", "quiet", "quiet", "visible", "visible", "visible"]);
});

it("waits for lifecycle before reading and skips children shown under Settled", async () => {
  const settledRow = {
    threadId: "settled",
    settledAt: 200,
    settledOverride: "settled",
    snoozedUntil: null,
    snoozedAt: null,
  };
  const pending = deferred<{ rows: Array<typeof settledRow> }>();
  const listLifecycle = vi.fn(() => pending.promise);
  const workflowActiveRuns = vi.fn(() => ({ runs: [{ status: "running", currentPhase: "Probe" }] }));
  const view = renderSlot(inbox, listProps, {
    sidebarThreads: {
      status: "ready",
      threads: [
        thread({ id: "live", title: "Live pin", isPinned: true }),
        thread({ id: "settled", title: "Settled pin", isPinned: true }),
        thread({ id: "finished", title: "Finished child", parentThreadId: "settled" }),
      ],
      projects: [],
    },
    rpc: { listLifecycle, workflowActiveRuns },
  });
  await waitFor(() => expect(listLifecycle).toHaveBeenCalledTimes(1));
  expect(screen.getByRole("link", { name: "Live pin" })).toBeDefined();
  const childName = "Open child thread: Finished child";
  const pendingToggle = within(card("Settled pin")).getByRole("button", { name: /^1 child thread/ });
  fireEvent.click(pendingToggle);
  expect(screen.getByRole("link", { name: childName })).toBeDefined();
  await view.experimental_invalidateRpc(["runs:live", "runs:finished"], "workflows");
  expect(workflowActiveRuns).not.toHaveBeenCalled();
  fireEvent.click(pendingToggle);

  await act(async () => pending.resolve({ rows: [settledRow] }));
  await screen.findByRole("link", { name: "Live pin", description: "Workflow running for Live pin · Probe" });
  const settled = await screen.findByRole("region", { name: "Settled" });
  fireEvent.click(within(settled).getByRole("button", { name: /^Settled/ }));
  fireEvent.click(within(settled).getByRole("button", { name: /^1 child thread/ }));
  const child = within(settled).getByRole("link", { name: childName });
  await view.experimental_invalidateRpc(["runs:settled", "runs:finished"], "workflows");
  expect(child.querySelector(workflowIcon)).toBeNull();
  expect(workflowActiveRuns.mock.calls).toEqual([[{ threadId: "live" }]]);
});

it.each(["succeeds", "fails"])(
  "makes exactly one recovery read when an invalidation races the initial failure and recovery %s",
  async (outcome) => {
    const response = { runs: [{ status: "running", currentPhase: "Recovered" }] };
    const initial = deferred<typeof response>();
    const recovery = deferred<typeof response>();
    const handlerError = () => Object.assign(new Error("Temporary workflow handler failure"), { status: 500 });
    const workflowActiveRuns = vi.fn<() => typeof response | Promise<typeof response>>(() => response);
    workflowActiveRuns.mockReturnValueOnce(initial.promise).mockReturnValueOnce(recovery.promise);
    const view = renderSlot(inbox, listProps, {
      sidebarThreads: {
        status: "ready",
        threads: [thread({ id: "retry", title: "Retry origin", isPinned: true })],
        projects: [],
      },
      rpc: { listLifecycle: () => ({ rows: [] }), workflowActiveRuns },
    });
    await waitFor(() => expect(workflowActiveRuns).toHaveBeenCalledTimes(1));
    expect(badge("Retry origin").textContent).toBe("");
    expect(badge("Retry origin").querySelector(workflowIcon)).toBeNull();
    const invalidation = view.experimental_invalidateRpc(["runs:retry"], "workflows");
    expect(workflowActiveRuns).toHaveBeenCalledTimes(1);
    initial.reject(handlerError());
    await invalidation;

    await waitFor(() => expect(workflowActiveRuns).toHaveBeenCalledTimes(2));
    const unrelated = view.experimental_invalidateRpc(["runs:unrelated"], "workflows");
    if (outcome === "succeeds") recovery.resolve(response);
    else recovery.reject(handlerError());
    await unrelated;

    if (outcome === "succeeds") {
      await screen.findByRole("link", {
        name: "Retry origin",
        description: "Workflow running for Retry origin · Recovered",
      });
      expect(badge("Retry origin").querySelector(workflowIcon)).not.toBeNull();
    } else {
      expect(badge("Retry origin").textContent).toBe("");
      expect(badge("Retry origin").querySelector(workflowIcon)).toBeNull();
    }
    expect(workflowActiveRuns.mock.calls).toEqual([[{ threadId: "retry" }], [{ threadId: "retry" }]]);
  },
);
