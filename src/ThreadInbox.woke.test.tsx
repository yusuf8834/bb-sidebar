import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderSlot } from "./test-slot";
import { DEFAULT_SIDEBAR_SETTINGS } from "./sidebar-settings-values";
import {
  renderReadyInbox,
  inbox,
  SETTLED_NOTHING,
  thread,
  listProps,
  nestedInteractiveControls,
  toastMocks,
  loadInboxApp,
} from "./test-inbox";

await loadInboxApp();

describe("parking threads", () => {
  it("keeps Woke beside the current card status and preserves its controls", async () => {
    const acknowledged: string[] = [];
    const now = Math.floor(Date.now() / 60_000) * 60_000;
    window.localStorage.setItem("bb-sidebar:working-since:v1", JSON.stringify({ runtime: now - 5 * 60_000 }));
    const threads = [
      thread({
        id: "pending",
        title: "Pending wake",
        indicator: "waiting-for-input",
        hasPendingInteraction: true,
      }),
      thread({
        id: "failed",
        title: "Failed wake",
        indicator: "unread-error",
        isPinned: true,
      }),
      thread({ id: "runtime", title: "Runtime wake", indicator: "runtime" }),
      thread({
        id: "idle",
        title: "Idle wake",
        updatedAt: now - 31 * 60_000,
      }),
    ];
    let lifecycleRows = threads.map((candidate) => ({
      threadId: candidate.id,
      settledAt: null,
      snoozedUntil: candidate.id === "pending" ? now + 60_000 : now - 1,
      revision: "wake-revision",
      snoozedAt: now - 60_000,
    }));
    const rendered = renderReadyInbox({
      threads,
      projects: [{ id: "proj_1", name: "A very long project name", isPersonal: false, href: "", settingsHref: "" }],
      rpc: {
        listLifecycle: () => ({ rows: lifecycleRows }),
        acknowledgeWake: (input) => {
          const threadId = (input as { threadId: string }).threadId;
          acknowledged.push(threadId);
          lifecycleRows = lifecycleRows.filter((row) => row.threadId !== threadId);
          return { ok: true };
        },
      },
    });

    const expected = [
      ["Pending wake", "Needs you"],
      ["Failed wake", "Failed"],
      ["Runtime wake", "Working · 5m"],
      ["Idle wake", "31m"],
    ] as const;
    for (const [title, status] of expected) {
      const row = (await screen.findByText(title)).closest("li")!;
      // The row shows before the lifecycle rows that mark it Woke arrive.
      expect(await within(row).findByRole("button", { name: "Dismiss Woke marker" })).toBeDefined();
      expect(within(row).getByText(status)).toBeDefined();
    }

    const pendingRow = screen.getByText("Pending wake").closest("li")!;
    fireEvent.click(within(pendingRow).getByRole("button", { name: "Dismiss Woke marker" }));
    await waitFor(() => expect(acknowledged).toEqual(["pending"]));
    expect(rendered.rpcCalls).toContainEqual({
      method: "acknowledgeWake",
      input: { threadId: "pending", expectedRevision: "wake-revision" },
    });
    await rendered.experimental_invalidateRpc(["lifecycle"]);
    await waitFor(() =>
      expect(
        within(screen.getByText("Pending wake").closest("li")!).queryByRole("button", { name: "Dismiss Woke marker" }),
      ).toBeNull(),
    );
    expect(within(screen.getByText("Pending wake").closest("li")!).getByText("Needs you")).toBeDefined();
    expect(rendered.navigateCalls.some((call) => call.method === "toThread")).toBe(false);

    const failedRow = screen.getByText("Failed wake").closest("li")!;
    fireEvent.click(within(failedRow).getByRole("button", { name: "Unpin Failed wake" }));
    await waitFor(() =>
      expect(rendered.sdkCalls).toContainEqual({ method: "threads.unpin", args: [{ threadId: "failed" }] }),
    );
    expect(acknowledged).toEqual(["pending"]);
    expect(within(failedRow).getByText("Failed")).toBeDefined();

    fireEvent.click(within(failedRow).getByRole("link", { name: "Failed wake" }));
    await waitFor(() => expect(acknowledged).toEqual(["pending", "failed"]));
    expect(rendered.linkCalls).toContainEqual({ href: "/projects/proj_1/threads/failed", split: false });
  });

  // Dismissing the marker is a correction, not navigation: the row stays put
  // with its real status, and nothing opens.
  it("dismisses the Woke marker without opening or navigating", async () => {
    const acknowledged: string[] = [];
    let navigated = 0;
    const now = Math.floor(Date.now() / 60_000) * 60_000;
    let lifecycleRows = [
      {
        threadId: "woke",
        settledAt: null,
        snoozedUntil: now - 1,
        revision: "wake-revision",
        snoozedAt: now - 60_000,
      },
    ];
    const rendered = renderSlot(
      inbox,
      { ...listProps, onNavigate: () => (navigated += 1) },
      {
        sidebarThreads: {
          status: "ready",
          threads: [
            thread({
              id: "woke",
              title: "Woke work",
              indicator: "unread-error",
              indicatorLabel: "Unread thread failed",
              updatedAt: now,
            }),
          ],
          projects: [{ id: "proj_1", name: "bb", isPersonal: false, href: "", settingsHref: "" }],
        },
        rpc: {
          listLifecycle: () => ({ rows: lifecycleRows }),
          acknowledgeWake: (input) => {
            acknowledged.push((input as { threadId: string }).threadId);
            lifecycleRows = [];
            return { ok: true };
          },
        },
      },
    );

    const row = (await screen.findByText("Woke work")).closest("li")!;
    const dismiss = await within(row).findByRole("button", {
      name: "Dismiss Woke marker",
    });
    expect(within(row).getByText("Failed")).toBeDefined();
    // The card's navigation anchor is a sibling of the controls, never their
    // ancestor, so no control ends up inside another control.
    expect(dismiss.closest("a")).toBeNull();
    expect(nestedInteractiveControls(row)).toEqual([]);

    fireEvent.click(dismiss);
    await waitFor(() => expect(acknowledged).toEqual(["woke"]));
    expect(navigated).toBe(0);
    expect([
      ...rendered.navigateCalls,
      ...rendered.linkCalls,
      ...rendered.sdkCalls,
      ...rendered.splitSourceCalls,
      ...rendered.threadActionCalls,
    ]).toEqual([]);

    await rendered.experimental_invalidateRpc(["lifecycle"]);
    const settled = () => screen.getByText("Woke work").closest("li")!;
    await waitFor(() =>
      expect(
        within(settled()).queryByRole("button", {
          name: "Dismiss Woke marker",
        }),
      ).toBeNull(),
    );
    expect(within(settled()).getByText("Failed")).toBeDefined();
    expect(navigated).toBe(0);
  });

  it("keeps a thread that slept past the Inactive threshold in Active until its Woke marker is dismissed", async () => {
    const storedSettings = { ...DEFAULT_SIDEBAR_SETTINGS, inactiveThreadsEnabled: true, inactiveAfterHours: 6 };
    localStorage.setItem("bb-sidebar:settings-cache:v1", JSON.stringify(storedSettings));
    const now = Date.now();
    const staleAt = now - 7 * 86_400_000;
    let lifecycleRows = [
      {
        threadId: "woke",
        revision: "wake-revision",
        settledAt: null,
        snoozedUntil: now - 1_000,
        snoozedAt: now - 5 * 86_400_000,
      },
    ];
    const rendered = renderReadyInbox({
      threads: [
        thread({ id: "woke", title: "Woke work", isUnread: false, updatedAt: staleAt }),
        thread({ id: "stale", title: "Stale work", isUnread: false, updatedAt: staleAt }),
      ],
      rpc: {
        getSidebarSettings: () => storedSettings,
        listLifecycle: () => ({ rows: lifecycleRows }),
        acknowledgeWake: () => {
          lifecycleRows = [];
          return { ok: true };
        },
      },
    });

    const active = await screen.findByRole("region", { name: "Active" });
    const row = (await within(active).findByText("Woke work")).closest("li")!;
    const dismiss = await within(row).findByRole("button", { name: "Dismiss Woke marker" });
    const inactive = screen.getByRole("region", { name: "Inactive" });
    expect(within(inactive).getByText("Inactive (1)")).toBeDefined();

    fireEvent.click(dismiss);
    await rendered.experimental_invalidateRpc(["lifecycle"]);
    await waitFor(() => expect(within(inactive).getByText("Inactive (2)")).toBeDefined());
    expect(screen.queryByRole("region", { name: "Active" })).toBeNull();
  });
});
it("keeps parked threads parked when opened and offers Resume with Undo", async () => {
  const resume = vi.fn(() => ({ ok: true, revision: "resume-revision" }));
  const park = vi.fn(() => ({ ok: true, reclaim: SETTLED_NOTHING }));
  const rendered = renderReadyInbox({
    threads: [thread({ id: "waiting", title: "Awaiting review", isPinned: true })],
    rpc: {
      listLifecycle: () => ({
        rows: [
          {
            threadId: "waiting",
            parkedAt: Date.now() - 5 * 86400000,
            settledAt: null,
            snoozedUntil: null,
            snoozedAt: null,
          },
        ],
      }),
      resume,
      park,
    },
  });
  const shelf = await screen.findByRole("region", { name: "Parked" });
  fireEvent.click(within(shelf).getByRole("button"));
  expect(within(shelf).getByText("Waiting 5d")).toBeDefined();
  fireEvent.click(within(shelf).getByRole("link", { name: "bb · Awaiting review" }));
  expect(resume).not.toHaveBeenCalled();
  expect(rendered.linkCalls).toContainEqual({ href: "/projects/proj_1/threads/waiting", split: false });
  fireEvent.click(within(shelf).getByRole("button", { name: "Resume thread" }));
  await waitFor(() => expect(resume).toHaveBeenCalled());
  const toast = toastMocks.success.mock.calls.find(([message]) => message === "Thread returned to the inbox");
  expect(toast).toBeDefined();
  act(() => toast![1].action.onClick());
  await waitFor(() =>
    expect(park).toHaveBeenCalledWith({
      threadId: "waiting",
      expectedRevision: "resume-revision",
      replyWhenSaved: true,
    }),
  );
});

