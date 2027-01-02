import { describe, expect, it } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderReadyInbox, defaultSidebarSettings, thread, loadInboxApp, inbox, listProps } from "./test-inbox";

await loadInboxApp();

describe("Compact project display", () => {
  it("gives compact titles their own line only in narrow windows with the setting on", async () => {
    let settings = {
      ...defaultSidebarSettings,
      threadDisplay: "compact-all",
      keepPinnedThreadsFull: true,
      inactiveThreadsEnabled: false,
    };
    const title = "Review notification settings on all supported platforms";
    const view = renderReadyInbox({
      threads: [
        thread({ id: "parent", title }),
        thread({ id: "child", title: "Investigate", parentThreadId: "parent" }),
        thread({ id: "pin", title: "Full card", isPinned: true }),
        thread({ id: "later", title: "Later" }),
      ],
      rpc: {
        getSidebarSettings: () => settings,
        listLifecycle: () => ({ rows: [{ threadId: "later", parkedAt: Date.now() }] }),
      },
    });
    const Inbox = inbox.component;
    const card = (name: string) => screen.getByText(name).closest<HTMLElement>("[data-parent-card]")!;
    fireEvent.click(await screen.findByRole("button", { name: "Parked (1)" }));
    view.rerender(<Inbox {...listProps} isCompactViewport />);
    await waitFor(() => expect(card(title).classList.contains("h-8")).toBe(true));
    settings = { ...settings, useTwoLinesOnPhones: true };
    await view.experimental_invalidateRpc(["sidebar-settings"]);
    await waitFor(() => expect(card(title).classList.contains("h-14")).toBe(true));
    expect(card("Later").classList.contains("h-14")).toBe(true);
    expect(card("Full card").classList.contains("h-14")).toBe(false);
    const parent = within(card(title));
    const label = parent.getByText("bb");
    expect(parent.getByText(title).classList.contains("truncate")).toBe(true);
    expect(label.parentElement?.contains(parent.getByText(title))).toBe(false);
    expect(label.parentElement?.contains(parent.getByRole("button", { name: /^1 child thread/ }))).toBe(true);
    expect(parent.queryByText("·")).toBeNull();
    settings = { ...settings, compactProjectIconOnly: true };
    await view.experimental_invalidateRpc(["sidebar-settings"]);
    await waitFor(() => expect(parent.getByText("bb").classList.contains("sr-only")).toBe(true));
    expect(card(title).querySelector("[data-letter]")).not.toBeNull();
    expect(within(card("Later")).getByText("bb").classList.contains("sr-only")).toBe(false);
    view.rerender(<Inbox {...listProps} />);
    expect(card(title).classList.contains("h-8")).toBe(true);
    expect(card("Later").classList.contains("h-8")).toBe(true);
    expect(parent.getByText("bb").classList.contains("sr-only")).toBe(true);
  });

  it.each(["full", "compact-working", "compact-all", "working-shelf"])(
    "updates project names without hiding icons or changing full cards (%s)",
    async (display) => {
      let settings = {
        ...defaultSidebarSettings,
        inactiveThreadsEnabled: false,
        threadDisplay: display === "working-shelf" ? "full" : display,
        workingShelf: display === "working-shelf",
        keepPinnedThreadsFull: true,
      };
      const view = renderReadyInbox({
        threads: [
          thread({ id: "working", title: "Working thread", indicator: "runtime", indicatorLabel: "Working" }),
          thread({ id: "pinned", title: "Full pinned thread", isPinned: true }),
          thread({ id: "parked", title: "Parked thread" }),
        ],
        projects: [{ id: "proj_1", name: "Sidebar project", isPersonal: false, href: "", settingsHref: "" }],
        rpc: {
          getSidebarSettings: () => settings,
          listLifecycle: () => ({ rows: [{ threadId: "parked", parkedAt: Date.now() }] }),
        },
      });
      fireEvent.click(await screen.findByRole("button", { name: "Parked (1)" }));
      const row = (title: string) => screen.getByText(title).closest("li")!;
      await waitFor(() => {
        expect(row("Working thread").querySelector(".h-8") !== null).toBe(display !== "full");
        expect(screen.getByText("Parked thread")).toBeDefined();
      });

      for (const compactProjectIconOnly of [true, false]) {
        settings = { ...settings, compactProjectIconOnly };
        await view.experimental_invalidateRpc(["sidebar-settings"]);
        await waitFor(() => {
          for (const title of ["Working thread", "Full pinned thread", "Parked thread"]) {
            const card = row(title);
            const iconOnly = compactProjectIconOnly && title === "Working thread" && display !== "full";
            expect(within(card).getByText("Sidebar project").classList.contains("sr-only")).toBe(iconOnly);
            expect(card.querySelector("[data-letter]")).not.toBeNull();
            if (iconOnly) expect(within(card).queryByText("·")).toBeNull();
            else if (title === "Parked thread") expect(within(card).getByText("·")).toBeDefined();
          }
        });
      }
    },
  );

  it("limits icon-only projects to Active, Pinned, and Working when all cards are compact", async () => {
    const now = Date.now();
    renderReadyInbox({
      threads: [
        thread({ id: "active", title: "Active thread", updatedAt: now }),
        thread({ id: "pinned", title: "Pinned thread", isPinned: true, updatedAt: now }),
        thread({ id: "working", title: "Working thread", indicator: "runtime", updatedAt: now }),
        thread({ id: "inactive", title: "Inactive thread", updatedAt: now - 7 * 60 * 60_000 }),
        thread({ id: "parked", title: "Parked thread", updatedAt: now }),
        thread({ id: "snoozed", title: "Snoozed thread", updatedAt: now }),
        thread({ id: "settled", title: "Settled thread", updatedAt: now }),
      ],
      projects: [{ id: "proj_1", name: "Sidebar project", isPersonal: false, href: "", settingsHref: "" }],
      rpc: {
        getSidebarSettings: () => ({
          ...defaultSidebarSettings,
          inactiveThreadsEnabled: true,
          threadDisplay: "compact-all",
          compactProjectIconOnly: true,
          workingShelf: true,
        }),
        listLifecycle: () => ({
          rows: [
            { threadId: "parked", parkedAt: now, settledAt: null, snoozedAt: null, snoozedUntil: null },
            { threadId: "snoozed", settledAt: null, snoozedAt: now, snoozedUntil: now + 86_400_000 },
            { threadId: "settled", settledAt: now, snoozedAt: null, snoozedUntil: null },
          ],
        }),
      },
    });
    for (const shelf of ["Inactive", "Parked", "Snoozed", "Settled"]) {
      const region = await screen.findByRole("region", { name: shelf });
      const collapsed = within(region).queryByRole("button", { expanded: false });
      if (collapsed) fireEvent.click(collapsed);
    }
    await waitFor(() => {
      for (const shelf of ["Active", "Pinned", "Working", "Inactive", "Parked", "Snoozed", "Settled"]) {
        const region = screen.getByRole("region", { name: shelf });
        const row = within(region).getByText(`${shelf} thread`).closest("li")!;
        const iconOnly = ["Active", "Pinned", "Working"].includes(shelf);
        expect(row.querySelector(".h-8")).not.toBeNull();
        expect(row.querySelector("[data-letter]")).not.toBeNull();
        expect(within(row).getByText("Sidebar project").classList.contains("sr-only")).toBe(iconOnly);
        expect(within(row).queryByText("·") !== null).toBe(!iconOnly);
      }
    });
  });
});
