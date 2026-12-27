import { describe, expect, it, onTestFinished, vi } from "vitest";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderSlot } from "./test-slot";
import {
  renderReadyInbox,
  inbox,
  defaultSidebarSettings,
  thread,
  listProps,
  deferred,
  loadInboxApp,
  rowLinks,
  pinnedOrderResponse,
  pinnedReorders,
  startDrag,
} from "./test-inbox";

await loadInboxApp();

async function renderDragTargets() {
  const rendered = renderReadyInbox({
    threads: [thread({ id: "a", title: "Pin A", isPinned: true }), thread({ id: "b", title: "Pin B", isPinned: true })],
  });

  const card = await screen.findByRole("link", { name: "Pin A" });
  const target = screen.getByText("Pin B").closest("li")!;
  return { rendered, card, target };
}

describe("ThreadInbox", () => {
  it.each(["Pinned", "Active", "Working", "Inactive", "Snoozed", "Parked", "Settled"])(
    "hands bb the thread ID for composer and split drags from %s",
    async (shelf) => {
      const now = Date.now();
      const id = "thr_source";
      const rendered = renderReadyInbox({
        threads: [
          thread({
            id,
            title: "Drag me",
            isPinned: shelf === "Pinned",
            indicator: shelf === "Working" ? "runtime" : "none",
            updatedAt: shelf === "Inactive" ? now - 86_400_000 : now,
          }),
        ],
        projects: [],
        rpc: {
          getSidebarSettings: () => ({ ...defaultSidebarSettings, inactiveThreadsEnabled: true, workingShelf: true }),
          listLifecycle: () => ({
            rows: [
              {
                threadId: id,
                parkedAt: shelf === "Parked" ? now : null,
                settledAt: shelf === "Settled" ? now : null,
                snoozedAt: shelf === "Snoozed" ? now : null,
                snoozedUntil: shelf === "Snoozed" ? now + 60_000 : null,
              },
            ],
          }),
        },
      });
      const region = within(await screen.findByRole("region", { name: shelf }));
      const collapsed = region.queryByRole("button", { expanded: false });
      if (collapsed) fireEvent.click(collapsed);
      const source = await region.findByRole("link", { name: "Drag me" });
      fireEvent.pointerDown(source, { button: 0, pointerId: 1 });
      fireEvent.pointerMove(document, { buttons: 1, pointerId: 1, clientX: 100 });
      fireEvent.pointerUp(document, { pointerId: 1, clientX: 100 });
      expect(rendered.splitSourceCalls).toEqual([{ threadId: id }]);
      expect(source.draggable).toBe(false);
      expect(rendered.linkCalls).toEqual([]);
    },
  );

  it("retains attention root across reorder", async () => {
    window.localStorage.setItem("bb-sidebar:shelf-expansion:v1", JSON.stringify({ pinned: true }));
    const pending = deferred<ReturnType<typeof pinnedOrderResponse>>();
    let reorderInput: unknown = null;
    const rendered = renderSlot(
      inbox,
      { ...listProps, activeThreadId: null },
      {
        sidebarThreads: {
          status: "ready",
          threads: [
            thread({ id: "attention-root", title: "Attention root", isPinned: true }),
            thread({ id: "idle-root", title: "Idle root", isPinned: true }),
            thread({
              id: "attention-child",
              title: "Attention child",
              parentThreadId: "attention-root",
              indicator: "waiting-for-input",
            }),
          ],
          projects: [{ id: "proj_1", name: "bb", isPersonal: false, href: "", settingsHref: "" }],
        },
        rpc: {
          getSidebarSettings: () => defaultSidebarSettings,
          listLifecycle: () => ({ rows: [] }),
        },
        sdk: {
          threads: {
            reorderPinned: (input) => {
              reorderInput = input;
              return pending.promise;
            },
          },
        },
      },
    );
    await waitFor(() => {
      expect(rendered.rpcCalls.some((call) => call.method === "getSidebarSettings")).toBe(true);
      expect(rendered.rpcCalls.some((call) => call.method === "listLifecycle")).toBe(true);
    });
    const pinned = screen.getByRole("region", { name: "Pinned" });
    expect(rowLinks(pinned).map((row) => row.getAttribute("aria-label"))).toEqual(["Attention root", "Idle root"]);
    expect(within(pinned).getByRole("button", { name: /^1 child thread/, expanded: false })).toBeDefined();
    const card = within(pinned).getByRole("link", { name: "Attention root" });
    const target = within(pinned).getByRole("link", { name: "Idle root" }).closest("li")!;
    const drag = startDrag(card, target);
    expect(card.closest("ul")!.hasAttribute("data-drag-preview")).toBe(true);
    expect(rowLinks(pinned).map((row) => row.getAttribute("aria-label"))).toEqual(["Idle root", "Attention root"]);
    expect(within(pinned).getByRole("link", { name: "Open child thread: Attention child, Needs you" })).toBeDefined();
    drag.drop();
    await waitFor(() =>
      expect(reorderInput).toEqual({
        threadId: "attention-root",
        previousThreadId: "idle-root",
        nextThreadId: null,
      }),
    );
    fireEvent.click(within(pinned).getByRole("button", { name: /^Pinned/, expanded: true }));
    expect(rowLinks(pinned).map((row) => row.getAttribute("aria-label"))).toEqual(["Attention root"]);
    expect(within(pinned).queryByRole("link", { name: "Idle root" })).toBeNull();
    expect(within(pinned).getByRole("link", { name: "Open child thread: Attention child, Needs you" })).toBeDefined();
    await act(async () => {
      pending.resolve(pinnedOrderResponse(["idle-root", "attention-root"]));
      await pending.promise;
    });
    expect(rowLinks(pinned).map((row) => row.getAttribute("aria-label"))).toEqual(["Attention root"]);
    expect(within(pinned).getByRole("link", { name: "Open child thread: Attention child, Needs you" })).toBeDefined();
    fireEvent.click(within(pinned).getByRole("button", { name: /^Pinned/, expanded: false }));
    expect(rowLinks(pinned).map((row) => row.getAttribute("aria-label"))).toEqual(["Idle root", "Attention root"]);
    expect(within(pinned).getByRole("link", { name: "Open child thread: Attention child, Needs you" })).toBeDefined();
  });

  it.each(
    [true, false].flatMap((pinned) =>
      ["down", "up"].flatMap((direction) =>
        [60, 120].map((neighbourHeight) => ({ pinned, direction, neighbourHeight })),
      ),
    ),
  )(
    "crosses the row midpoint without oscillation: $pinned/$direction/$neighbourHeight",
    async ({ pinned, direction, neighbourHeight }) => {
      const movingId = direction === "down" ? "a" : "b";
      const neighbourId = movingId === "a" ? "b" : "a";
      const finalOrder = ["b", "a"];
      const rendered = renderReadyInbox({
        threads: [
          thread({ id: "a", title: "Row A", isPinned: pinned }),
          thread({ id: "b", title: "Row B", isPinned: pinned }),
        ],
        rpc: {
          listInboxOrder: () => ({ inboxThreadIds: ["a", "b"] }),
          reorderInbox: () => ({ inboxThreadIds: finalOrder }),
        },
        sdk: { threads: { reorderPinned: async () => pinnedOrderResponse(finalOrder) } },
      });
      const card = await screen.findByRole("link", { name: movingId === "a" ? "Row A" : "Row B" });
      const list = card.closest("ul")!;
      const rows = Array.from(list.children) as HTMLElement[];
      const scroll = list.parentElement!;
      let frame: FrameRequestCallback | undefined;
      const checkScroll = direction === "down" && neighbourHeight === 120;
      if (checkScroll) {
        scroll.style.overflowY = "auto";
        Object.defineProperty(scroll, "scrollHeight", { configurable: true, value: 500 });
        Object.defineProperty(scroll, "clientHeight", { configurable: true, value: 140 });
        vi.spyOn(scroll, "getBoundingClientRect").mockReturnValue({
          top: 0,
          bottom: 140,
          left: 0,
          right: 200,
        } as DOMRect);
        const animationFrame = vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
          frame = callback;
          return 1;
        });
        onTestFinished(() => animationFrame.mockRestore());
      }
      const id = (row: Element) => row.querySelector<HTMLElement>("[data-sidebar-thread-id]")!.dataset.sidebarThreadId!;
      const height = (row: Element) => (id(row) === movingId ? 60 : neighbourHeight);
      const rect = (row: Element) => {
        const ordered = Array.from(list.children);
        const top = ordered.slice(0, ordered.indexOf(row)).reduce((sum, r) => sum + height(r), 0) - scroll.scrollTop;
        return {
          top,
          bottom: top + height(row),
          height: height(row),
          left: 0,
          right: 200,
          width: 200,
          x: 0,
          y: top,
          toJSON: () => ({}),
        };
      };
      for (const row of rows) vi.spyOn(row, "getBoundingClientRect").mockImplementation(() => rect(row));
      vi.mocked(document.elementFromPoint).mockImplementation(
        (_x, y) => rows.find((row) => y >= rect(row).top && y < rect(row).bottom) ?? null,
      );
      const neighbour = rows.find((row) => id(row) === neighbourId)!;
      const start = rect(card.closest("li")!).top + 30;
      const boundary = direction === "down" ? rect(neighbour).top + 1 : rect(neighbour).bottom - 1;
      const move = (y: number) => fireEvent.pointerMove(window, { buttons: 1, clientX: 20, clientY: y, pointerId: 1 });
      const order = () => Array.from(list.children).map(id);
      fireEvent.pointerDown(card, { button: 0, clientX: 20, clientY: start, pointerId: 1 });
      const midpoint = rect(neighbour).top + neighbourHeight / 2;
      const step = direction === "down" ? 1 : -1;
      move(boundary);
      expect(order()).toEqual(["a", "b"]);
      expect(neighbour.querySelector("[data-nest-drop-target]")).not.toBeNull();
      move(midpoint - step);
      expect(order()).toEqual(["a", "b"]);
      expect(neighbour.querySelector("[data-nest-drop-target]")).not.toBeNull();
      move(midpoint);
      expect(order()).toEqual(finalOrder);
      expect(list.querySelector("[data-nest-drop-target]")).toBeNull();
      for (let i = 0; i < 3; i += 1) move(midpoint);
      expect(order()).toEqual(finalOrder);
      const forward = midpoint + step;
      move(forward);
      expect(order()).toEqual(finalOrder);
      expect(rendered.rpcCalls.filter((call) => call.method.startsWith("reorder"))).toHaveLength(0);
      move(midpoint);
      expect(order()).toEqual(finalOrder);
      // The reverse gesture must cross the neighbour's new midpoint.
      move(rect(neighbour).top + neighbourHeight / 2);
      expect(order()).toEqual(["a", "b"]);
      move(forward);
      expect(order()).toEqual(finalOrder);
      if (checkScroll) {
        for (let i = 0; i < 3; i += 1) {
          act(() => frame!(i * 16));
          expect(order()).toEqual(finalOrder);
        }
        expect(scroll.scrollTop).toBeGreaterThan(0);
      }
      fireEvent.pointerUp(window, { clientX: 20, clientY: forward, pointerId: 1 });
      const saves = () =>
        pinned
          ? pinnedReorders(rendered)
          : rendered.rpcCalls.filter((call) => call.method === "reorderInbox").map((call) => call.input);
      await waitFor(() => expect(saves()).toHaveLength(1));
      expect(saves()[0]).toEqual(
        pinned
          ? {
              threadId: movingId,
              previousThreadId: direction === "down" ? neighbourId : null,
              nextThreadId: direction === "up" ? neighbourId : null,
            }
          : { inboxThreadIds: finalOrder },
      );
    },
  );

  it.each(["up", "down"])(
    "keeps the exact gap on a fast %s drag when browser hit-testing rounds into a row",
    async (direction) => {
      const down = direction === "down";
      const ids = ["a", "b", "c", "d"];
      const save = vi.fn((input: unknown) => input);
      renderReadyInbox({
        threads: ids.map((id) => thread({ id, title: "Row " + id })),
        rpc: { listInboxOrder: () => ({ inboxThreadIds: ids }), reorderInbox: save },
      });
      const source = await screen.findByRole("link", { name: down ? "Row a" : "Row d" });
      const list = source.closest("ul")!;
      const rows = Array.from(list.children);
      for (const row of rows) {
        vi.spyOn(row, "getBoundingClientRect").mockImplementation(() => {
          const top = Array.from(list.children).indexOf(row) * 60 + 0.5;
          return { top, bottom: top + 59, height: 59 } as DOMRect;
        });
      }
      // Between b and c. Chromium may give the next li at a fractional edge.
      vi.mocked(document.elementFromPoint).mockImplementation((_x, y) => {
        const index = y === 120 ? (down ? 2 : 1) : Math.floor(y / 60);
        return list.children[index] ?? null;
      });
      const pointer = { clientX: 20, pointerId: 1 };
      fireEvent.pointerDown(source, { ...pointer, button: 0, clientY: down ? 30 : 210 });
      fireEvent.pointerMove(window, { ...pointer, buttons: 1, clientY: 120 });
      const expected = down ? ["b", "a", "c", "d"] : ["a", "b", "d", "c"];
      expect(
        Array.from(
          list.children,
          (row) => row.querySelector<HTMLElement>("[data-sidebar-thread-id]")?.dataset.sidebarThreadId,
        ),
      ).toEqual(expected);
      expect(save).not.toHaveBeenCalled();
      fireEvent.pointerUp(window, { ...pointer, clientY: 120 });
      await waitFor(() => expect(save).toHaveBeenCalledWith({ inboxThreadIds: expected }));
    },
  );

  it.each(["Escape", "blur", "pointercancel", "unmount"])(
    "cleans up the drag preview on %s without saving",
    async (reason) => {
      const { rendered, card, target } = await renderDragTargets();
      const list = card.closest("ul")!;
      const previousCursor = document.body.style.cursor;
      const previousSelect = document.body.style.userSelect;
      const drag = startDrag(card, target);
      expect(list.hasAttribute("data-drag-preview")).toBe(true);
      if (reason === "Escape") fireEvent.keyDown(window, { key: "Escape" });
      else if (reason === "blur") fireEvent.blur(window);
      else if (reason === "pointercancel") fireEvent.pointerCancel(window, { pointerId: 1 });
      else rendered.unmount();
      expect(list.hasAttribute("data-drag-preview")).toBe(false);
      expect(document.body.style.cursor).toBe(previousCursor);
      expect(document.body.style.userSelect).toBe(previousSelect);
      drag.drop();
      expect(pinnedReorders(rendered)).toHaveLength(0);
    },
  );

  it("cancels shelf reordering when bb takes over a split drag", async () => {
    const { rendered, card, target } = await renderDragTargets();
    const drag = startDrag(card, target);
    await waitFor(() =>
      expect(within(screen.getByRole("region", { name: "Pinned" })).getAllByRole("listitem")[0]!.textContent).toContain(
        "Pin B",
      ),
    );

    fireEvent.keyDown(window, { key: "Escape" });
    drag.drop();

    await waitFor(() =>
      expect(within(screen.getByRole("region", { name: "Pinned" })).getAllByRole("listitem")[0]!.textContent).toContain(
        "Pin A",
      ),
    );
    expect(pinnedReorders(rendered)).toHaveLength(0);
  });

  it("stops suppressing clicks once the drag's own click is swallowed", async () => {
    const { rendered, card, target } = await renderDragTargets();
    startDrag(card, target).drop();

    const openCalls = () => rendered.linkCalls.length;
    const settled = openCalls();

    // The gesture's own click.
    fireEvent.click(card);
    expect(openCalls()).toBe(settled);

    // Enter on the same row raises a click with no pointer press in front of
    // it. Staying armed would swallow that one too, indefinitely.
    fireEvent.click(card);
    expect(openCalls()).toBe(settled + 1);
  });

  it("leaves a touch gesture to the scroller instead of reordering", async () => {
    const { rendered, card, target } = await renderDragTargets();
    vi.mocked(document.elementFromPoint).mockReturnValue(target);

    fireEvent.pointerDown(card, {
      button: 0,
      clientX: 20,
      clientY: 0,
      pointerId: 1,
      pointerType: "touch",
    });
    fireEvent.pointerMove(window, {
      buttons: 1,
      clientX: 20,
      clientY: 30,
      pointerId: 1,
      pointerType: "touch",
    });
    fireEvent.pointerUp(window, {
      clientX: 20,
      clientY: 30,
      pointerId: 1,
      pointerType: "touch",
    });

    expect(pinnedReorders(rendered)).toHaveLength(0);
    expect(within(screen.getByRole("region", { name: "Pinned" })).getAllByRole("listitem")[0]!.textContent).toContain(
      "Pin A",
    );
  });

  it("does not open the thread when a drag is cancelled with Escape", async () => {
    const { rendered, card, target } = await renderDragTargets();
    const drag = startDrag(card, target);
    fireEvent.keyDown(window, { key: "Escape" });
    drag.drop();
    const openedBeforeClick = rendered.linkCalls.length;
    // The browser raises this once the gesture ends. Cancelling a drag must not
    // navigate into the row the drag started from.
    fireEvent.click(card);

    expect(rendered.linkCalls).toHaveLength(openedBeforeClick);
  });
});
