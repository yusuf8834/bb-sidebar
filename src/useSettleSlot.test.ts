// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { expect, it } from "vitest";
import { sidebarThread } from "./test-fixtures";
import { useSettleSlot } from "./useSettleSlot";

type Rows = Parameters<typeof useSettleSlot>[0];
function rows(overrides: Partial<Rows>): Rows {
  return {
    pinned: [],
    orderedInbox: [],
    working: [],
    inactive: [],
    parked: [],
    snoozed: [],
    settled: [],
    ...overrides,
  };
}

const a = sidebarThread({ id: "a" });
const b = sidebarThread({ id: "b" });
const c = sidebarThread({ id: "c" });

it("holds the original pin through unpin and settlement while other rows update", () => {
  const pin = { ...b, isPinned: true };
  const { result, rerender } = renderHook(useSettleSlot, { initialProps: rows({ pinned: [a, pin, c] }) });
  const exit = new AbortController();
  act(() => result.current.reserveSettleSlot(b.id, exit.signal));
  rerender(rows({ pinned: [a, c], orderedInbox: [b] }));
  expect(result.current.pinned).toEqual([a, pin, c]);
  expect(result.current.orderedInbox).toEqual([]);

  const updated = { ...c, title: "New title" };
  const live = rows({ pinned: [a, updated], settled: [b] });
  rerender(live);
  expect(result.current.pinned).toEqual([a, pin, updated]);
  expect(result.current.settled).toEqual([]);
  act(() => exit.abort());
  expect(result.current.pinned).toEqual([a, updated]);
  expect(result.current.settled).toEqual([b]);
});

it("does not bring back a thread that left the filter during its exit", () => {
  const { result, rerender } = renderHook(useSettleSlot, { initialProps: rows({ parked: [a, b] }) });
  act(() => result.current.reserveSettleSlot(b.id, new AbortController().signal));
  rerender(rows({ parked: [a] }));
  expect(result.current.parked).toEqual([a]);
});

it("an earlier dismissal cannot release a newer exit", () => {
  const { result, rerender } = renderHook(useSettleSlot, { initialProps: rows({ orderedInbox: [a, b, c] }) });
  const first = new AbortController();
  const second = new AbortController();
  act(() => result.current.reserveSettleSlot(a.id, first.signal));
  act(() => result.current.reserveSettleSlot(b.id, second.signal));
  act(() => first.abort());
  rerender(rows({ orderedInbox: [a, c], settled: [b] }));
  expect(result.current.orderedInbox).toEqual([a, b, c]);
  act(() => second.abort());
  expect(result.current.orderedInbox).toEqual([a, c]);
});
