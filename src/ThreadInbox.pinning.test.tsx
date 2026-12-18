// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderSlot } from "./test-slot";
import { inbox, thread, listProps, render, toastMocks, loadInboxApp } from "./test-inbox";

vi.mock("sonner", async () => (await import("./test-inbox")).sonnerMock());

await loadInboxApp();

describe("ThreadInbox", () => {
  it.each(["hover", "menu"])("leaves failed %s unpin feedback to the host action", async (source) => {
    const rendered = renderSlot(inbox, listProps, {
      sidebarThreads: {
        status: "ready",
        threads: [thread({ id: "pin", title: "Still pinned", isPinned: true })],
        projects: [],
      },
      sdk: {
        threads: {
          unpin: async () => {
            throw new Error("unpin update failed");
          },
        },
      },
    });
    if (source === "hover") {
      fireEvent.click(await screen.findByRole("button", { name: "Unpin Still pinned" }));
    } else {
      fireEvent.contextMenu(await screen.findByText("Still pinned"));
      fireEvent.click(within(await screen.findByRole("menu", { name: "Thread actions" })).getByText("Unpin"));
    }
    await waitFor(() =>
      expect(toastMocks.error).toHaveBeenCalledExactlyOnceWith("Failed to unpin thread.", {
        description: "unpin update failed",
      }),
    );
    expect(rendered.sdkCalls).toEqual([{ method: "threads.unpin", args: [{ threadId: "pin" }] }]);
    expect(within(screen.getByRole("region", { name: "Pinned" })).getByText("Still pinned")).toBeDefined();
  });

  it("unpins a pinned row from its hover action", async () => {
    const rendered = render([thread({ id: "pin", title: "Pinned work", isPinned: true })]);

    fireEvent.click(await screen.findByRole("button", { name: "Unpin Pinned work" }));
    await waitFor(() =>
      expect(rendered.sdkCalls).toContainEqual({ method: "threads.unpin", args: [{ threadId: "pin" }] }),
    );
  });

  it.each(["Active", "Settled", "Snoozed", "Parked"])(
    "pins a thread from %s through the lifecycle RPC",
    async (shelf) => {
      const now = Date.now();
      const rendered = renderSlot(inbox, listProps, {
        sidebarThreads: {
          status: "ready",
          threads: [thread({ id: "to-pin", title: "Pin this thread" })],
          projects: [{ id: "proj_1", name: "bb", isPersonal: false, href: "", settingsHref: "" }],
        },
        rpc: {
          listLifecycle: () => ({
            rows:
              shelf === "Active"
                ? []
                : [
                    {
                      threadId: "to-pin",
                      parkedAt: shelf === "Parked" ? now : null,
                      settledAt: shelf === "Settled" ? now : null,
                      settledOverride: shelf === "Settled" ? "settled" : null,
                      snoozedUntil: shelf === "Snoozed" ? now + 60_000 : null,
                      snoozedAt: shelf === "Snoozed" ? now : null,
                    },
                  ],
          }),
          pin: () => ({ ok: true }),
        },
      });
      const section = await screen.findByRole("region", { name: shelf });
      if (shelf !== "Active") {
        fireEvent.click(within(section).getByRole("button", { expanded: false }));
      }
      fireEvent.contextMenu(within(section).getByText("Pin this thread"));
      fireEvent.click(
        within(await screen.findByRole("menu", { name: "Thread actions" })).getByRole("menuitem", { name: "Pin" }),
      );

      await waitFor(() =>
        expect(rendered.rpcCalls).toContainEqual({
          method: "pin",
          input: { threadId: "to-pin" },
        }),
      );
      expect(
        rendered.sdkCalls.filter((call) => call.method === "threads.pin" || call.method === "threads.unpin"),
      ).toEqual([]);
    },
  );

  it("reports a failed pin and keeps the thread on its shelf", async () => {
    renderSlot(inbox, listProps, {
      sidebarThreads: {
        status: "ready",
        threads: [thread({ id: "to-pin", title: "Still settled" })],
        projects: [{ id: "proj_1", name: "bb", isPersonal: false, href: "", settingsHref: "" }],
      },
      rpc: {
        listLifecycle: () => ({
          rows: [
            {
              threadId: "to-pin",
              settledAt: Date.now(),
              settledOverride: "settled",
              snoozedUntil: null,
              snoozedAt: null,
            },
          ],
        }),
        pin: () => {
          throw new Error("pin update failed");
        },
      },
    });
    const section = await screen.findByRole("region", { name: "Settled" });
    fireEvent.click(within(section).getByRole("button", { expanded: false }));
    fireEvent.contextMenu(within(section).getByText("Still settled"));
    fireEvent.click(
      within(await screen.findByRole("menu", { name: "Thread actions" })).getByRole("menuitem", { name: "Pin" }),
    );

    await waitFor(() =>
      expect(toastMocks.error).toHaveBeenCalledWith("Could not pin thread", {
        className: "bb-sidebar-toast",
        description: "pin update failed",
      }),
    );
    expect(within(section).getByText("Still settled")).toBeDefined();
    expect(screen.queryByRole("region", { name: "Pinned" })).toBeNull();
  });

  it("files a pinned thread by its explicit shelf choice, not by automatic settle", async () => {
    const now = Date.now();
    renderSlot(inbox, listProps, {
      sidebarThreads: {
        status: "ready",
        threads: [
          thread({ id: "auto", title: "Pinned auto", isPinned: true }),
          thread({ id: "manual", title: "Pinned manual", isPinned: true }),
          thread({ id: "snoozed", title: "Pinned snooze", isPinned: true }),
        ],
        projects: [{ id: "proj_1", name: "bb", isPersonal: false, href: "", settingsHref: "" }],
      },
      rpc: {
        evaluateAutoSettle: () => ({ changedThreadIds: [] }),
        listLifecycle: () => ({
          rows: [
            {
              threadId: "auto",
              settledAt: now,
              settledOverride: null,
              snoozedUntil: null,
              snoozedAt: null,
            },
            {
              threadId: "manual",
              settledAt: now,
              settledOverride: "settled" as const,
              snoozedUntil: null,
              snoozedAt: null,
            },
            {
              threadId: "snoozed",
              settledAt: null,
              settledOverride: null,
              snoozedUntil: now + 60_000,
              snoozedAt: now,
            },
          ],
        }),
      },
    });

    // Every pinned thread shows in Pinned until the lifecycle rows arrive. A
    // manual Settle's row still wins while bb's unpin propagates; a snooze
    // keeps the pin for good.
    expect(await screen.findByRole("region", { name: "Settled" })).toBeDefined();
    expect(await screen.findByRole("region", { name: "Snoozed" })).toBeDefined();
    const pinned = screen.getByRole("region", { name: "Pinned" });
    expect(within(pinned).getByText("Pinned auto")).toBeDefined();
    expect(within(pinned).queryByText("Pinned manual")).toBeNull();
    expect(within(pinned).queryByText("Pinned snooze")).toBeNull();
  });

  it.each(["park", "snooze"])("returns a pinned thread to its pinned slot when its %s ends", async (method) => {
    const now = Date.now();
    const shelved = {
      threadId: "b",
      parkedAt: method === "park" ? now : null,
      settledAt: null,
      settledOverride: null,
      snoozedUntil: method === "snooze" ? now + 60_000 : null,
      snoozedAt: method === "snooze" ? now : null,
    };
    let rows: (typeof shelved)[] = [shelved];
    const rendered = renderSlot(inbox, listProps, {
      sidebarThreads: {
        status: "ready",
        threads: [
          thread({ id: "a", title: "Pin A", isPinned: true, pinSortKey: "a" }),
          thread({ id: "b", title: "Pin B", isPinned: true, pinSortKey: "b" }),
          thread({ id: "c", title: "Pin C", isPinned: true, pinSortKey: "c" }),
        ],
        projects: [{ id: "proj_1", name: "bb", isPersonal: false, href: "", settingsHref: "" }],
      },
      rpc: { listLifecycle: () => ({ rows }) },
    });

    const shelf = await screen.findByRole("region", { name: method === "park" ? "Parked" : "Snoozed" });
    fireEvent.click(within(shelf).getByRole("button", { expanded: false }));
    expect(within(shelf).getByText("Pin B")).toBeDefined();
    // Explicit Unpin stays reachable while the thread waits on its shelf.
    fireEvent.contextMenu(within(shelf).getByText("Pin B"));
    expect(await screen.findByRole("menuitem", { name: "Unpin" })).toBeDefined();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    const titles = () =>
      within(screen.getByRole("region", { name: "Pinned" }))
        .getAllByText(/^Pin [ABC]$/)
        .map((node) => node.textContent);
    expect(titles()).toEqual(["Pin A", "Pin C"]);

    // Resume and Undo clear the row; a timed wake leaves an expired snooze.
    rows = method === "park" ? [] : [{ ...shelved, snoozedUntil: now - 1 }];
    await rendered.experimental_invalidateRpc(["lifecycle"]);
    await waitFor(() => expect(titles()).toEqual(["Pin A", "Pin B", "Pin C"]));
    expect(screen.queryByRole("region", { name: method === "park" ? "Parked" : "Snoozed" })).toBeNull();
  });
});
