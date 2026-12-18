import { afterEach, describe, expect, it, vi } from "vitest";
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { makeThreadResponse } from "@get-bb/plugin-sdk/testing";
import plugin from "./server";
import { createFakePluginHost, deferred, disposers } from "./test-server";
import { ARCHIVE_RELEASE_WINDOW_MS, CONCURRENCY, MAX_ARMED } from "./server-archive-release";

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

const range = (count: number, prefix = "thr") => Array.from({ length: count }, (_, index) => `${prefix}_${index}`);

const isArchiveRead = (input: unknown) => {
  const { threadIds, archived } = input as { threadIds?: readonly string[]; archived?: boolean };
  return archived === true && threadIds !== undefined;
};

/** Fake reads and stops resolve in microtasks unless a test holds them; a real macrotask outlasts them. */
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

async function setup(
  initial: State[],
  stop: (input: { threadId: string }) => Promise<unknown> = async () => undefined,
) {
  const threads = new Map(initial.map((thread) => [thread.id, thread]));
  // Tests hold or fail the next reads to race them against events.
  const hooks: {
    beforeList?: () => Promise<void>;
    failList?: boolean;
    throwSync?: { call: "list" | "stop"; times: number };
  } = {};
  const throwSync = (call: "list" | "stop") => {
    if (hooks.throwSync?.call !== call || hooks.throwSync.times === 0) return;
    hooks.throwSync.times--;
    throw new Error(`${call} threw`);
  };
  // Reads and stops in flight together, to check the shared limit.
  const load = { running: 0, peak: 0 };
  const track = async <T>(work: () => Promise<T>) => {
    load.peak = Math.max(load.peak, ++load.running);
    try {
      return await work();
    } finally {
      load.running--;
    }
  };
  const { bb, harness } = createFakePluginHost({
    pluginId: "bb-sidebar",
    sdk: {
      threads: {
        list: ({ threadIds, archived }: { threadIds?: readonly string[]; archived?: boolean }) => {
          const read = () =>
            [...threads.values()]
              .filter(
                (thread) =>
                  (!threadIds || threadIds.includes(thread.id)) &&
                  (archived === undefined || (thread.archivedAt !== null) === archived),
              )
              .map(row);
          // Other sidebar modules list threads too; hooks and load apply to the archive reads only.
          if (!isArchiveRead({ threadIds, archived })) return Promise.resolve(read());
          throwSync("list");
          return track(async () => {
            const rows = read();
            await hooks.beforeList?.();
            if (hooks.failList) throw new Error("bb unavailable");
            return rows;
          });
        },
        stop: (input: { threadId: string }) => {
          throwSync("stop");
          return track(() => stop(input)).then(() => ({ ok: true as const }));
        },
      },
    },
  });
  await plugin(bb);
  disposers.push(() => harness.lifecycle.dispose());
  /** Asks for a release; it answers before its reads and stops run. */
  const request = (threadIds: string[]) => harness.behavior.callRpc("releaseRuntimes", { threadIds });
  const emit = async (event: "thread.archived" | "thread.unarchived" | "thread.deleted", id: string) => {
    const archivedAt = threads.get(id)?.archivedAt ?? null;
    await harness.behavior.emitThreadEvent(event, { thread: makeThreadResponse({ id, archivedAt }) });
  };
  const setArchived = (id: string, archivedAt: number | null) => {
    threads.set(id, { ...threads.get(id)!, archivedAt });
  };
  const archive = async (id: string, changes: Partial<State> = {}) => {
    threads.set(id, { ...threads.get(id)!, archivedAt: Date.now(), ...changes });
    await emit("thread.archived", id);
    await settle();
  };
  const stopped = () =>
    harness.inspection.sdk.callsTo("threads.stop").map(([input]) => (input as { threadId: string }).threadId);
  const listSizes = () =>
    harness.inspection.sdk
      .callsTo("threads.list")
      .filter(([input]) => isArchiveRead(input))
      .map(([input]) => (input as { threadIds: readonly string[] }).threadIds.length);
  const lists = () => listSizes().length;
  return { harness, threads, hooks, load, request, emit, setArchived, archive, stopped, lists, listSizes };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("releasing runtimes after an archive", () => {
  it("stops nothing until bb reports the archive", async () => {
    const { request, stopped } = await setup([idle("thr_1"), idle("thr_child")]);

    await expect(request(["thr_1", "thr_child"])).resolves.toEqual({ ok: true });
    await settle();

    // A cancelled or failed archive never fires `thread.archived`.
    expect(stopped()).toEqual([]);
  });

  it("stops each requested thread once bb archives it while idle", async () => {
    const { request, archive, stopped } = await setup([idle("thr_1"), idle("thr_child"), idle("thr_other")]);
    await request(["thr_1", "thr_child"]);
    await settle();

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
    const { request, archive, stopped } = await setup([idle("thr_1")]);
    await request(["thr_1"]);
    await settle();

    await archive("thr_1", changes);
    // The busy thread's arm is spent, so a later archive event stops nothing either.
    await archive("thr_1", { status: "idle", hasPendingInteraction: false, queuedWork: "none" });

    expect(stopped()).toEqual([]);
  });

  it("re-reads the thread and stops nothing once it was unarchived again", async () => {
    const { harness, request, stopped, lists } = await setup([idle("thr_1")]);
    await request(["thr_1"]);
    await settle();

    // The event arrives after the user already undid the archive.
    await harness.behavior.emitThreadEvent("thread.archived", {
      thread: makeThreadResponse({ id: "thr_1", archivedAt: Date.now() }),
    });
    await settle();

    expect(lists()).toBe(2);
    expect(stopped()).toEqual([]);
  });

  it.each(["thread.unarchived", "thread.deleted"] as const)("forgets a request after %s", async (event) => {
    const { request, emit, archive, stopped } = await setup([idle("thr_1")]);
    await request(["thr_1"]);
    await settle();

    await emit(event, "thr_1");
    await archive("thr_1");

    expect(stopped()).toEqual([]);
  });

  it("forgets a request whose confirmation never came", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { request, archive, stopped } = await setup([idle("thr_1")]);
    await request(["thr_1"]);
    await settle();

    vi.setSystemTime(Date.now() + ARCHIVE_RELEASE_WINDOW_MS + 1);
    await archive("thr_1");

    expect(stopped()).toEqual([]);
  });

  it("releases a thread whose archive landed before the request", async () => {
    const { request, emit, archive, stopped } = await setup([idle("thr_1", { archivedAt: 1 }), idle("thr_child")]);

    await request(["thr_1", "thr_child"]);
    await settle();
    expect(stopped()).toEqual(["thr_1"]);

    // The child stays armed for its own event; the parent is not stopped twice.
    await archive("thr_child");
    await emit("thread.archived", "thr_1");
    await settle();
    expect(stopped()).toEqual(["thr_1", "thr_child"]);
  });

  it("keeps releasing when one stop fails", async () => {
    const { request, stopped } = await setup(
      [idle("thr_offline", { archivedAt: 1 }), idle("thr_1", { archivedAt: 1 })],
      async ({ threadId }) => {
        if (threadId === "thr_offline") throw new Error("host offline");
      },
    );

    await expect(request(["thr_offline", "thr_1"])).resolves.toEqual({ ok: true });
    await settle();
    expect(stopped()).toEqual(["thr_offline", "thr_1"]);
  });

  it("stops nothing and still answers when bb cannot be read", async () => {
    const { hooks, request, archive, stopped } = await setup([idle("thr_1", { archivedAt: 1 }), idle("thr_2")]);
    hooks.failList = true;

    await expect(request(["thr_1", "thr_2"])).resolves.toEqual({ ok: true });
    await settle();
    await archive("thr_2");

    expect(stopped()).toEqual([]);
  });

  it("does not stop a thread unarchived while its archived read is in flight", async () => {
    const { hooks, request, emit, setArchived, stopped, lists } = await setup([idle("thr_1")]);
    await request(["thr_1"]);
    await settle();
    const held = deferred<void>();
    hooks.beforeList = () => held.promise;

    setArchived("thr_1", Date.now());
    await emit("thread.archived", "thr_1");
    await vi.waitFor(() => expect(lists()).toBe(2));
    // The read already saw the archive; the undo lands before it returns.
    setArchived("thr_1", null);
    await emit("thread.unarchived", "thr_1");
    held.resolve();
    await settle();

    expect(stopped()).toEqual([]);
  });

  it("does not lose an archive that lands while the request's own read is in flight", async () => {
    const { hooks, request, emit, setArchived, stopped, lists } = await setup([idle("thr_1")]);
    const held = deferred<void>();
    hooks.beforeList = () => held.promise;

    await request(["thr_1"]);
    await vi.waitFor(() => expect(lists()).toBe(1));
    // The request's read saw the thread unarchived; the archive and its event land now.
    setArchived("thr_1", 1);
    await emit("thread.archived", "thr_1");
    held.resolve();
    await settle();

    expect(lists()).toBe(2);
    expect(stopped()).toEqual(["thr_1"]);
  });

  it("stops a thread once when its event races the request's own read", async () => {
    const { hooks, request, emit, stopped, lists } = await setup([idle("thr_1", { archivedAt: 1 })]);
    const held = deferred<void>();
    hooks.beforeList = () => held.promise;

    await request(["thr_1"]);
    await vi.waitFor(() => expect(lists()).toBe(1));
    await emit("thread.archived", "thr_1");
    held.resolve();
    await settle();

    expect(stopped()).toEqual(["thr_1"]);
  });

  it("does not stop a thread unarchived while its stop waits behind slower ones", async () => {
    const ids = range(CONCURRENCY + 1);
    const last = ids.at(-1)!;
    const slow = deferred<void>();
    const { request, emit, setArchived, stopped } = await setup(
      ids.map((id) => idle(id, { archivedAt: 1 })),
      async ({ threadId }) => {
        if (threadId !== last) await slow.promise;
      },
    );

    await request(ids);
    // Every slot waits on a slow stop; the last thread's stop is queued behind them.
    await vi.waitFor(() => expect(stopped()).toHaveLength(CONCURRENCY));
    setArchived(last, null);
    await emit("thread.unarchived", last);
    slow.resolve();
    await settle();

    expect(stopped()).toEqual(ids.slice(0, CONCURRENCY));
  });

  it("reads in batches within bb's id cap, a bounded set, and the shared limit", async () => {
    const ids = range(MAX_ARMED + 50);
    const { request, load, listSizes } = await setup(ids.map((id) => idle(id)));

    await request(ids);
    await settle();

    expect(Math.max(...listSizes())).toBeLessThanOrEqual(100);
    expect(listSizes().reduce((sum, size) => sum + size, 0)).toBe(MAX_ARMED);
    expect(load.peak).toBeLessThanOrEqual(CONCURRENCY);
  });

  it("shares four slots across 100 simultaneous archive events without holding the events", async () => {
    const ids = range(100);
    const held = deferred<void>();
    const { request, emit, setArchived, load, stopped, lists } = await setup(
      ids.map((id) => idle(id)),
      () => held.promise,
    );
    await request(ids);
    await settle();
    for (const id of ids) setArchived(id, 1);

    // Every handler returns while the stops are still blocked.
    await Promise.all(ids.map((id) => emit("thread.archived", id)));
    await vi.waitFor(() => expect(stopped()).toHaveLength(CONCURRENCY));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(stopped()).toHaveLength(CONCURRENCY);
    expect(load.peak).toBe(CONCURRENCY);
    held.resolve();
    await settle();

    expect(new Set(stopped()).size).toBe(100);
    expect(stopped()).toHaveLength(100);
    expect(load.peak).toBe(CONCURRENCY);
    // The events' reads were batched: one for the request, then a few for 100 events.
    expect(lists()).toBeLessThanOrEqual(1 + CONCURRENCY + 1);
  });

  it("shares the limit between a request and events and honors undo while queued", async () => {
    const early = range(30, "early");
    const late = range(30, "late");
    const held = deferred<void>();
    const { request, emit, setArchived, load, stopped } = await setup(
      [...early.map((id) => idle(id, { archivedAt: 1 })), ...late.map((id) => idle(id))],
      () => held.promise,
    );
    await request(late);
    await settle();

    // A request whose threads are already archived overlaps archive events for others.
    for (const id of late) setArchived(id, 1);
    await request(early);
    await Promise.all(late.map((id) => emit("thread.archived", id)));
    await vi.waitFor(() => expect(stopped()).toHaveLength(CONCURRENCY));
    const undone = [early.at(-1)!, late.at(-1)!];
    for (const id of undone) {
      setArchived(id, null);
      await emit("thread.unarchived", id);
    }
    await emit("thread.deleted", late.at(-2)!);
    held.resolve();
    await settle();

    const expected = [...early, ...late].filter((id) => !undone.includes(id) && id !== late.at(-2));
    expect(new Set(stopped())).toEqual(new Set(expected));
    expect(stopped()).toHaveLength(expected.length);
    expect(load.peak).toBe(CONCURRENCY);
  });
  it("frees its slot when a read or stop throws synchronously", async () => {
    const ids = range(CONCURRENCY + 2);
    const { hooks, request, archive, stopped, lists } = await setup(ids.map((id) => idle(id, { archivedAt: 1 })));

    // More throws than slots: a leaked slot per throw would stall the queue.
    hooks.throwSync = { call: "list", times: CONCURRENCY + 1 };
    await request(ids);
    await settle();
    for (const id of ids.slice(0, CONCURRENCY)) await archive(id);
    expect(lists()).toBe(CONCURRENCY + 1);
    expect(stopped()).toEqual([]);

    hooks.throwSync = { call: "stop", times: CONCURRENCY };
    for (const id of ids) await archive(id);

    // The first stops threw; every thread was still tried, and the last ones went through.
    expect(stopped()).toEqual(ids);
    expect(hooks.throwSync.times).toBe(0);
  });

  it("starts no queued work after the plugin is disposed", async () => {
    const { harness, hooks, request, emit, stopped, lists } = await setup([
      idle("thr_1", { archivedAt: 1 }),
      idle("thr_2"),
    ]);
    const held = deferred<void>();
    hooks.beforeList = () => held.promise;
    await request(["thr_1", "thr_2"]);
    await vi.waitFor(() => expect(lists()).toBe(1));

    await harness.lifecycle.dispose();
    held.resolve();
    await settle();
    await emit("thread.archived", "thr_2");
    await settle();

    expect(lists()).toBe(1);
    expect(stopped()).toEqual([]);
  });
});
