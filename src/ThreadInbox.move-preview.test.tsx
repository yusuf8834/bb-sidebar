import { act, fireEvent, renderHook, screen, waitFor, within } from "@testing-library/react";
import type { PluginSidebarThread } from "@get-bb/plugin-sdk";
import { describe, expect, it, vi } from "vitest";
import { deferred, loadInboxApp, renderReadyInbox, thread, toastMocks } from "./test-inbox";
import type { LifecycleRows } from "./useLifecycleRows";

await loadInboxApp();
const { usePendingNests } = await import("./useThreadDragReparent");
const { useMovePreview } = await import("./useMovePreview");

const settledRow = (threadId: string) => ({
  threadId,
  settledAt: 200,
  settledOverride: "settled" as const,
  snoozedUntil: null,
  snoozedAt: null,
});
const region = (name: string) => screen.queryByRole("region", { name });
const ids = (name: string) =>
  [...(region(name)?.querySelectorAll<HTMLElement>("[data-sidebar-thread-id]") ?? [])].map(
    (row) => row.dataset.sidebarThreadId,
  );

async function openMenu(title: string) {
  fireEvent.contextMenu(await screen.findByText(title));
  return screen.findByRole("menu", { name: "Thread actions" });
}
async function chooseParent(title: string, parent: string) {
  fireEvent.keyDown(within(await openMenu(title)).getByText("Parent"), { key: "ArrowRight" });
  const search = await screen.findByRole("textbox", { name: "Search parent threads" });
  const menu = search.closest<HTMLElement>('[role="menu"]')!;
  fireEvent.click(within(menu).getByRole("menuitemradio", { name: parent }));
}

describe("moves chosen in a row's menu", () => {
  it.each(["Active", "Settled"])("pins a thread from %s above the other pins on click", async (shelf) => {
    const saving = deferred<{ ok: boolean }>();
    const pin = vi.fn(() => saving.promise);
    renderReadyInbox({
      threads: [thread({ id: "old", title: "Older pin", isPinned: true }), thread({ id: "new", title: "New pin" })],
      rpc: { pin, listLifecycle: () => ({ rows: shelf === "Settled" ? [settledRow("new")] : [] }) },
    });
    const section = await screen.findByRole("region", { name: shelf });
    if (shelf === "Settled") fireEvent.click(within(section).getByRole("button", { expanded: false }));
    fireEvent.click(within(await openMenu("New pin")).getByRole("menuitem", { name: "Pin" }));
    await waitFor(() => expect(ids("Pinned")).toEqual(["new", "old"]));
    expect(pin).toHaveBeenCalledTimes(1);
    expect(ids(shelf)).toEqual([]);
    // The answer comes before bb's own update; the row must not jump back in between.
    await act(async () => saving.resolve({ ok: true }));
    expect(ids("Pinned")).toEqual(["new", "old"]);
  });

  it.each(["menu", "button"])("unpins after the pin is saved when Unpin follows at once from the %s", async (from) => {
    const saving = deferred<{ ok: boolean }>();
    const view = renderReadyInbox({
      threads: [thread({ id: "new", title: "New pin" })],
      rpc: { pin: () => saving.promise },
    });
    const sent = () => view.sdkCalls.map(({ method }) => method).filter((method) => /pin$/i.test(method));
    fireEvent.click(within(await openMenu("New pin")).getByRole("menuitem", { name: "Pin" }));
    await waitFor(() => expect(ids("Pinned")).toEqual(["new"]));
    if (from === "menu") fireEvent.click(within(await openMenu("New pin")).getByRole("menuitem", { name: "Unpin" }));
    else fireEvent.click(await screen.findByRole("button", { name: "Unpin New pin" }));
    // Sent now, the unpin could overtake the pin.
    await act(async () => {});
    expect(sent()).toEqual([]);
    await act(async () => saving.resolve({ ok: true }));
    await waitFor(() => expect(ids("Active")).toEqual(["new"]));
    expect(sent()).toEqual(["threads.unpin"]);
  });

  it("nests a thread under the chosen parent on click, and puts it back when that fails", async () => {
    const saving = deferred<{ ok: boolean }>();
    renderReadyInbox({
      threads: [thread({ id: "child", title: "Loose thread" }), thread({ id: "next", title: "Next parent" })],
      rpc: { setThreadParent: () => saving.promise },
    });
    await chooseParent("Loose thread", "Next parent");
    await waitFor(() => expect(ids("Active")).toEqual(["next"]));
    fireEvent.click(within(region("Active")!).getByRole("button", { name: "1 child thread" }));
    expect(await screen.findByRole("link", { name: /Open child thread: Loose thread/ })).toBeDefined();
    await act(async () => saving.reject(new Error("Parent is no longer available")));
    await waitFor(() => expect(screen.queryByRole("link", { name: /Open child thread/ })).toBeNull());
    expect(ids("Active").sort()).toEqual(["child", "next"]);
    expect(toastMocks.error).toHaveBeenCalledWith("Could not update parent", expect.anything());
  });

  it("takes a thread out of its parent on click", async () => {
    localStorage.setItem("bb-sidebar:child-expansion:v1", JSON.stringify(["parent"]));
    const saving = deferred<{ ok: boolean }>();
    renderReadyInbox({
      threads: [
        thread({ id: "parent", title: "Parent thread" }),
        thread({ id: "child", title: "Nested thread", parentThreadId: "parent" }),
      ],
      rpc: { setThreadParent: () => saving.promise },
    });
    await screen.findByRole("link", { name: /Open child thread: Nested thread/ });
    await chooseParent("Nested thread", "None");
    await waitFor(() => expect(screen.queryByRole("link", { name: /Open child thread/ })).toBeNull());
    expect(ids("Active").sort()).toEqual(["child", "parent"]);
    await act(async () => saving.resolve({ ok: true }));
    expect(ids("Active").sort()).toEqual(["child", "parent"]);
  });
});

