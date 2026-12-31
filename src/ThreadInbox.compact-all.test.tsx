import { describe, expect, it } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { PluginSidebarThread } from "@get-bb/plugin-sdk/app";
import { renderReadyInbox, defaultSidebarSettings, thread, loadInboxApp, SETTLED_NOTHING } from "./test-inbox";

await loadInboxApp();

const projects = [{ id: "proj_1", name: "bb", isPersonal: false, href: "", settingsHref: "" }];
const card = (title: string) => screen.getByRole("link", { name: title }).closest("[data-parent-card]") as HTMLElement;
const folded = (title: string) => card(title).classList.contains("h-8");

function renderCompactAll(
  threads: PluginSidebarThread[],
  {
    rows = [],
    ...settings
  }: {
    rows?: unknown[];
    compactPinnedThreads?: boolean;
    keepPinnedThreadsFull?: boolean;
    keepWokeThreadsFull?: boolean;
  } = {},
  on: { acknowledgeWake?: (threadId: string) => void; settle?: (threadId: string) => void } = {},
) {
  return renderReadyInbox({
    threads,
    projects,
    rpc: {
      getSidebarSettings: () => ({
        ...defaultSidebarSettings,
        inactiveThreadsEnabled: false,
        threadDisplay: "compact-all",
        compactWorkingThreads: true,
        ...settings,
      }),
      listLifecycle: () => ({ rows }),
      acknowledgeWake: (input) => {
        on.acknowledgeWake?.((input as { threadId: string }).threadId);
        return { ok: true };
      },
      settle: (input) => {
        on.settle?.((input as { threadId: string }).threadId);
        return { ok: true, revision: "settle-revision", reclaim: SETTLED_NOTHING };
      },
    },
  });
}

