// @vitest-environment jsdom
import { expect, it } from "vitest";
import { fireEvent, screen, within } from "@testing-library/react";
import { renderSlot } from "./test-slot";
import { inbox, thread, listProps, loadInboxApp } from "./test-inbox";
import { STORAGE_KEYS } from "./lib/storage-keys";

await loadInboxApp();

const sections = [
  { id: "sec_billing", name: "Billing", createdAt: 1, updatedAt: 1 },
  { id: "sec_search", name: "Search", createdAt: 2, updatedAt: 2 },
  { id: "sec_empty", name: "Empty", createdAt: 3, updatedAt: 3 },
];

function renderTopics() {
  return renderSlot(inbox, listProps, {
    sidebarThreads: {
      status: "ready",
      projects: [],
      sections,
      threads: [
        thread({ id: "thr_bill", title: "Invoice bug", sectionId: "sec_billing", isUnread: true }),
        thread({ id: "thr_bill_child", title: "Invoice child", parentThreadId: "thr_bill" }),
        thread({ id: "thr_bill_quiet", title: "Old refund", sectionId: "sec_billing" }),
        thread({ id: "thr_search", title: "Ranking idea", sectionId: "sec_search" }),
        thread({ id: "thr_loose", title: "Loose end", isUnread: true }),
      ],
    },
    rpc: { listLifecycle: () => ({ rows: [] }) },
  });
}

it("filters every shelf to the picked topics and keeps children with their root", () => {
  renderTopics();
  fireEvent.click(screen.getByRole("button", { name: "Topic scope: All topics" }));
  const grid = screen.getByRole("grid", { name: "Topics" });
  const rows = within(grid)
    .getAllByRole("row")
    .map((row) => row.getAttribute("aria-label"));
  // Topics with live rows come first; an empty topic stays pickable at the end.
  expect(rows).toEqual(["All topics", "Billing", "Search", "No topic", "Empty"]);
  fireEvent.click(within(grid).getByRole("row", { name: "Billing" }));
  expect(screen.getByRole("button", { name: "Topic scope: Billing" })).toBeDefined();
  expect(screen.getByText("Invoice bug")).toBeDefined();
  expect(screen.getByText("Old refund")).toBeDefined();
  expect(screen.queryByText("Ranking idea")).toBeNull();
  expect(screen.queryByText("Loose end")).toBeNull();
  fireEvent.click(within(grid).getByRole("row", { name: "No topic" }));
  expect(screen.getByText("Loose end")).toBeDefined();
  expect(screen.queryByText("Ranking idea")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Reset topic filter" }));
  expect(screen.getByText("Ranking idea")).toBeDefined();
});

it("groups Active by topic, folds quiet topics, and hides quiet rows behind a line", () => {
  localStorage.setItem(STORAGE_KEYS.activeSort.key, "topic");
  renderTopics();
  const billing = screen.getByRole("region", { name: "Billing topic" });
  expect(within(billing).getByText("Invoice bug")).toBeDefined();
  expect(within(billing).queryByText("Old refund")).toBeNull();
  fireEvent.click(within(billing).getByRole("button", { name: "1 quiet" }));
  expect(within(billing).getByText("Old refund")).toBeDefined();

  // Search has only a quiet thread, so it folds to its header.
  const search = screen.getByRole("region", { name: "Search topic" });
  const header = within(search).getByRole("button", { name: "Search (1)" });
  expect(header.getAttribute("aria-expanded")).toBe("false");
  expect(within(search).queryByText("Ranking idea")).toBeNull();
  fireEvent.click(header);
  expect(within(search).getByText("Ranking idea")).toBeDefined();

  const names = screen.getAllByRole("region", { name: / topic$/ }).map((region) => region.getAttribute("aria-label"));
  expect(names).toEqual(["Billing topic", "Search topic", "No topic topic"]);
});