describe("holding a menu move until bb confirms it", () => {
  type Rows = LifecycleRows["rows"];
  const row = (values: object) =>
    new Map([["a", { ...settledRow("a"), settledAt: null, ...values }]]) as unknown as Rows;
  const settled = new Map([["a", settledRow("a")]]) as unknown as Rows;
  const none = new Map() as unknown as Rows;

  function mount(initial: PluginSidebarThread, rows: Rows) {
    const view = renderHook(
      ({ threads, rows }: { threads: PluginSidebarThread[]; rows: Rows }) => {
        const nests = usePendingNests(threads, rows);
        return { nests, ...useMovePreview(nests, ["p"]) };
      },
      { initialProps: { threads: [initial, thread({ id: "p", isPinned: true })], rows } },
    );
    return {
      host: (next: PluginSidebarThread, rows: Rows) =>
        view.rerender({ threads: [next, thread({ id: "p", isPinned: true })], rows }),
      preview: (move: Parameters<typeof view.result.current.previewMove>[1]) => {
        let preview!: ReturnType<typeof view.result.current.previewMove>;
        act(() => {
          preview = view.result.current.previewMove(initial, move);
        });
        return { saved: () => act(() => preview.saved()), cancel: () => act(() => preview.cancel()) };
      },
      state: () => ({
        shown: view.result.current.nests.projected.find((t) => t.id === "a")!,
        returning: view.result.current.nests.returningIds.has("a"),
        order: view.result.current.nests.pinOrder,
      }),
    };
  }

  it("keeps a pin in place until its pin, position and shelf have all arrived", () => {
    const before = thread({ id: "a" });
    const { host, preview, state } = mount(before, settled);
    const move = preview({ pin: true });
    expect(state()).toMatchObject({ shown: { isPinned: true }, returning: true, order: ["a", "p"] });
    move.saved();
    const pinned = { ...before, isPinned: true, pinnedAt: 5, pinSortKey: null };
    host(pinned, settled);
    expect(state().returning).toBe(true);
    host({ ...pinned, pinSortKey: "A" }, settled);
    expect(state().returning).toBe(true);
    host({ ...pinned, pinSortKey: "A" }, none);
    expect(state()).toMatchObject({ returning: false, order: undefined });
  });

  it("follows a thread that is filed away again before its pin was confirmed", () => {
    const before = thread({ id: "a" });
    const { host, preview, state } = mount(before, settled);
    preview({ pin: true }).saved();
    host({ ...before, isPinned: true, pinnedAt: 5, pinSortKey: "A" }, row({ parkedAt: 900 }));
    expect(state().returning).toBe(false);
  });

  it("follows a thread unpinned again before the pin's answer came", () => {
    const before = thread({ id: "a" });
    const { host, preview, state } = mount(before, none);
    const move = preview({ pin: true });
    host({ ...before, isPinned: true, pinnedAt: 5, pinSortKey: "A" }, none);
    expect(state().shown.isPinned).toBe(true);
    host(before, none);
    expect(state()).toMatchObject({ shown: { isPinned: false }, returning: false });
    move.saved();
    expect(state()).toMatchObject({ shown: { isPinned: false }, returning: false });
  });

  it("follows a thread settled before the pin's answer came", () => {
    const before = thread({ id: "a" });
    const { host, preview, state } = mount(before, none);
    preview({ pin: true });
    host(before, settled);
    expect(state()).toMatchObject({ shown: { isPinned: false }, returning: false });
  });

  it("keeps a newer move when an older one fails", () => {
    const { preview, state } = mount(thread({ id: "a" }), none);
    const pin = preview({ pin: true });
    const nest = preview({ parentThreadId: "p" });
    pin.cancel();
    expect(state().shown.parentThreadId).toBe("p");
    nest.cancel();
    expect(state().shown).toMatchObject({ parentThreadId: null, isPinned: false });
  });

  it("goes back at once when the pin fails, and after a while when bb never confirms it", () => {
    vi.useFakeTimers();
    const { preview, state } = mount(thread({ id: "a" }), none);
    preview({ pin: true }).cancel();
    expect(state()).toMatchObject({ shown: { isPinned: false }, returning: false, order: undefined });
    const move = preview({ pin: true });
    act(() => vi.advanceTimersByTime(60_000));
    expect(state().returning).toBe(true);
    move.saved();
    act(() => vi.advanceTimersByTime(10_000));
    expect(state().returning).toBe(false);
  });

  it("leaves the shelf and the pin of an un-nested thread to bb", () => {
    const before = thread({ id: "a", parentThreadId: "p", isPinned: true });
    const { host, preview, state } = mount(before, settled);
    preview({ parentThreadId: null }).saved();
    expect(state()).toMatchObject({ shown: { parentThreadId: null, isPinned: true }, returning: false });
    host({ ...before, parentThreadId: null }, settled);
    expect(state()).toMatchObject({ shown: { parentThreadId: null }, order: undefined });
  });
});
