import { afterEach, describe, expect, it, vi } from "vitest";
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { makeThreadResponse } from "@get-bb/plugin-sdk/testing";
import plugin from "./server";
import { createFakePluginHost, deferred, disposers } from "./test-server";
import { ARCHIVE_RELEASE_WINDOW_MS, MAX_ARMED } from "./server-archive-release";

type Row = Awaited<ReturnType<BbPluginApi["sdk"]["threads"]["list"]>>[number];
type State = Pick<Row, "id" | "archivedAt" | "status" | "hasPendingInteraction" | "queuedWork">;

/** bb's list row for a thread, idle and unarchived unless overridden. */
const row = (state: State) =>
  ({
    ...makeThreadResponse({ id: state.id }),
    activity: {
      activeBackgroundAgentCount: 0,
      activeBackgroundCommandCount: 0,
      activePlanModeCount: 0,
      activeWorkflowCount: 0,
    },
    ...state,
  }) as unknown as Row;

const idle = (id: string, changes: Partial<State> = {}): State => ({
  id,
  archivedAt: null,
  status: "idle",
  hasPendingInteraction: false,
  queuedWork: "none",
  ...changes,
});

async function setup(initial: State[], stop = async (_: { threadId: string }) => ({ ok: true as const })) {
  const threads = new Map(initial.map((thread) => [thread.id, thread]));
  // Tests hold or fail the next reads to race them against events.
  const hooks: { beforeList?: () => Promise<void>; failList?: boolean } = {};
  const { bb, harness } = createFakePluginHost({
    pluginId: "bb-sidebar",
    sdk: {
      threads: {
        list: async ({ threadIds, archived }: { threadIds?: readonly string[]; archived?: boolean }) => {
          const read = [...threads.values()]
            .filter(
              (thread) =>
                (!threadIds || threadIds.includes(thread.id)) &&
                (archived === undefined || (thread.archivedAt !== null) === archived),
            )
            .map(row);
          await hooks.beforeList?.();
          if (hooks.failList) throw new Error("bb unavailable");
          return read;
        },
        stop,
      },
    },
  });
  await plugin(bb);
  disposers.push(() => harness.lifecycle.dispose());
  const emit = async (event: "thread.archived" | "thread.unarchived", id: string) => {
    const { archivedAt } = threads.get(id)!;
    await harness.behavior.emitThreadEvent(event, { thread: makeThreadResponse({ id, archivedAt }) });
  };
  const archive = async (id: string, changes: Partial<State> = {}) => {
    threads.set(id, { ...threads.get(id)!, archivedAt: Date.now(), ...changes });
    await emit("thread.archived", id);
  };
  const stopped = () =>
    harness.inspection.sdk.callsTo("threads.stop").map(([input]) => (input as { threadId: string }).threadId);
  const lists = () => harness.inspection.sdk.callsTo("threads.list").length;
  const listSizes = () =>
    harness.inspection.sdk
      .callsTo("threads.list")
      .map(([input]) => (input as { threadIds: readonly string[] }).threadIds.length);
  return { harness, threads, hooks, emit, archive, stopped, lists, listSizes };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("releasing runtimes after an archive", () => {
  it("stops nothing until bb reports the archive", async () => {
    const { harness, stopped } = await setup([idle("thr_1"), idle("thr_child")]);

    await expect(harness.behavior.callRpc("releaseRuntimes", { threadIds: ["thr_1", "thr_child"] })).resolves.toEqual({
      ok: true,
    });

    // A cancelled or failed archive never fires `thread.archived`.
    expect(stopped()).toEqual([]);
  });

  it("stops each requested thread once bb archives it while idle", async () => {
    const { harness, archive, stopped } = await setup([idle("thr_1"), idle("thr_child"), idle("thr_other")]);
    await harness.behavior.callRpc("releaseRuntimes", { threadIds: ["thr_1", "thr_child"] });

    await archive("thr_1");
    await archive("thr_child");
    await archive("thr_other");
    await archive("thr_1");

    expect(stopped()).toEqual(["thr_1", "thr_child"]);
  });

  it("costs no lookup for archives the sidebar did not request", async () => {
    const { archive, stopped, lists } = await setup([idle("thr_other")]);

    await archive("thr_other");

    expect(lists()).toBe(0);
    expect(stopped()).toEqual([]);
  });

  it.each([
    ["working", { status: "active" }],
    ["stopping", { status: "stopping" }],
    ["asking", { hasPendingInteraction: true }],
    ["queued", { queuedWork: "waiting" }],
  ] as const)("leaves a thread archived while %s to bb", async (_, changes) => {
    const { harness, archive, stopped } = await setup([idle("thr_1")]);
    await harness.behavior.callRpc("releaseRuntimes", { threadIds: ["thr_1"] });

    await archive("thr_1", changes);

    expect(stopped()).toEqual([]);
  });

  it("re-reads the thread and stops nothing once it was unarchived again", async () => {
    const { harness, stopped, lists } = await setup([idle("thr_1")]);
    await harness.behavior.callRpc("releaseRuntimes", { threadIds: ["thr_1"] });

    // The event arrives after the user already undid the archive.
    await harness.behavior.emitThreadEvent("thread.archived", {
      thread: makeThreadResponse({ id: "thr_1", archivedAt: Date.now() }),
    });
    expect(lists()).toBe(2);

    expect(stopped()).toEqual([]);
  });

  it("forgets a request once the thread is unarchived", async () => {
    const { harness, emit, archive, stopped } = await setup([idle("thr_1")]);
    await harness.behavior.callRpc("releaseRuntimes", { threadIds: ["thr_1"] });

    await emit("thread.unarchived", "thr_1");
    await archive("thr_1");

    expect(stopped()).toEqual([]);
  });

  it("forgets a request whose confirmation never came", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { harness, archive, stopped } = await setup([idle("thr_1")]);
    await harness.behavior.callRpc("releaseRuntimes", { threadIds: ["thr_1"] });

    vi.setSystemTime(Date.now() + ARCHIVE_RELEASE_WINDOW_MS + 1);
    await archive("thr_1");

    expect(stopped()).toEqual([]);
  });

  it("releases a thread whose archive landed before the request", async () => {
    const { harness, emit, archive, stopped } = await setup([idle("thr_1", { archivedAt: 1 }), idle("thr_child")]);

    await harness.behavior.callRpc("releaseRuntimes", { threadIds: ["thr_1", "thr_child"] });
    expect(stopped()).toEqual(["thr_1"]);

    // The child stays armed for its own event; the parent is not stopped twice.
    await archive("thr_child");
    await emit("thread.archived", "thr_1");
    expect(stopped()).toEqual(["thr_1", "thr_child"]);
  });

  it("keeps releasing when one stop fails", async () => {
    const { harness, stopped } = await setup(
      [idle("thr_offline", { archivedAt: 1 }), idle("thr_1", { archivedAt: 1 })],
      async ({ threadId }) => {
        if (threadId === "thr_offline") throw new Error("host offline");
        return { ok: true as const };
      },
    );

    await expect(harness.behavior.callRpc("releaseRuntimes", { threadIds: ["thr_offline", "thr_1"] })).resolves.toEqual(
      { ok: true },
    );
    expect(stopped()).toEqual(["thr_offline", "thr_1"]);
  });
  it("does not stop a thread unarchived while its archived read is in flight", async () => {
    const { harness, threads, hooks, emit, stopped } = await setup([idle("thr_1")]);
    await harness.behavior.callRpc("releaseRuntimes", { threadIds: ["thr_1"] });
    const held = deferred<void>();
    hooks.beforeList = () => held.promise;

    threads.set("thr_1", { ...threads.get("thr_1")!, archivedAt: Date.now() });
    const pending = emit("thread.archived", "thr_1");
    await vi.waitFor(() => expect(harness.inspection.sdk.callsTo("threads.list")).toHaveLength(2));
    // The read already saw the archive; the undo lands before it returns.
    threads.set("thr_1", { ...threads.get("thr_1")!, archivedAt: null });
    const undo = emit("thread.unarchived", "thr_1");
    held.resolve();
    await Promise.all([pending, undo]);

    expect(stopped()).toEqual([]);
  });

  it("stops a thread once when its event races the request's own read", async () => {
    const { harness, threads, hooks, emit, stopped } = await setup([idle("thr_1", { archivedAt: 1 })]);
    const held = deferred<void>();
    hooks.beforeList = () => held.promise;

    const request = harness.behavior.callRpc("releaseRuntimes", { threadIds: ["thr_1"] });
    await vi.waitFor(() => expect(harness.inspection.sdk.callsTo("threads.list")).toHaveLength(1));
    const event = emit("thread.archived", "thr_1");
    await vi.waitFor(() => expect(harness.inspection.sdk.callsTo("threads.list")).toHaveLength(2));
    held.resolve();
    await Promise.all([request, event]);

    expect(threads.get("thr_1")!.archivedAt).toBe(1);
    expect(stopped()).toEqual(["thr_1"]);
  });

  it("forgets a request once the thread is deleted", async () => {
    const { harness, archive, stopped } = await setup([idle("thr_1")]);
    await harness.behavior.callRpc("releaseRuntimes", { threadIds: ["thr_1"] });

    await harness.behavior.emitThreadEvent("thread.deleted", { thread: makeThreadResponse({ id: "thr_1" }) });
    await archive("thr_1");

    expect(stopped()).toEqual([]);
  });

  it("stops nothing and still answers when bb cannot be read", async () => {
    const { harness, hooks, archive, stopped } = await setup([idle("thr_1", { archivedAt: 1 }), idle("thr_2")]);
    hooks.failList = true;

    await expect(harness.behavior.callRpc("releaseRuntimes", { threadIds: ["thr_1", "thr_2"] })).resolves.toEqual({
      ok: true,
    });
    await archive("thr_2");

    expect(stopped()).toEqual([]);
  });

  it("reads within bb's id cap and arms a bounded set", async () => {
    const ids = Array.from({ length: MAX_ARMED + 50 }, (_, index) => `thr_${index}`);
    const { harness, listSizes } = await setup(ids.map((id) => idle(id)));

    await harness.behavior.callRpc("releaseRuntimes", { threadIds: ids });

    expect(Math.max(...listSizes())).toBeLessThanOrEqual(100);
    expect(listSizes().reduce((sum, size) => sum + size, 0)).toBe(MAX_ARMED);
  });
  it("does not stop a thread unarchived while its stop waits behind slower ones", async () => {
    const ids = ["thr_1", "thr_2", "thr_3", "thr_4", "thr_5"];
    const slow = deferred<void>();
    const { harness, threads, emit, stopped } = await setup(
      ids.map((id) => idle(id, { archivedAt: 1 })),
      async ({ threadId }) => {
        if (threadId !== "thr_5") await slow.promise;
        return { ok: true as const };
      },
    );

    const request = harness.behavior.callRpc("releaseRuntimes", { threadIds: ids });
    // Four workers wait on slow stops; thr_5 is queued behind them.
    await vi.waitFor(() => expect(stopped()).toHaveLength(4));
    threads.set("thr_5", { ...threads.get("thr_5")!, archivedAt: null });
    await emit("thread.unarchived", "thr_5");
    slow.resolve();
    await request;

    expect(stopped()).toEqual(["thr_1", "thr_2", "thr_3", "thr_4"]);
  });
});
