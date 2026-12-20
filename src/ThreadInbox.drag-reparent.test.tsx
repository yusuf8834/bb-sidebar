import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import {
  renderReadyInbox,
  deferred,
  defaultSidebarSettings,
  thread,
  toastMocks,
  loadInboxApp,
  pinnedReorders,
} from "./test-inbox";

await loadInboxApp();
const undoRevision = "8ff71be2-27bb-405e-845d-51df379fc672";

afterEach(() => {
  vi.useRealTimers();
});

function parentCardFor(link: HTMLElement): HTMLElement {
  return link.closest<HTMLElement>("[data-parent-card]")!;
}

function mockVerticalRect(element: HTMLElement, top: number, height: number) {
  vi.spyOn(element, "getBoundingClientRect").mockReturnValue({
    left: 0,
    right: 240,
    top,
    bottom: top + height,
    width: 240,
    height,
    x: 0,
    y: top,
    toJSON: () => ({}),
  });
}

describe("ThreadInbox drag-to-nest reparenting", () => {
  it("offers nesting immediately, then only reorders from the midpoint onward", async () => {
    const setThreadParent = vi.fn(() => ({ ok: true as const, undoRevision }));
    const reorderInbox = vi.fn((input: unknown) => input);
    renderReadyInbox({
      threads: [thread({ id: "a", title: "Thread A" }), thread({ id: "b", title: "Thread B" })],
      rpc: {
        listInboxOrder: () => ({ inboxThreadIds: ["a", "b"] }),
        reorderInbox,
        setThreadParent,
      },
    });
    const linkA = await screen.findByRole("link", { name: "Thread A" });
    const linkB = screen.getByRole("link", { name: "Thread B" });
    const cardA = parentCardFor(linkA);
    const cardB = parentCardFor(linkB);
    const list = linkB.closest("ul")!;
    mockVerticalRect(cardA.closest("li")!, 0, 60);
    mockVerticalRect(cardB.closest("li")!, 60, 60);

    vi.useFakeTimers();
    vi.mocked(document.elementFromPoint).mockReturnValue(cardB);
    fireEvent.pointerDown(linkA, { button: 0, clientX: 20, clientY: 30, pointerId: 1 });
    fireEvent.pointerMove(window, { buttons: 1, clientX: 20, clientY: 61, pointerId: 1 });
    expect(list.firstElementChild).toBe(linkA.closest("li"));
    expect(cardB.getAttribute("data-nest-drop-target")).toBe("true");
    const preview = document.querySelector('[data-drag-card="child"]')!;
    expect(preview.textContent).toContain("↳Thread A");
    expect(preview.textContent).toContain("Release to nest under Thread B");
    expect(preview.closest("[popover]")).toBeNull();
    expect(linkA.closest("[data-drag-visual]")!.classList.contains("invisible")).toBe(true);
    expect(document.querySelector("[data-drop-position]")).toBeNull();

    fireEvent.pointerMove(window, { buttons: 1, clientX: 20, clientY: 90, pointerId: 1 });
    expect(list.firstElementChild).toBe(linkB.closest("li"));
    expect(document.querySelector("[data-drag-card]")).toBeNull();
    expect(linkA.closest("[data-drag-visual]")!.classList.contains("invisible")).toBe(false);
    vi.mocked(document.elementFromPoint).mockReturnValue(cardA);
    act(() => vi.advanceTimersByTime(1_000));
    expect(document.querySelector("[data-nest-drop-target]")).toBeNull();
    fireEvent.pointerUp(window, { clientX: 20, clientY: 93, pointerId: 1 });
    vi.useRealTimers();

    await waitFor(() => expect(reorderInbox).toHaveBeenCalledWith({ inboxThreadIds: ["b", "a"] }));
    expect(setThreadParent).not.toHaveBeenCalled();
  });

  it("nests immediately anywhere in the entry half even after a small reversal and supports Undo", async () => {
    const setThreadParent = vi.fn(() => ({ ok: true as const, undoRevision }));
    const undoThreadMove = vi.fn(() => ({ ok: true }));
    const reorderInbox = vi.fn((input: unknown) => input);
    renderReadyInbox({
      threads: [thread({ id: "a", title: "Thread A" }), thread({ id: "b", title: "Thread B" })],
      rpc: {
        listInboxOrder: () => ({ inboxThreadIds: ["a", "b"] }),
        reorderInbox,
        undoThreadMove,
        setThreadParent,
      },
    });
    const linkA = await screen.findByRole("link", { name: "Thread A" });
    const linkB = screen.getByRole("link", { name: "Thread B" });
    const cardA = parentCardFor(linkA);
    const cardB = parentCardFor(linkB);
    const list = linkB.closest("ul")!;
    mockVerticalRect(cardA.closest("li")!, 0, 64);
    mockVerticalRect(cardB.closest("li")!, 64, 64);

    vi.mocked(document.elementFromPoint).mockReturnValue(cardB);
    fireEvent.pointerDown(linkA, { button: 0, clientX: 20, clientY: 30, pointerId: 1 });
    fireEvent.pointerMove(window, { buttons: 1, clientX: 20, clientY: 95, pointerId: 1 });
    expect(cardB.getAttribute("data-nest-drop-target")).toBe("true");
    fireEvent.pointerMove(window, { buttons: 1, clientX: 26, clientY: 82, pointerId: 1 });
    expect(list.firstElementChild).toBe(linkA.closest("li"));
    expect(cardB.getAttribute("data-nest-drop-target")).toBe("true");
    fireEvent.pointerUp(window, { clientX: 26, clientY: 82, pointerId: 1 });

    await waitFor(() =>
      expect(setThreadParent).toHaveBeenCalledWith({ expectedParentId: null, threadId: "a", parentThreadId: "b" }),
    );
    expect(reorderInbox).not.toHaveBeenCalled();
    expect(JSON.parse(window.localStorage.getItem("bb-sidebar:child-expansion:v1") ?? "[]")).toContain("b");

    expect(toastMocks.success).toHaveBeenCalledWith(
      "Nested under Thread B",
      expect.objectContaining({
        action: expect.objectContaining({ label: "Undo" }),
      }),
    );
    const toastOptions = toastMocks.success.mock.calls.at(-1)?.[1] as { action?: { onClick?: () => void } };
    toastOptions.action?.onClick?.();
    await waitFor(() => expect(undoThreadMove).toHaveBeenCalledWith({ threadId: "a", revision: undoRevision }));
  });

  it("targets the current row on a fast jump, clears at its midpoint and cancels on Escape", async () => {
    const setThreadParent = vi.fn(() => ({ ok: true as const, undoRevision }));
    renderReadyInbox({
      threads: ["a", "b", "c"].map((id) => thread({ id, title: "Thread " + id })),
      rpc: { listInboxOrder: () => ({ inboxThreadIds: ["a", "b", "c"] }), setThreadParent },
    });
    const a = await screen.findByRole("link", { name: "Thread a" });
    const b = parentCardFor(screen.getByRole("link", { name: "Thread b" }));
    const c = parentCardFor(screen.getByRole("link", { name: "Thread c" }));
    mockVerticalRect(b.closest("li")!, 60, 60);
    mockVerticalRect(c.closest("li")!, 120, 60);
    vi.useFakeTimers();
    vi.mocked(document.elementFromPoint).mockImplementation((_x, y) => (y < 120 ? b : c));
    fireEvent.pointerDown(a, { button: 0, clientX: 20, clientY: 30, pointerId: 1 });
    const move = (y: number) => fireEvent.pointerMove(window, { buttons: 1, clientX: 20, clientY: y, pointerId: 1 });
    move(65);
    expect(b.hasAttribute("data-nest-drop-target")).toBe(true);
    move(121);
    expect(b.hasAttribute("data-nest-drop-target")).toBe(false);
    expect(c.hasAttribute("data-nest-drop-target")).toBe(true);
    expect(a.closest("li")!.previousElementSibling).toBe(b.closest("li"));
    expect(a.closest("li")!.nextElementSibling).toBe(c.closest("li"));
    expect(document.querySelector('[data-drag-card="child"]')?.textContent).toContain(
      "↳Thread aRelease to nest under Thread c",
    );
    move(150);
    expect(document.querySelector("[data-drag-card]")).toBeNull();
    expect(document.querySelector("[data-nest-drop-target]")).toBeNull();
    expect(a.closest("li")!.previousElementSibling).toBe(c.closest("li"));
    fireEvent.keyDown(window, { key: "Escape" });
    act(() => vi.advanceTimersByTime(1_000));
    expect(document.querySelector("[data-drag-card]")).toBeNull();
    expect(setThreadParent).not.toHaveBeenCalled();
  });

  it.each(["midpoint", "header", "gap"])("saves no partial reorder on a different shelf’s %s", async (area) => {
    const setThreadParent = vi.fn(() => ({ ok: true as const, undoRevision }));
    const rendered = renderReadyInbox({
      threads: [
        thread({ id: "p", title: "First", isPinned: true }),
        thread({ id: "q", title: "Second", isPinned: true }),
        thread({ id: "t", title: "Target" }),
      ],
      rpc: { setThreadParent },
    });
    const source = await screen.findByRole("link", { name: "First" });
    const second = screen.getByRole("link", { name: "Second" }).closest("li")!;
    const target = parentCardFor(screen.getByRole("link", { name: "Target" }));
    mockVerticalRect(second, 60, 60);
    mockVerticalRect(target, 140, 60);
    const pointer = { clientX: 40, pointerId: 1 };
    vi.mocked(document.elementFromPoint).mockImplementation((_x, y) => (y < 140 ? second : target));
    vi.useFakeTimers();
    fireEvent.pointerDown(source, { ...pointer, button: 0, clientY: 30 });
    const move = (clientY: number) => fireEvent.pointerMove(window, { ...pointer, buttons: 1, clientY });
    move(110);
    expect(source.closest("li")!.previousElementSibling).toBe(second);
    move(169);
    move(151);
    expect(target.hasAttribute("data-nest-drop-target")).toBe(true);
    if (area !== "midpoint")
      vi.mocked(document.elementFromPoint).mockReturnValue(
        area === "header" ? document.querySelector('[data-unparent-shelf="active"]')! : target.closest("ul")!,
      );
    move(170);
    act(() => vi.advanceTimersByTime(1_000));
    expect(target.hasAttribute("data-nest-drop-target")).toBe(false);
    expect(document.querySelector("[data-drag-card]")).toBeNull();
    fireEvent.pointerUp(window, { ...pointer, clientY: 170 });
    vi.useRealTimers();
    expect(source.closest("li")!.nextElementSibling).toBe(second);
    expect(setThreadParent).not.toHaveBeenCalled();
    expect(pinnedReorders(rendered)).toEqual([]);
  });

  it.each(["manual", "project"])("uses each visible child’s midpoint inside a %s list", async (sort) => {
    window.localStorage.setItem("bb-sidebar:active-sort:v1", sort);
    window.localStorage.setItem("bb-sidebar:child-expansion:v1", JSON.stringify(["b"]));
    const setThreadParent = vi.fn(() => ({ ok: true as const, undoRevision }));
    renderReadyInbox({
      threads: [
        thread({ id: "a", title: "Source" }),
        thread({ id: "b", title: "Parent" }),
        thread({ id: "c", title: "Child", parentThreadId: "b" }),
      ],
      rpc: { listInboxOrder: () => ({ inboxThreadIds: ["a", "b", "c"] }), setThreadParent },
    });
    const childLink = await screen.findByRole("link", { name: /Open child thread: Child/ });
    const source = screen.getByRole("link", { name: "Source" });
    const parent = parentCardFor(screen.getByRole("link", { name: "Parent" }));
    const slot = parent.closest("li")!;
    expect(source.closest("li")!.nextElementSibling).toBe(slot);
    const child = childLink.closest<HTMLElement>("[data-child-thread-row]")!;
    mockVerticalRect(slot, 60, 90);
    // The inner card is still sliding, 10px away from its layout slot.
    mockVerticalRect(parent.closest<HTMLElement>("[data-drag-visual]")!, 70, 90);
    mockVerticalRect(parent, 70, 60);
    mockVerticalRect(child, 130, 30);
    vi.mocked(document.elementFromPoint).mockReturnValue(slot);
    const pointer = { clientX: 40, pointerId: 1 };
    fireEvent.pointerDown(source, { ...pointer, button: 0, clientY: 30 });
    const move = (clientY: number) => fireEvent.pointerMove(window, { ...pointer, buttons: 1, clientY });
    move(89);
    expect(parent.hasAttribute("data-nest-drop-target")).toBe(true);
    move(90);
    expect(parent.hasAttribute("data-nest-drop-target")).toBe(false);
    move(134);
    expect(child.hasAttribute("data-nest-drop-target")).toBe(true);
    move(135);
    expect(child.hasAttribute("data-nest-drop-target")).toBe(false);
    expect(source.closest("li")!.previousElementSibling).toBe(slot);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(setThreadParent).not.toHaveBeenCalled();
  });

  it("nests immediately on entering a different shelf and restores pin on Undo", async () => {
    const setThreadParent = vi.fn(() => ({ ok: true as const, undoRevision }));
    const undoThreadMove = vi.fn(() => ({ ok: true as const }));
    const rendered = renderReadyInbox({
      threads: [
        thread({ id: "pin-1", title: "Pinned Root", isPinned: true }),
        thread({ id: "act-1", title: "Active Target" }),
      ],
      rpc: { setThreadParent, undoThreadMove },
    });
    const pinnedLink = await screen.findByRole("link", { name: "Pinned Root" });
    const activeLink = screen.getByRole("link", { name: "Active Target" });

    mockVerticalRect(parentCardFor(activeLink), 60, 60);
    vi.mocked(document.elementFromPoint).mockReturnValue(parentCardFor(activeLink));
    fireEvent.pointerDown(pinnedLink, { button: 0, clientX: 20, clientY: 0, pointerId: 1 });
    fireEvent.pointerMove(window, { buttons: 1, clientX: 20, clientY: 80, pointerId: 1 });

    expect(parentCardFor(activeLink).getAttribute("data-nest-drop-target")).toBe("true");
    fireEvent.pointerUp(window, { clientX: 20, clientY: 80, pointerId: 1 });

    await waitFor(() =>
      expect(setThreadParent).toHaveBeenCalledWith({
        expectedParentId: null,
        threadId: "pin-1",
        parentThreadId: "act-1",
      }),
    );
    expect(pinnedReorders(rendered)).toEqual([]);
    expect(toastMocks.success).toHaveBeenCalledWith(
      "Nested under Active Target",
      expect.objectContaining({
        description: "Unpinned because child threads cannot be pinned.",
      }),
    );

    const toastOptions = toastMocks.success.mock.calls.at(-1)?.[1] as { action?: { onClick?: () => void } };
    toastOptions.action?.onClick?.();
    await waitFor(() => expect(undoThreadMove).toHaveBeenCalledWith({ threadId: "pin-1", revision: undoRevision }));
    expect(rendered.rpcCalls.some((call) => call.method === "pin")).toBe(false);
  });

  it("nests immediately from time-sorted Active and Parked rows in both directions", async () => {
    const now = Date.now();
    window.localStorage.setItem("bb-sidebar:active-sort:v1", "activity");
    window.localStorage.setItem("bb-sidebar:shelf-expansion:v1", JSON.stringify({ parked: true }));
    const setThreadParent = vi.fn(() => ({ ok: true as const, undoRevision }));
    renderReadyInbox({
      threads: [
        thread({ id: "act-1", title: "Active A", updatedAt: now }),
        thread({ id: "act-2", title: "Active B", updatedAt: now - 10_000 }),
        thread({ id: "parked-1", title: "Parked Item", updatedAt: now - 20_000 }),
      ],
      rpc: {
        listLifecycle: () => ({
          rows: [{ threadId: "parked-1", parkedAt: now, settledAt: null, snoozedAt: null, snoozedUntil: null }],
        }),
        setThreadParent,
      },
    });
    const activeA = await screen.findByRole("link", { name: "Active A" });
    const activeB = screen.getByRole("link", { name: "Active B" });
    const parked = within(await screen.findByRole("region", { name: "Parked" })).getByRole("link", {
      name: /Parked Item/,
    });

    mockVerticalRect(parentCardFor(activeB), 20, 40);
    vi.mocked(document.elementFromPoint).mockReturnValue(parentCardFor(activeB));
    fireEvent.pointerDown(activeA, { button: 0, clientX: 20, clientY: 0, pointerId: 1 });
    fireEvent.pointerMove(window, { buttons: 1, clientX: 20, clientY: 30, pointerId: 1 });
    expect(parentCardFor(activeB).getAttribute("data-nest-drop-target")).toBe("true");
    fireEvent.pointerUp(window, { clientX: 20, clientY: 30, pointerId: 1 });
    await waitFor(() =>
      expect(setThreadParent).toHaveBeenCalledWith({
        expectedParentId: null,
        threadId: "act-1",
        parentThreadId: "act-2",
      }),
    );

    const nestedA = (await screen.findByRole("link", { name: /Open child thread: Active A/ })).closest<HTMLElement>(
      "[data-child-thread-row]",
    )!;
    mockVerticalRect(nestedA, 0, 32);
    vi.mocked(document.elementFromPoint).mockReturnValue(nestedA);
    fireEvent.pointerDown(parked, { button: 0, clientX: 20, clientY: 120, pointerId: 2 });
    fireEvent.pointerMove(window, { buttons: 1, clientX: 20, clientY: 20, pointerId: 2 });
    expect(nestedA.getAttribute("data-nest-drop-target")).toBe("true");
    fireEvent.pointerUp(window, { clientX: 20, clientY: 20, pointerId: 2 });
    await waitFor(() =>
      expect(setThreadParent).toHaveBeenCalledWith({
        expectedParentId: null,
        threadId: "parked-1",
        parentThreadId: "act-1",
      }),
    );
    expect(screen.getByRole("link", { name: /Open grandchild thread: Parked Item/ })).not.toBeNull();
  });

  it.each(["parked", "inactive"])("keeps the %s child in Active while the move saves", async (state) => {
    localStorage.setItem("bb-sidebar:child-expansion:v1", JSON.stringify(["p"]));
    const pending = deferred<{ ok: boolean; undoRevision: string }>();
    const old = Date.now() - 12 * 3600000;
    renderReadyInbox({
      threads: [
        thread({ id: "p", title: "Parent", updatedAt: Date.now() }),
        thread({
          id: "c",
          title: "Child",
          parentThreadId: "p",
          createdAt: old,
          updatedAt: old,
          latestAttentionAt: old,
        }),
      ],
      rpc: {
        listLifecycle: () => ({
          rows:
            state === "parked"
              ? [{ threadId: "c", parkedAt: Date.now(), snoozedUntil: null, snoozedAt: null, settledAt: null }]
              : [],
        }),
        getSidebarSettings: () => ({ ...defaultSidebarSettings, inactiveThreadsEnabled: true, inactiveAfterHours: 6 }),
        setThreadParent: () => pending.promise,
      },
    });
    const source = await screen.findByRole("link", { name: /Open child thread: Child/ });
    const active = within(screen.getByRole("region", { name: "Active" }));
    vi.mocked(document.elementFromPoint).mockReturnValue(active.getByRole("button", { name: /^Active/ }));
    const pointer = { clientX: 20, pointerId: 1 };
    fireEvent.pointerDown(source, { ...pointer, button: 0, clientY: 150 });
    fireEvent.pointerMove(window, { ...pointer, buttons: 1, clientY: 10 });
    fireEvent.pointerUp(window, { ...pointer, clientY: 10 });
    expect(active.queryByRole("link", { name: "Child" })).not.toBeNull();
    await act(async () => pending.resolve({ ok: true, undoRevision }));
    expect(active.queryByRole("link", { name: "Child" })).not.toBeNull();
  });

  it.each(["near", "docked gap", "bottom padding", "outside"])(
    "only extends the last Active slot into adjacent space (%s)",
    async (area) => {
      localStorage.setItem("bb-sidebar:child-expansion:v1", JSON.stringify(["p"]));
      const setThreadParent = vi.fn(() => ({ ok: true, undoRevision }));
      renderReadyInbox({
        threads: [
          thread({ id: "p", title: "Parent" }),
          thread({ id: "c", title: "Child", parentThreadId: "p" }),
          thread({ id: "s", title: "Settled" }),
        ],
        rpc: {
          listInboxOrder: () => ({ inboxThreadIds: ["p", "s", "c"] }),
          listLifecycle: () => ({
            rows: [{ threadId: "s", settledAt: Date.now(), snoozedUntil: null, snoozedAt: null }],
          }),
          setThreadParent,
        },
      });
      const source = await screen.findByRole("link", { name: /Open child thread: Child/ });
      const active = screen.getByRole("region", { name: "Active" });
      const lower = await screen.findByRole("region", { name: "Settled" });
      const scroller = active.closest("[data-list-motion-scroller]")!;
      mockVerticalRect(active.querySelector("ul")!, 40, 100);
      mockVerticalRect(lower, 300, 40);
      const pointer = { clientX: 40, pointerId: 1 };
      fireEvent.pointerDown(source, { ...pointer, button: 0, clientY: 110 });
      vi.mocked(document.elementFromPoint).mockReturnValue(scroller);
      fireEvent.pointerMove(window, { ...pointer, buttons: 1, clientY: 143 });
      expect(active.querySelector("[data-live-placement]")).not.toBeNull();
      const clientY = area === "near" ? 143 : area === "docked gap" ? 240 : area === "outside" ? 145 : 344;
      if (area === "outside") vi.mocked(document.elementFromPoint).mockReturnValue(document.body);
      fireEvent.pointerMove(window, { ...pointer, buttons: 1, clientY });
      expect(!!active.querySelector("[data-live-placement]")).toBe(area === "near");
      fireEvent.pointerUp(window, { ...pointer, clientY });
      if (area === "near")
        expect(setThreadParent).toHaveBeenCalledWith(
          expect.objectContaining({ parentThreadId: null, inboxThreadIds: ["p", "c", "s"] }),
        );
      else {
        expect(setThreadParent).not.toHaveBeenCalled();
        expect(screen.getByRole("link", { name: /Open child thread: Child/ })).toBeDefined();
      }
    },
  );

  it.each(["gap", "header", "nest"])("moves a child to a manual Active %s", async (mode) => {
    window.localStorage.setItem("bb-sidebar:child-expansion:v1", JSON.stringify(["parent-a"]));
    const setThreadParent = vi.fn(() => ({ ok: true as const, undoRevision }));
    const reorderInbox = vi.fn((input: unknown) => input);
    const rendered = renderReadyInbox({
      threads: [
        thread({ id: "parent-a", title: "Parent A" }),
        thread({ id: "child-1", title: "Child One", parentThreadId: "parent-a" }),
        thread({ id: "parent-b", title: "Parent B" }),
      ],
      rpc: {
        listInboxOrder: () => ({ inboxThreadIds: ["parent-a", "parent-b"] }),
        reorderInbox,
        setThreadParent,
      },
    });
    const childLink = await screen.findByRole("link", { name: /Open child thread: Child One/ });
    const parentB = screen.getByRole("link", { name: "Parent B" });
    const parentA = screen.getByRole("link", { name: "Parent A" });
    const cardA = parentCardFor(parentA);
    const cardB = parentCardFor(parentB);
    mockVerticalRect(cardA, 40, 60);
    mockVerticalRect(cardB, 140, 60);
    mockVerticalRect(cardB.closest("li")!, 140, 60);

    if (mode === "gap") {
      // The top-level gap below a child still places it after the whole tree.
      vi.mocked(document.elementFromPoint).mockImplementation((_x, y) =>
        y === 139 ? parentB.closest("ul") : childLink,
      );
      fireEvent.pointerDown(childLink, { button: 0, clientX: 20, clientY: 110, pointerId: 1 });
      fireEvent.pointerMove(window, { buttons: 1, clientX: 20, clientY: 139, pointerId: 1 });
      expect(parentA.closest("li")!.nextElementSibling).toBe(document.querySelector("[data-live-placement]"));
      // Rounding into the next card on release must insert in the same gap.
      vi.mocked(document.elementFromPoint).mockReturnValue(cardB);
      fireEvent.pointerMove(window, { buttons: 1, clientX: 20, clientY: 139, pointerId: 1 });
      expect(parentB.closest("li")!.previousElementSibling).toBe(document.querySelector("[data-live-placement]"));
      expect(cardB.getAttribute("data-nest-drop-target")).toBeNull();
      fireEvent.pointerUp(window, { clientX: 20, clientY: 139, pointerId: 1 });

      await waitFor(() =>
        expect(setThreadParent).toHaveBeenCalledWith({
          expectedParentId: "parent-a",
          threadId: "child-1",
          parentThreadId: null,
          inboxThreadIds: ["parent-a", "child-1", "parent-b"],
        }),
      );
      expect(reorderInbox).not.toHaveBeenCalled();
      expect(toastMocks.success).toHaveBeenCalledWith(
        "Moved to top level",
        expect.objectContaining({ action: expect.objectContaining({ label: "Undo" }) }),
      );
      const clicksBefore = rendered.linkCalls.length;
      fireEvent.click(screen.getByRole("link", { name: "Child One" }));
      expect(rendered.linkCalls.length).toBe(clicksBefore);
    } else if (mode === "header") {
      // Dragging onto the Active shelf header also unparents immediately.
      const activeHeader = document.querySelector<HTMLElement>('[data-unparent-shelf="active"]')!;
      vi.mocked(document.elementFromPoint).mockReturnValue(activeHeader);
      fireEvent.pointerDown(childLink, { button: 0, clientX: 20, clientY: 110, pointerId: 2 });
      fireEvent.pointerMove(window, { buttons: 1, clientX: 20, clientY: 10, pointerId: 2 });
      expect(activeHeader.getAttribute("data-nest-drop-target")).toBe("true");
      expect(parentA.closest("li")!.previousElementSibling).toBe(document.querySelector("[data-live-placement]"));
      fireEvent.pointerUp(window, { clientX: 20, clientY: 10, pointerId: 2 });
      await waitFor(() =>
        expect(setThreadParent).toHaveBeenCalledWith({
          threadId: "child-1",
          expectedParentId: "parent-a",
          parentThreadId: null,
          inboxThreadIds: ["child-1", "parent-a", "parent-b"],
        }),
      );
    } else {
      // A small reversal in the entry half keeps the same parent.
      vi.mocked(document.elementFromPoint).mockReturnValue(cardB);
      fireEvent.pointerDown(childLink, { button: 0, clientX: 20, clientY: 110, pointerId: 3 });
      fireEvent.pointerMove(window, { buttons: 1, clientX: 20, clientY: 165, pointerId: 3 });
      expect(cardB.getAttribute("data-nest-drop-target")).toBe("true");
      fireEvent.pointerMove(window, { buttons: 1, clientX: 20, clientY: 155, pointerId: 3 });
      expect(cardB.getAttribute("data-nest-drop-target")).toBe("true");
      expect(parentB.closest("li")!.hasAttribute("data-drop-position")).toBe(false);
      fireEvent.pointerUp(window, { clientX: 20, clientY: 155, pointerId: 3 });
      await waitFor(() =>
        expect(setThreadParent).toHaveBeenCalledWith({
          expectedParentId: "parent-a",
          threadId: "child-1",
          parentThreadId: "parent-b",
        }),
      );
    }
  });

  it.each(["up", "down"])(
    "keeps a child centered and restores top-level placement at the midpoint going %s",
    async (direction) => {
      window.localStorage.setItem("bb-sidebar:child-expansion:v1", JSON.stringify(["parent"]));
      const down = direction === "down";
      const ids = down ? ["parent", "target"] : ["target", "parent"];
      // A hidden child keeps its own order slot. Start it opposite the intended drop.
      const initial = down ? ["child", ...ids] : [...ids, "child"];
      const setThreadParent = vi.fn(() => ({ ok: true as const, undoRevision }));
      const reorderInbox = vi.fn((input: unknown) => input);
      renderReadyInbox({
        threads: [
          thread({ id: "parent", title: "Parent" }),
          thread({ id: "child", title: "Child", parentThreadId: "parent" }),
          thread({ id: "target", title: "Target" }),
        ],
        rpc: { listInboxOrder: () => ({ inboxThreadIds: initial }), reorderInbox, setThreadParent },
      });
      const child = await screen.findByRole("link", { name: /Open child thread: Child/ });
      const target = parentCardFor(screen.getByRole("link", { name: "Target" }));
      mockVerticalRect(target, 100, 60);
      vi.mocked(document.elementFromPoint).mockReturnValue(target);
      const pointer = { clientX: 40, pointerId: 1 };
      vi.useFakeTimers();
      fireEvent.pointerDown(child, { ...pointer, button: 0, clientY: down ? 80 : 240 });
      fireEvent.pointerMove(window, { ...pointer, buttons: 1, clientY: down ? 129 : 131 });
      expect(target.getAttribute("data-nest-drop-target")).toBe("true");
      expect(document.querySelector('[data-drag-card="child"]')).not.toBeNull();
      fireEvent.pointerMove(window, { ...pointer, buttons: 1, clientY: 130 });
      act(() => vi.advanceTimersByTime(1_000));
      expect(target.hasAttribute("data-nest-drop-target")).toBe(false);
      const live = screen.getByRole("link", { name: "Child" }).closest("li")!;
      expect(live.hasAttribute("data-live-placement")).toBe(true);
      expect(live).toBe(down ? target.closest("li")!.nextElementSibling : target.closest("li")!.previousElementSibling);
      expect(document.querySelector("[data-child-thread-id=child]")).toBeNull();
      expect(setThreadParent).not.toHaveBeenCalled();
      expect(document.querySelector("[data-drag-card], [data-drop-position]")).toBeNull();
      fireEvent.pointerUp(window, { ...pointer, clientY: 130 });
      vi.useRealTimers();
      await waitFor(() =>
        expect(setThreadParent).toHaveBeenCalledWith({
          expectedParentId: "parent",
          threadId: "child",
          parentThreadId: null,
          inboxThreadIds: down ? [...ids, "child"] : ["child", ...ids],
        }),
      );
      expect(reorderInbox).not.toHaveBeenCalled();
    },
  );

  it.each(["row", "header", "switch"])(
    "places a child in Pinned via %s and holds the slot until bb confirms it",
    async (mode) => {
      localStorage.setItem("bb-sidebar:child-expansion:v1", JSON.stringify(["parent"]));
      const pending = deferred<{ ok: boolean; undoRevision: string; pinSortKey: string }>();
      const save = vi.fn(() => pending.promise);
      const rendered = renderReadyInbox({
        threads: [
          thread({ id: "parent", title: "Parent", isPinned: true }),
          thread({ id: "child", title: "Child", parentThreadId: "parent" }),
          thread({ id: "target", title: "Target", isPinned: true }),
          thread({ id: "active", title: "Other" }),
        ],
        rpc: { setThreadParent: save },
      });
      const child = await screen.findByRole("link", { name: /Open child thread: Child/ });
      const pinned = screen.getByRole("region", { name: "Pinned" });
      const target = parentCardFor(screen.getByRole("link", { name: "Target" }));
      const active = parentCardFor(screen.getByRole("link", { name: "Other" }));
      mockVerticalRect(target, 100, 60);
      mockVerticalRect(active, 200, 60);
      const pointer = { clientX: 40, pointerId: 1 };
      const move = (el: Element, clientY: number) => {
        vi.mocked(document.elementFromPoint).mockReturnValue(el);
        fireEvent.pointerMove(window, { ...pointer, buttons: 1, clientY });
      };
      fireEvent.pointerDown(child, { ...pointer, button: 0, clientY: 80 });
      if (mode === "switch") {
        move(active, 250);
        expect(active.closest("ul")!.querySelector("[data-live-placement]")).not.toBeNull();
      }
      const up = mode === "switch";
      const header = mode === "header";
      const y = header ? 5 : up ? 115 : 145;
      if (header) move(pinned.querySelector("[data-unparent-shelf]")!, y);
      else {
        move(target, up ? 140 : 120);
        expect(target.getAttribute("data-nest-drop-target")).toBe("true");
        move(target, y);
      }
      const expected = header
        ? ["child", "parent", "target"]
        : up
          ? ["parent", "child", "target"]
          : ["parent", "target", "child"];
      const ids = () =>
        Array.from(
          pinned.querySelectorAll<HTMLElement>("[data-sidebar-thread-id]"),
          (row) => row.dataset.sidebarThreadId,
        );
      expect(ids()).toEqual(expected);
      expect(pinned.querySelector("[data-live-placement]")).not.toBeNull();
      expect(document.querySelector("[data-drag-card]")).toBeNull();
      expect(save).not.toHaveBeenCalled();
      fireEvent.pointerUp(window, { ...pointer, clientY: y });
      expect(ids()).toEqual(expected);
      expect(save).toHaveBeenCalledWith({
        threadId: "child",
        parentThreadId: null,
        expectedParentId: "parent",
        pinnedThreadIds: expected,
      });
      await act(async () => pending.resolve({ ok: true, undoRevision, pinSortKey: "b" }));
      expect(ids()).toEqual(expected);
      expect(pinnedReorders(rendered)).toEqual([]);
      expect(toastMocks.success).toHaveBeenCalledWith(
        "Moved to Pinned",
        expect.objectContaining({ action: expect.anything() }),
      );
    },
  );

  it("queues an exact child placement behind an in-flight manual reorder", async () => {
    window.localStorage.setItem("bb-sidebar:child-expansion:v1", JSON.stringify(["a"]));
    const first = deferred<{ inboxThreadIds: string[] }>();
    const reorderInbox = vi.fn(() => first.promise);
    const setThreadParent = vi.fn(() => ({ ok: true, undoRevision }));
    renderReadyInbox({
      threads: [
        thread({ id: "a", title: "Parent" }),
        thread({ id: "b", title: "Target" }),
        thread({ id: "c", title: "Child", parentThreadId: "a" }),
      ],
      rpc: { listInboxOrder: () => ({ inboxThreadIds: ["a", "b", "c"] }), reorderInbox, setThreadParent },
    });
    const child = await screen.findByRole("link", { name: /Open child thread: Child/ });
    const target = screen.getByRole("link", { name: "Target" });
    fireEvent.keyDown(target, { key: "ArrowUp", altKey: true });
    expect(reorderInbox).toHaveBeenCalledWith({ inboxThreadIds: ["b", "a", "c"] });
    const card = parentCardFor(target);
    mockVerticalRect(card, 0, 60);
    vi.mocked(document.elementFromPoint).mockReturnValue(card);
    const pointer = { clientX: 40, pointerId: 1 };
    fireEvent.pointerDown(child, { ...pointer, button: 0, clientY: 150 });
    fireEvent.pointerMove(window, { ...pointer, buttons: 1, clientY: 20 });
    expect(target.closest("li")!.previousElementSibling).toBe(
      screen.getByRole("link", { name: "Child" }).closest("li"),
    );
    fireEvent.pointerUp(window, { ...pointer, clientY: 20 });
    expect(setThreadParent).not.toHaveBeenCalled();
    await act(async () => first.resolve({ inboxThreadIds: ["b", "a", "c"] }));
    expect(setThreadParent).toHaveBeenCalledWith({
      threadId: "c",
      parentThreadId: null,
      expectedParentId: "a",
      inboxThreadIds: ["c", "b", "a"],
    });
    expect(reorderInbox).toHaveBeenCalledTimes(1);
  });

  it("keeps a full four-level branch reorderable without offering an invalid parent", async () => {
    const setThreadParent = vi.fn();
    renderReadyInbox({
      threads: [
        thread({ id: "a", title: "Branch" }),
        thread({ id: "b", title: "Destination" }),
        thread({ id: "c", parentThreadId: "a" }),
        thread({ id: "d", parentThreadId: "c" }),
        thread({ id: "e", parentThreadId: "d" }),
      ],
      rpc: { listInboxOrder: () => ({ inboxThreadIds: ["a", "b"] }), setThreadParent },
    });
    const source = await screen.findByRole("link", { name: "Branch" });
    const target = screen.getByRole("link", { name: "Destination" }).closest("li")!;
    mockVerticalRect(target, 60, 60);
    vi.mocked(document.elementFromPoint).mockReturnValue(target);
    const pointer = { clientX: 20, pointerId: 1 };
    fireEvent.pointerDown(source, { ...pointer, button: 0, clientY: 30 });
    fireEvent.pointerMove(window, { ...pointer, buttons: 1, clientY: 70 });
    expect(document.querySelector("[data-nest-drop-target], [data-drag-card]")).toBeNull();
    fireEvent.pointerMove(window, { ...pointer, buttons: 1, clientY: 90 });
    expect(target.nextElementSibling).toBe(source.closest("li"));
    fireEvent.pointerUp(window, { ...pointer, clientY: 90 });
    expect(setThreadParent).not.toHaveBeenCalled();
  });

  it("moves a lifted child through multiple live slots and restores it on Escape", async () => {
    localStorage.setItem("bb-sidebar:child-expansion:v1", JSON.stringify(["a"]));
    const setThreadParent = vi.fn();
    renderReadyInbox({
      threads: [
        thread({ id: "a", title: "Parent" }),
        thread({ id: "b", title: "Second" }),
        thread({ id: "c", title: "Third" }),
        thread({ id: "d", title: "Child", parentThreadId: "a" }),
      ],
      rpc: { listInboxOrder: () => ({ inboxThreadIds: ["a", "b", "c", "d"] }), setThreadParent },
    });
    const source = await screen.findByRole("link", { name: /Open child thread: Child/ });
    const second = parentCardFor(screen.getByRole("link", { name: "Second" }));
    const third = screen.getByRole("link", { name: "Third" }).closest("li")!;
    mockVerticalRect(second, 90, 60);
    mockVerticalRect(third, 180, 60);
    const pointer = { clientX: 20, pointerId: 1 };
    const move = (clientY: number) => fireEvent.pointerMove(window, { ...pointer, buttons: 1, clientY });
    fireEvent.pointerDown(source, { ...pointer, button: 0, clientY: 70 });
    vi.mocked(document.elementFromPoint).mockReturnValue(second);
    move(125);
    const live = screen.getByRole("link", { name: "Child" }).closest("li")!;
    expect(live.nextElementSibling).toBe(third);
    vi.mocked(document.elementFromPoint).mockReturnValue(third);
    move(195);
    expect(document.querySelector('[data-drag-card="child"]')?.textContent).toContain("Third");
    move(210);
    expect(live.previousElementSibling).toBe(third);
    expect(document.querySelector("[data-drag-card]")).toBeNull();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.getByRole("link", { name: /Open child thread: Child/ })).not.toBeNull();
    expect(document.querySelector("[data-live-placement], [data-drag-preview]")).toBeNull();
    expect(setThreadParent).not.toHaveBeenCalled();
  });

  it("refuses cycles when dragging a parent onto its own child even when stationary", async () => {
    window.localStorage.setItem("bb-sidebar:child-expansion:v1", JSON.stringify(["parent-a"]));
    const setThreadParent = vi.fn(() => ({ ok: true as const, undoRevision }));
    renderReadyInbox({
      threads: [
        thread({ id: "parent-a", title: "Parent A" }),
        thread({ id: "child-1", title: "Child One", parentThreadId: "parent-a" }),
      ],
      rpc: { setThreadParent },
    });
    const parentA = await screen.findByRole("link", { name: "Parent A" });
    const childLink = await screen.findByRole("link", { name: /Open child thread: Child One/ });

    vi.useFakeTimers();
    mockVerticalRect(childLink.closest<HTMLElement>("[data-child-thread-row]")!, 35, 28);
    vi.mocked(document.elementFromPoint).mockReturnValue(childLink);
    fireEvent.pointerDown(parentA, { button: 0, clientX: 20, clientY: 0, pointerId: 1 });
    fireEvent.pointerMove(window, { buttons: 1, clientX: 20, clientY: 40, pointerId: 1 });
    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    expect(childLink.closest("[data-child-thread-row]")?.getAttribute("data-nest-drop-target")).toBeNull();
    fireEvent.pointerUp(window, { clientX: 20, clientY: 40, pointerId: 1 });
    vi.useRealTimers();

    expect(setThreadParent).not.toHaveBeenCalled();
  });

  it("cancels drag cleanly on Escape, touch, and sidebar right-edge exit", async () => {
    const now = Date.now();
    window.localStorage.setItem("bb-sidebar:active-sort:v1", "activity");
    const setThreadParent = vi.fn(() => ({ ok: true as const, undoRevision }));
    renderReadyInbox({
      threads: [
        thread({ id: "a", title: "Thread A", updatedAt: now }),
        thread({ id: "b", title: "Thread B", updatedAt: now - 1_000 }),
      ],
      rpc: {
        getSidebarSettings: () => defaultSidebarSettings,
        setThreadParent,
      },
    });
    const linkA = await screen.findByRole("link", { name: "Thread A" });
    const linkB = screen.getByRole("link", { name: "Thread B" });
    const sidebarRoot = document.querySelector<HTMLElement>("[data-bb-sidebar-root]")!;
    vi.spyOn(sidebarRoot, "getBoundingClientRect").mockReturnValue({
      left: 0,
      right: 260,
      top: 0,
      bottom: 600,
      width: 260,
      height: 600,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    vi.useFakeTimers();
    // Touch does not engage.
    mockVerticalRect(parentCardFor(linkB), 20, 40);
    vi.mocked(document.elementFromPoint).mockReturnValue(parentCardFor(linkB));
    fireEvent.pointerDown(linkA, { button: 0, clientX: 20, clientY: 0, pointerId: 1, pointerType: "touch" });
    fireEvent.pointerMove(window, { buttons: 1, clientX: 20, clientY: 30, pointerId: 1, pointerType: "touch" });
    expect(document.querySelector("[data-drag-card]")).toBeNull();
    fireEvent.pointerUp(window, { clientX: 20, clientY: 30, pointerId: 1, pointerType: "touch" });

    // Escape clears a visible child preview.
    fireEvent.pointerDown(linkA, { button: 0, clientX: 20, clientY: 0, pointerId: 2 });
    fireEvent.pointerMove(window, { buttons: 1, clientX: 20, clientY: 30, pointerId: 2 });
    expect(document.querySelector("[data-drag-card]")).not.toBeNull();
    fireEvent.keyDown(window, { key: "Escape" });
    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    expect(document.querySelector("[data-drag-card]")).toBeNull();
    expect(parentCardFor(linkB).getAttribute("data-nest-drop-target")).toBeNull();
    fireEvent.pointerUp(window, { clientX: 20, clientY: 30, pointerId: 2 });

    // Exiting sidebar right edge yields to bb's split drag.
    fireEvent.pointerDown(linkA, { button: 0, clientX: 20, clientY: 0, pointerId: 3 });
    fireEvent.pointerMove(window, { buttons: 1, clientX: 20, clientY: 30, pointerId: 3 });
    expect(document.querySelector("[data-drag-card]")).not.toBeNull();
    fireEvent.pointerMove(window, { buttons: 1, clientX: 280, clientY: 30, pointerId: 3 });
    expect(document.querySelector("[data-drag-card]")).toBeNull();
    fireEvent.pointerUp(window, { clientX: 280, clientY: 30, pointerId: 3 });
    vi.useRealTimers();

    expect(setThreadParent).not.toHaveBeenCalled();
  });

  it("leaves horizontal drags on child rows to bb's drag-to-split", async () => {
    window.localStorage.setItem("bb-sidebar:child-expansion:v1", JSON.stringify(["parent-a"]));
    const setThreadParent = vi.fn(() => ({ ok: true as const, undoRevision }));
    const rendered = renderReadyInbox({
      threads: [
        thread({ id: "parent-a", title: "Parent A" }),
        thread({ id: "child-1", title: "Child One", parentThreadId: "parent-a" }),
      ],
      rpc: { setThreadParent },
    });
    const childLink = await screen.findByRole("link", { name: /Open child thread: Child One/ });

    fireEvent.pointerDown(childLink, { button: 0, clientX: 20, clientY: 40, pointerId: 1 });
    fireEvent.pointerMove(window, { buttons: 1, clientX: 120, clientY: 42, pointerId: 1 });
    expect(document.querySelector("[data-drag-card]")).toBeNull();
    fireEvent.pointerUp(window, { clientX: 120, clientY: 42, pointerId: 1 });

    expect(rendered.splitSourceCalls).toEqual([{ threadId: "child-1" }]);
    expect(setThreadParent).not.toHaveBeenCalled();
  });

  it.each(["success", "failure"])(
    "keeps a nest visible through a delayed %s without showing the original slot",
    async (outcome) => {
      const pending = deferred<{ ok: boolean; undoRevision: string }>();
      const save = vi.fn(async () => ({ ok: true, undoRevision })).mockImplementationOnce(() => pending.promise);
      renderReadyInbox({
        threads: ["a", "b", "c", "d"].map((id) => thread({ id, title: "Row " + id })),
        rpc: { listInboxOrder: () => ({ inboxThreadIds: ["a", "b", "c", "d"] }), setThreadParent: save },
      });
      const a = await screen.findByRole("link", { name: "Row a" });
      const b = screen.getByRole("link", { name: "Row b" });
      const c = screen.getByRole("link", { name: "Row c" });
      const d = screen.getByRole("link", { name: "Row d" });
      function drag(link: HTMLElement, target: HTMLElement) {
        mockVerticalRect(target.closest("li")!, 60, 60);
        vi.mocked(document.elementFromPoint).mockReturnValue(parentCardFor(target));
        const pointer = { clientX: 20, pointerId: 1 };
        fireEvent.pointerDown(link, { ...pointer, button: 0, clientY: 30 });
        fireEvent.pointerMove(window, { ...pointer, buttons: 1, clientY: 70 });
        fireEvent.pointerUp(window, { ...pointer, clientY: 70 });
      }
      vi.useFakeTimers();
      drag(a, b);
      expect(document.querySelector('[data-sidebar-thread-id="a"]')).toBeNull();
      expect(within(b.closest("li")!).getByRole("link", { name: /Open child thread: Row a/ })).not.toBeNull();
      drag(c, d);
      act(() => vi.advanceTimersByTime(12_000));
      vi.useRealTimers();
      expect(document.querySelector('[data-sidebar-thread-id="a"]')).toBeNull();
      expect(within(d.closest("li")!).getByRole("link", { name: /Open child thread: Row c/ })).not.toBeNull();
      expect(save).toHaveBeenCalledTimes(1);
      expect(document.querySelector("[data-drag-preview]")).toBeNull();
      await act(async () => {
        if (outcome === "success") pending.resolve({ ok: true, undoRevision });
        else pending.reject(new Error("Rejected"));
      });
      expect(save).toHaveBeenNthCalledWith(2, { threadId: "c", parentThreadId: "d", expectedParentId: null });
      if (outcome === "success") {
        expect(document.querySelector('[data-sidebar-thread-id="a"]')).toBeNull();
        expect(screen.getByRole("link", { name: /Open child thread: Row a/ })).not.toBeNull();
      } else {
        expect(screen.getByRole("link", { name: "Row a" })).not.toBeNull();
        expect(document.querySelector('[data-child-thread-id="a"]')).toBeNull();
      }
    },
  );

  it("reports a failed parent drop with an error toast", async () => {
    window.localStorage.setItem("bb-sidebar:active-sort:v1", "activity");
    renderReadyInbox({
      threads: [thread({ id: "a", title: "Thread A" }), thread({ id: "b", title: "Thread B" })],
      rpc: {
        setThreadParent: () => {
          throw new Error("Parent is no longer available");
        },
      },
    });
    const linkA = await screen.findByRole("link", { name: "Thread A" });
    const linkB = screen.getByRole("link", { name: "Thread B" });

    vi.useFakeTimers();
    mockVerticalRect(parentCardFor(linkB), 20, 40);
    vi.mocked(document.elementFromPoint).mockReturnValue(parentCardFor(linkB));
    fireEvent.pointerDown(linkA, { button: 0, clientX: 20, clientY: 0, pointerId: 1 });
    fireEvent.pointerMove(window, { buttons: 1, clientX: 20, clientY: 30, pointerId: 1 });
    fireEvent.pointerUp(window, { clientX: 20, clientY: 30, pointerId: 1 });
    vi.useRealTimers();

    await waitFor(() =>
      expect(toastMocks.error).toHaveBeenCalledWith("Could not update parent", {
        className: "bb-sidebar-toast",
        description: "Parent is no longer available",
      }),
    );
  });
});