it("holds manual returns out of Inactive without a Woke badge or moving pinned rows", async () => {
  const threads = [
    thread({ id: "old", title: "Returned", isUnread: false }),
    thread({ id: "pin", title: "Pinned return", isPinned: true }),
    thread({ id: "idle", title: "Still inactive", isUnread: false }),
  ];
  let rows = ["old", "pin"].map((threadId) => ({
    threadId,
    returnToken: threadId,
    settledAt: null,
    snoozedUntil: null,
    snoozedAt: null,
  }));
  const rendered = renderReadyInbox({
    threads,
    rpc: {
      getSidebarSettings: () => ({ ...DEFAULT_SIDEBAR_SETTINGS, inactiveThreadsEnabled: true }),
      listLifecycle: () => ({ rows }),
    },
  });
  const inactive = await screen.findByRole("region", { name: "Inactive" });
  await within(inactive).findByText("Inactive (1)");
  expect(within(screen.getByRole("region", { name: "Active" })).getByText("Returned")).toBeDefined();
  expect(within(screen.getByRole("region", { name: "Pinned" })).getByText("Pinned return")).toBeDefined();
  expect(screen.queryByRole("button", { name: "Dismiss Woke marker" })).toBeNull();
  expect(rendered.rpcCalls.some(({ method }) => method === "acknowledgeReturn")).toBe(false);
  // Another window opened the thread.
  rows = rows.filter((row) => row.threadId !== "old");
  await rendered.experimental_invalidateRpc(["lifecycle"]);
  await within(inactive).findByText("Inactive (2)");
  expect(screen.queryByText("Returned")).toBeNull();
});