describe("Compact all threads", () => {
  it("keeps every Active and Pinned thread on one line with its signals", async () => {
    renderCompactAll([
      thread({ id: "idle", title: "Idle work" }),
      thread({ id: "busy", title: "Busy work", indicator: "runtime", indicatorLabel: "Working" }),
      thread({ id: "asking", title: "Asking work", indicator: "waiting-for-input", hasPendingInteraction: true }),
      thread({ id: "unread", title: "Unread work", isUnread: true }),
      thread({ id: "pinned", title: "Pinned work", isPinned: true, pinnedAt: 1, pinSortKey: "a" }),
      thread({ id: "parent", title: "Parent work" }),
      thread({ id: "child", title: "Child work", parentThreadId: "parent" }),
    ]);
    await screen.findByRole("link", { name: "Idle work" });
    await waitFor(() => expect(folded("Idle work")).toBe(true));
    for (const title of ["Busy work", "Asking work", "Unread work", "Pinned work", "Parent work"]) {
      expect(folded(title)).toBe(true);
    }
    // Needs-attention and unread stay one line, with their status and weight.
    expect(within(card("Asking work")).getByText(/Needs you|Waiting/)).toBeDefined();
    expect(within(card("Unread work")).getByText("Unread work").className).toContain("font-medium");
    expect(within(card("Parent work")).getByRole("button", { name: /^1 child thread/ })).toBeDefined();
    // The unpin control waits for hover on a one-line row, as on full cards.
    const unpin = within(card("Pinned work")).getByRole("button", { name: "Unpin Pinned work" });
    expect(unpin.className).toContain("opacity-0");
    expect(unpin.className).toContain("group-hover/card:opacity-100");
    // It is drawn over the age instead of holding an empty slot beside it:
    // out of flow, with hover or keyboard focus fading the age under it.
    const swap = unpin.closest("[data-status-swap]") as HTMLElement;
    const [action, age] = Array.from(swap.children) as HTMLElement[];
    expect(action.contains(unpin)).toBe(true);
    expect(action.className).toContain("absolute");
    expect(age.textContent).not.toBe("");
    expect(age.className).toContain("[@media(hover:hover)]:group-hover/card:opacity-0");
    expect(age.className).toContain("[@media(hover:hover)]:group-has-[:focus-visible]/status-swap:opacity-0");
    // Faded only, so assistive tech still reads the age.
    expect(age.hasAttribute("hidden")).toBe(false);
    expect(age.getAttribute("aria-hidden")).toBeNull();
    // Touch has no hover: the control returns to the flow, beside the age.
    expect(action.className).toContain("[@media(hover:none)]:static");
    expect(swap.className).toContain("[@media(hover:none)]:gap-1.5");
    // An unpinned row has no control, so its age gets no wrapper.
    expect(card("Idle work").querySelector("[data-status-swap]")).toBeNull();
    expect(screen.queryByText("Child work")).toBeNull();
  });

  it("swaps the provider icon for Settle on rows that can settle", async () => {
    const settled: string[] = [];
    renderCompactAll(
      [
        thread({ id: "idle", title: "Idle work" }),
        thread({ id: "busy", title: "Busy work", indicator: "runtime", indicatorLabel: "Working" }),
        thread({ id: "asking", title: "Asking work", indicator: "waiting-for-input", hasPendingInteraction: true }),
      ],
      {},
      { settle: (threadId) => settled.push(threadId) },
    );
    await screen.findByRole("link", { name: "Idle work" });
    await waitFor(() => expect(folded("Idle work")).toBe(true));
    for (const title of ["Busy work", "Asking work"]) {
      expect(within(card(title)).queryByRole("button", { name: "Settle thread" })).toBeNull();
      expect(card(title).querySelector("[data-settle-swap]")).toBeNull();
    }
    const button = within(card("Idle work")).getByRole("button", { name: "Settle thread" });
    const [icon, action] = Array.from(button.closest("[data-settle-swap]")!.children) as HTMLElement[];
    // settle-button.css finds both by this order and nesting.
    expect(within(icon).getByRole("img")).toBeDefined();
    expect(button.parentElement).toBe(action);
    expect(icon.className).toContain("[@media(hover:hover)]:group-hover/card:opacity-0");
    // At rest the unseen button leaves clicks to the row's link.
    expect(action.classList.contains("pointer-events-none")).toBe(true);
    expect(action.classList.contains("opacity-0")).toBe(true);
    expect(action.className).toContain("group-hover/card:pointer-events-auto");
    expect(action.className).toContain("has-[:focus-visible]:opacity-100");
    // Touch has no hover: the button sits beside the icon.
    expect(action.className).toContain("[@media(hover:none)]:static");
    fireEvent.click(button);
    await waitFor(() => expect(settled).toEqual(["idle"]));
  });

  it.each([false, true])("keeps pinned threads full only when asked (%s)", async (keepPinnedThreadsFull) => {
    renderCompactAll(
      [
        thread({ id: "active", title: "Active work" }),
        thread({ id: "pinned", title: "Pinned work", isPinned: true, pinnedAt: 1, pinSortKey: "a" }),
      ],
      { keepPinnedThreadsFull },
    );
    await screen.findByRole("link", { name: "Pinned work" });
    await waitFor(() => expect(folded("Active work")).toBe(true));
    expect(folded("Pinned work")).toBe(!keepPinnedThreadsFull);
  });

  it.each([false, true])("keeps woken threads full only when asked (%s)", async (keepWokeThreadsFull) => {
    const now = Date.now();
    const acknowledged: string[] = [];
    renderCompactAll(
      [
        thread({ id: "woke", title: "Woke work", updatedAt: now - 31 * 60_000 }),
        thread({ id: "other", title: "Other" }),
      ],
      {
        keepWokeThreadsFull,
        rows: [
          {
            threadId: "woke",
            revision: "wake-revision",
            settledAt: null,
            snoozedUntil: now - 1,
            snoozedAt: now - 60_000,
          },
        ],
      },
      { acknowledgeWake: (threadId) => acknowledged.push(threadId) },
    );
    const marker = await screen.findByRole("button", { name: "Dismiss Woke marker" });
    await waitFor(() => expect(folded("Other")).toBe(true));
    expect(folded("Woke work")).toBe(!keepWokeThreadsFull);
    expect(card("Woke work").contains(marker)).toBe(true);
    fireEvent.click(marker);
    await waitFor(() => expect(acknowledged).toEqual(["woke"]));
  });

  it.each(["full", "compact-working"] as const)(
    "shows pinned threads on one line when compactPinnedThreads is on (%s)",
    async (threadDisplay) => {
      const now = Date.now();
      renderReadyInbox({
        threads: [
          thread({ id: "active-idle", title: "Active idle" }),
          thread({ id: "active-busy", title: "Active busy", indicator: "runtime", indicatorLabel: "Working" }),
          thread({ id: "pinned-idle", title: "Pinned idle", isPinned: true, pinnedAt: 1, pinSortKey: "a" }),
          thread({
            id: "pinned-busy",
            title: "Pinned busy",
            isPinned: true,
            pinnedAt: 2,
            pinSortKey: "b",
            indicator: "runtime",
            indicatorLabel: "Working",
          }),
          thread({
            id: "pinned-asking",
            title: "Pinned asking",
            isPinned: true,
            pinnedAt: 3,
            pinSortKey: "c",
            indicator: "waiting-for-input",
            hasPendingInteraction: true,
          }),
          thread({
            id: "pinned-unread",
            title: "Pinned unread",
            isPinned: true,
            pinnedAt: 4,
            pinSortKey: "d",
            isUnread: true,
          }),
          thread({ id: "pinned-woke", title: "Pinned woke", isPinned: true, pinnedAt: 5, pinSortKey: "e" }),
          thread({ id: "pinned-parent", title: "Pinned parent", isPinned: true, pinnedAt: 6, pinSortKey: "f" }),
          thread({
            id: "pinned-child",
            title: "Pinned child",
            parentThreadId: "pinned-parent",
            indicator: "waiting-for-input",
            hasPendingInteraction: true,
          }),
        ],
        projects,
        rpc: {
          getSidebarSettings: () => ({
            ...defaultSidebarSettings,
            inactiveThreadsEnabled: false,
            threadDisplay,
            compactWorkingThreads: threadDisplay !== "full",
            compactPinnedThreads: true,
            compactProjectIconOnly: true,
            showRunningChildrenWhenCollapsed: true,
          }),
          listLifecycle: () => ({
            rows: [
              {
                threadId: "pinned-woke",
                revision: "wake-revision",
                settledAt: null,
                snoozedUntil: now - 1,
                snoozedAt: now - 60_000,
              },
            ],
          }),
        },
      });
      await screen.findByRole("link", { name: "Pinned idle" });
      await waitFor(() => expect(folded("Pinned idle")).toBe(true));
      for (const title of [
        "Pinned idle",
        "Pinned busy",
        "Pinned asking",
        "Pinned unread",
        "Pinned woke",
        "Pinned parent",
      ]) {
        expect(folded(title)).toBe(true);
      }
      expect(folded("Active idle")).toBe(false);
      expect(folded("Active busy")).toBe(threadDisplay === "compact-working");
      expect(within(card("Pinned idle")).getByRole("button", { name: "Unpin Pinned idle" })).toBeDefined();
      expect(within(card("Pinned asking")).getByText(/Needs you|Waiting/)).toBeDefined();
      expect(within(card("Pinned unread")).getByText("Pinned unread").className).toContain("font-medium");
      expect(within(card("Pinned woke")).getByRole("button", { name: "Dismiss Woke marker" })).toBeDefined();
      expect(
        within(card("Pinned parent")).getByRole("button", { name: /1 child thread.*1 needs? you/i }),
      ).toBeDefined();
      expect(screen.queryByText("Pinned child")).toBeNull();
      expect(within(card("Pinned idle")).getByText("bb").classList.contains("sr-only")).toBe(true);
      expect(within(card("Active idle")).getByText("bb").classList.contains("sr-only")).toBe(false);
    },
  );

  it("ignores compactPinnedThreads when Compact all keeps pinned threads full", async () => {
    renderCompactAll(
      [
        thread({ id: "active", title: "Active work" }),
        thread({ id: "pinned", title: "Pinned work", isPinned: true, pinnedAt: 1, pinSortKey: "a" }),
      ],
      { keepPinnedThreadsFull: true, compactPinnedThreads: true },
    );
    await screen.findByRole("link", { name: "Pinned work" });
    await waitFor(() => expect(folded("Active work")).toBe(true));
    expect(folded("Pinned work")).toBe(false);
  });

  // bb numbers compact cards and shelf rows too; each announces the key it shows.
  it("announces the jump key on compact cards and shelf rows", async () => {
    renderReadyInbox({
      threads: [thread({ id: "compact", title: "Compact work" }), thread({ id: "settled", title: "Settled work" })],
      projects,
      sidebarShortcuts: {
        compact: { label: "⌘1", ariaKeyshortcuts: "Meta+1" },
        settled: { label: "⌘2", ariaKeyshortcuts: "Meta+2" },
      },
      rpc: {
        getSidebarSettings: () => ({
          ...defaultSidebarSettings,
          inactiveThreadsEnabled: false,
          threadDisplay: "compact-all",
        }),
        listLifecycle: () => ({
          rows: [{ threadId: "settled", settledAt: Date.now(), snoozedUntil: null, snoozedAt: null }],
        }),
      },
    });
    await waitFor(() => expect(folded("Compact work")).toBe(true));
    expect(screen.getByRole("link", { name: "Compact work" }).getAttribute("aria-keyshortcuts")).toBe(
      "Meta+1 Alt+ArrowUp Alt+ArrowDown",
    );
    const settled = await screen.findByRole("region", { name: "Settled" });
    const toggle = within(settled).queryByRole("button", { expanded: false });
    if (toggle) fireEvent.click(toggle);
    const row = await within(settled).findByRole("link", { name: /Settled work/ });
    expect(row.getAttribute("aria-keyshortcuts")).toBe("Meta+2");
  });
});
