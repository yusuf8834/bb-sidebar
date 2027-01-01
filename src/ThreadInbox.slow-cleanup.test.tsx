import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  deferred,
  inbox,
  listProps,
  loadInboxApp,
  parkFromCard,
  parkingActions,
  SETTLED_NOTHING,
  thread,
  toastMocks,
} from "./test-inbox";
import { renderSlot } from "./test-slot";

await loadInboxApp();

const TOKEN = "98bb67b5-b58b-4fc4-9a55-34e557dc8f55";
const SHELVED = { settle: "Thread settled", snooze: "Thread snoozed", park: "Thread parked" };

/** The open thread, on a machine that is slow to stop its agent. */
function renderOpenThread() {
  const cleanUp = deferred<{ reclaim: typeof SETTLED_NOTHING }>();
  const getReclaimResult = vi.fn((_input: unknown) => cleanUp.promise);
  const getThreadPorts = vi.fn(() => ({ ports: [{ port: 3000, pid: 1234 }] }));
  const rows: object[] = [];
  const saved = { ok: true, revision: TOKEN, undoToken: TOKEN, reclaimToken: TOKEN };
  toastMocks.success.mockReturnValue(41);
  const rendered = renderSlot(
    inbox,
    { ...listProps, activeThreadId: "open" },
    {
      sidebarThreads: {
        status: "ready",
        threads: [thread({ id: "open", title: "On screen" })],
        projects: [{ id: "proj_1", name: "bb", isPersonal: false, href: "", settingsHref: "" }],
      },
      rpc: {
        listLifecycle: () => ({ rows: [...rows] }),
        settle: () => saved,
        park: () => saved,
        snooze: () => saved,
        unsettle: () => ({ ok: true }),
        getReclaimResult,
        getThreadPorts,
      },
    },
  );
  const left = () => rendered.navigateCalls.some((call) => call.method === "toCompose");
  const shown = (message: string) => toastMocks.success.mock.calls.filter(([text]) => text === message);
  return { rendered, cleanUp, rows, getReclaimResult, getThreadPorts, left, shown };
}

const card = async () => (await screen.findByText("On screen")).closest("li")!;

describe("filing away the open thread on a slow machine", () => {
  it.each(parkingActions)("%s leaves the thread and offers Undo before the clean-up is done", async (action) => {
    const { cleanUp, getReclaimResult, left, shown } = renderOpenThread();
    await parkFromCard(await card(), action);
    await waitFor(() => expect(shown(SHELVED[action])).toHaveLength(1));
    expect(left()).toBe(true);
    expect(shown(SHELVED[action])[0]![1]).toMatchObject({ action: { label: "Undo" } });
    expect(getReclaimResult).toHaveBeenCalledExactlyOnceWith({ reclaimToken: TOKEN });

    await act(async () => cleanUp.resolve({ reclaim: { ...SETTLED_NOTHING, keptTerminals: 2 } }));
    await waitFor(() => expect(shown(SHELVED[action])).toHaveLength(2));
    expect(shown(SHELVED[action])[1]![1]).toMatchObject({
      id: 41,
      description: expect.stringMatching(
        action === "snooze" ? /^Wakes .+ · 2 terminals left running$/ : /^2 terminals/,
      ),
      action: { label: "Undo" },
    });
  });

  it("asks about ports only once the agent has stopped", async () => {
    const { cleanUp, getThreadPorts, shown } = renderOpenThread();
    await parkFromCard(await card(), "settle");
    await waitFor(() => expect(shown("Thread settled")).toHaveLength(1));
    await act(async () => {});
    expect(getThreadPorts).not.toHaveBeenCalled();
    await act(async () => cleanUp.resolve({ reclaim: SETTLED_NOTHING }));
    await waitFor(() =>
      expect(toastMocks.message).toHaveBeenCalledWith("Close this thread's ports?", expect.anything()),
    );
  });

  it("keeps quiet about ports and reminders after Undo", async () => {
    const { rendered, cleanUp, getThreadPorts, shown } = renderOpenThread();
    await parkFromCard(await card(), "settle");
    await waitFor(() => expect(shown("Thread settled")).toHaveLength(1));
    await act(async () => shown("Thread settled")[0]![1].action.onClick());
    expect(rendered.rpcCalls).toContainEqual({ method: "unsettle", input: { threadId: "open", undoToken: TOKEN } });
    await act(async () => cleanUp.resolve({ reclaim: { ...SETTLED_NOTHING, keptTerminals: 2 } }));
    await waitFor(() => expect(getThreadPorts).toHaveBeenCalled());
    await act(async () => {});
    expect(shown("Thread settled")).toHaveLength(1);
    expect(toastMocks.message).not.toHaveBeenCalled();
  });

  it("keeps quiet about a settle that Un-settle replaced", async () => {
    const { rendered, cleanUp, rows, shown } = renderOpenThread();
    await parkFromCard(await card(), "settle");
    await waitFor(() => expect(shown("Thread settled")).toHaveLength(1));
    shown("Thread settled")[0]![1].onAutoClose();
    rows.push({
      threadId: "open",
      settledAt: Date.now(),
      settledOverride: "settled",
      snoozedUntil: null,
      snoozedAt: null,
    });
    await act(async () => void (await rendered.experimental_invalidateRpc(["lifecycle"])));
    const shelf = await screen.findByRole("region", { name: "Settled" });
    fireEvent.click(within(shelf).getByRole("button", { expanded: false }));
    fireEvent.click(within(shelf).getByRole("button", { name: "Un-settle thread" }));
    await waitFor(() => expect(rendered.rpcCalls).toContainEqual({ method: "unsettle", input: { threadId: "open" } }));
    await act(async () => cleanUp.resolve({ reclaim: { ...SETTLED_NOTHING, keptTerminals: 2 } }));
    expect(shown("Thread settled")).toHaveLength(1);
  });

  it("still files the thread away when the clean-up's result is lost", async () => {
    const { cleanUp, left, shown } = renderOpenThread();
    await parkFromCard(await card(), "park");
    await act(async () => cleanUp.reject(new Error("backend reloading")));
    // Once more for the same toast, which now closes after the usual time.
    await waitFor(() => expect(shown("Thread parked")).toHaveLength(2));
    expect(shown("Thread parked")[1]![1]).toMatchObject({ id: 41, description: undefined, duration: undefined });
    expect(left()).toBe(true);
    expect(toastMocks.error).not.toHaveBeenCalled();
  });
});
