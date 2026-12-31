import { describe, expect, it, vi } from "vitest";
import { makeThreadResponse } from "@get-bb/plugin-sdk/testing";
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import plugin from "./server";
import {
  availablePullRequest,
  createFakePluginHost,
  deferred,
  disposers,
  legacySettings,
  projectThread,
  projectsWith,
  pullRequestStatus,
  settleQuietThreads,
  type LifecycleListResult,
  type ProjectThread,
} from "./test-server";

function createReadHost(
  threads: ProjectThread[],
  options: {
    getSettings?: BbPluginApi["sdk"]["plugins"]["getSettings"];
    pullRequests?: (
      environmentId: string,
    ) => ReturnType<typeof availablePullRequest> | { outcome: "absent" } | { outcome: "unavailable"; message: string };
    failMarkReadFor?: ReadonlySet<string>;
  } = {},
) {
  const markedRead: string[] = [];
  const markedUnread: string[] = [];
  const byId = (threadId: string) => threads.find((thread) => thread.id === threadId)!;
  const { bb, harness } = createFakePluginHost({
    pluginId: "bb-sidebar",
    sdk: {
      plugins: {
        ...(options.getSettings ? { getSettings: options.getSettings } : {}),
        callRpc: pullRequestStatus(options.pullRequests ?? (() => ({ outcome: "absent" }))),
      },
      projects: { list: async () => projectsWith(threads) },
      threads: {
        list: async (args: Parameters<BbPluginApi["sdk"]["threads"]["list"]>[0]) => {
          const matching = args?.threadIds ? threads.filter((thread) => args.threadIds!.includes(thread.id)) : threads;
          const offset = args?.offset ?? 0;
          return matching.slice(offset, offset + (args?.limit ?? 100));
        },
        get: async ({ threadId }) => makeThreadResponse(byId(threadId)),
        unpin: async ({ threadId }) => makeThreadResponse(byId(threadId)),
        markRead: async ({ threadId }) => {
          if (options.failMarkReadFor?.has(threadId)) throw new Error("markRead failed");
          markedRead.push(threadId);
          const now = Date.now();
          const thread = byId(threadId);
          // Match bb's updateThread: marking read sets both lastReadAt and updatedAt.
          thread.lastReadAt = now;
          thread.updatedAt = now;
          return makeThreadResponse(thread);
        },
        markUnread: async ({ threadId }) => {
          markedUnread.push(threadId);
          const now = Date.now();
          const thread = byId(threadId);
          thread.lastReadAt = null;
          thread.updatedAt = now;
          return makeThreadResponse(thread);
        },
        stop: async () => ({ ok: true }),
      },
      terminals: { list: async () => ({ sessions: [] }) },
    },
  });
  return { bb, harness, markedRead, markedUnread };
}

async function loadReadHost(threads: ProjectThread[], options?: Parameters<typeof createReadHost>[1]) {
  const host = createReadHost(threads, options);
  await plugin(host.bb);
  disposers.push(() => host.harness.lifecycle.dispose());
  return host;
}

const insertSettled = (
  bb: ReturnType<typeof createFakePluginHost>["bb"],
  threadId: string,
  settledAt = 100,
  override: "settled" | null = "settled",
) =>
  bb.storage
    .database()
    .prepare(
      `INSERT INTO thread_lifecycle
       (thread_id, settled_at, settled_override, parked_at, snoozed_until, snoozed_at)
       VALUES (?, ?, ?, NULL, NULL, NULL)`,
    )
    .run(threadId, settledAt, override);

describe("marking settled threads read", () => {
  it("marks unread parent and subthreads read on manual settle, skips read and unrelated threads", async () => {
    const threads = [
      projectThread({ id: "parent", lastReadAt: 50, latestAttentionAt: 100 }),
      projectThread({ id: "read-child", parentThreadId: "parent", lastReadAt: 100, latestAttentionAt: 100 }),
      projectThread({ id: "unread-child", parentThreadId: "parent", lastReadAt: null, latestAttentionAt: 90 }),
      projectThread({ id: "grandchild", parentThreadId: "read-child", lastReadAt: 20, latestAttentionAt: 80 }),
      projectThread({
        id: "hidden-child",
        parentThreadId: "parent",
        visibility: "hidden",
        lastReadAt: null,
        latestAttentionAt: 70,
      }),
      projectThread({
        id: "archived-child",
        parentThreadId: "parent",
        archivedAt: 1,
        lastReadAt: null,
        latestAttentionAt: 70,
      }),
      projectThread({ id: "unrelated", lastReadAt: null, latestAttentionAt: 100 }),
    ];
    const { harness, markedRead } = await loadReadHost(threads);

    await harness.behavior.callRpc("settle", { threadId: "parent" });
    expect(markedRead.sort()).toEqual(["grandchild", "hidden-child", "parent", "unread-child"]);
  });

  it("keeps settling and marks remaining threads read when markRead fails for one thread", async () => {
    const threads = [
      projectThread({ id: "parent", lastReadAt: null, latestAttentionAt: 100 }),
      projectThread({ id: "child", parentThreadId: "parent", lastReadAt: null, latestAttentionAt: 90 }),
    ];
    const { harness, markedRead, markedUnread } = await loadReadHost(threads, {
      failMarkReadFor: new Set(["parent"]),
    });

    const { undoToken } = (await harness.behavior.callRpc("settle", { threadId: "parent" })) as { undoToken: string };
    expect(markedRead).toEqual(["child"]);
    const { rows } = (await harness.behavior.callRpc("listLifecycle", {})) as LifecycleListResult;
    expect(rows.map((row) => row.threadId).sort()).toEqual(["child", "parent"]);

    // Undo only marks threads unread that this settle actually marked read.
    await harness.behavior.callRpc("unsettle", { threadId: "parent", undoToken });
    expect(markedUnread).toEqual(["child"]);
  });

  it("Undo restores unread only for threads marked read by the settle; Return to Active does not", async () => {
    const threads = [
      projectThread({ id: "parent", lastReadAt: 100, latestAttentionAt: 100 }),
      projectThread({ id: "unread-child", parentThreadId: "parent", lastReadAt: 10, latestAttentionAt: 80 }),
      projectThread({ id: "read-child", parentThreadId: "parent", lastReadAt: 80, latestAttentionAt: 80 }),
    ];
    const { harness, markedRead, markedUnread } = await loadReadHost(threads);

    const { undoToken } = (await harness.behavior.callRpc("settle", { threadId: "parent" })) as { undoToken: string };
    expect(markedRead).toEqual(["unread-child"]);

    await harness.behavior.callRpc("unsettle", { threadId: "parent", undoToken });
    expect(markedUnread).toEqual(["unread-child"]);

    // Settling again and using Return to Active (no undoToken) keeps the thread read.
    markedRead.length = 0;
    markedUnread.length = 0;
    await harness.behavior.callRpc("settle", { threadId: "parent" });
    expect(markedRead).toEqual(["unread-child"]);
    await harness.behavior.callRpc("unsettle", { threadId: "parent" });
    expect(markedUnread).toEqual([]);
  });

  it.each(["on its way", "done while Undo looks the threads up"])(
    "Undo restores unread when marking the thread read is still %s",
    async (moment) => {
      const threads = [projectThread({ id: "parent", lastReadAt: null, latestAttentionAt: 100 })];
      const { harness, markedRead, markedUnread } = await loadReadHost(threads);
      const { sdk } = harness.inspection;
      const reading = deferred<void>();
      const read = deferred<void>();
      sdk.stub("threads.markRead", async ({ threadId }) => {
        reading.resolve();
        await read.promise;
        markedRead.push(threadId);
        threads[0]!.lastReadAt = Date.now();
        return makeThreadResponse(threads[0]!);
      });
      const { undoToken, reclaimToken } = (await harness.behavior.callRpc("settle", {
        threadId: "parent",
        replyWhenSaved: true,
      })) as { undoToken: string; reclaimToken: string };
      const cleaned = harness.behavior.callRpc("getReclaimResult", { reclaimToken });
      await reading.promise;
      if (moment === "on its way") {
        await harness.behavior.callRpc("unsettle", { threadId: "parent", undoToken });
        expect(markedUnread).toEqual([]);
        read.resolve();
        await cleaned;
      } else {
        // Undo gets the list from before the thread was marked read.
        const before = [{ ...threads[0]! }];
        const loading = deferred<void>();
        const loaded = deferred<void>();
        const stale = async () => {
          loading.resolve();
          await loaded.promise;
          return before;
        };
        sdk.stub("threads.list", stale);
        sdk.stub("projects.list", async () => projectsWith(await stale()));
        const undoing = harness.behavior.callRpc("unsettle", { threadId: "parent", undoToken });
        await loading.promise;
        read.resolve();
        await cleaned;
        loaded.resolve();
        await undoing;
      }
      expect(markedRead).toEqual(["parent"]);
      await vi.waitFor(() => expect(markedUnread).toEqual(["parent"]));
    },
  );

  it("does not mark threads read on Park or Snooze", async () => {
    const threads = [
      projectThread({ id: "parked", lastReadAt: null, latestAttentionAt: 100 }),
      projectThread({ id: "snoozed", lastReadAt: null, latestAttentionAt: 100 }),
    ];
    const { harness, markedRead } = await loadReadHost(threads);

    await harness.behavior.callRpc("park", { threadId: "parked" });
    await harness.behavior.callRpc("snooze", { threadId: "snoozed", snoozedUntil: Date.now() + 86_400_000 });
    expect(markedRead).toEqual([]);
  });

  it("skips markRead when a settled thread wakes up before reclaim completes", async () => {
    const threads = [
      projectThread({ id: "parent", lastReadAt: null, latestAttentionAt: 100 }),
      projectThread({ id: "child", parentThreadId: "parent", lastReadAt: null, latestAttentionAt: 90 }),
    ];
    const { harness, markedRead } = await loadReadHost(threads);
    const entered = deferred<void>();
    const gate = deferred<void>();
    harness.inspection.sdk.stub("threads.stop", async ({ threadId }) => {
      if (threadId === "child") {
        entered.resolve();
        await gate.promise;
      }
      return { ok: true };
    });

    const settling = harness.behavior.callRpc("settle", { threadId: "parent" });
    await entered.promise;
    threads[1]!.status = "active";
    await harness.behavior.emitThreadEvent("thread.active", { thread: makeThreadResponse(threads[1]!) });
    gate.resolve();
    await settling;

    expect(markedRead).toEqual(["parent"]);
  });

  it("marks auto-settled unread threads read and keeps them settled on a later full re-check", async () => {
    const old = Date.now() - 5 * 86_400_000;
    const quiet = { createdAt: old, updatedAt: old, latestAttentionAt: old };
    const threads = [
      projectThread({ id: "parent", ...quiet, lastReadAt: old }),
      projectThread({ id: "child", parentThreadId: "parent", ...quiet, lastReadAt: old - 1_000 }),
    ];
    const { harness, markedRead } = await loadReadHost(threads, { getSettings: settleQuietThreads });

    await expect(harness.behavior.callRpc("evaluateAutoSettle", {})).resolves.toEqual({
      changedThreadIds: ["parent", "child"],
    });
    expect(markedRead).toEqual(["child"]);
    // Simulate a server reload / full re-check even though markRead bumped updatedAt to now.
    const settings = (await harness.behavior.callRpc("getSidebarSettings", {})) as Record<string, unknown>;
    await harness.behavior.callRpc("updateSidebarSettings", { ...settings, autoSettleAfterDays: 3 });
    await expect(harness.behavior.callRpc("evaluateAutoSettle", {})).resolves.toEqual({ changedThreadIds: [] });
    const { rows } = (await harness.behavior.callRpc("listLifecycle", {})) as LifecycleListResult;
    expect(rows.map((row) => row.threadId).sort()).toEqual(["child", "parent"]);
  });

  it("does not mark a queued auto-settled thread read when rules turn off mid-reclaim", async () => {
    const old = Date.now() - 8 * 86_400_000;
    const threads = Array.from({ length: 6 }, (_, i) =>
      projectThread({ id: `root${i}`, createdAt: old, updatedAt: old, latestAttentionAt: old, lastReadAt: null }),
    );
    const { harness, markedRead } = await loadReadHost(threads, { getSettings: settleQuietThreads });
    const entered = deferred<void>();
    const gate = deferred<void>();
    let started = 0;
    harness.inspection.sdk.stub("threads.stop", async () => {
      started += 1;
      if (started === 4) entered.resolve();
      await gate.promise;
      return { ok: true };
    });

    const settling = harness.behavior.callRpc("evaluateAutoSettle", {});
    await entered.promise;
    await harness.behavior.callRpc("updateSidebarSettings", { autoSettleInactive: false, autoSettleOnMerge: false });
    gate.resolve();
    await settling;

    expect(markedRead).not.toContain("root5");
    await vi.waitFor(async () => expect(await harness.behavior.callRpc("listLifecycle", {})).toEqual({ rows: [] }));
  });

  it("marks unread threads read when unarchived inside an already-settled tree", async () => {
    let archived = true;
    const active = [
      projectThread({ id: "parent", lastReadAt: 50, latestAttentionAt: 50 }),
      projectThread({ id: "other", lastReadAt: 50, latestAttentionAt: 50 }),
    ];
    const returning = [
      projectThread({ id: "child", parentThreadId: "parent", lastReadAt: null, latestAttentionAt: 40 }),
      projectThread({ id: "grandchild", parentThreadId: "child", lastReadAt: 40, latestAttentionAt: 40 }),
      projectThread({ id: "other-child", parentThreadId: "other", lastReadAt: null, latestAttentionAt: 40 }),
    ];
    const visible = () => (archived ? active : [...active, ...returning]);
    const markedRead: string[] = [];
    const { bb, harness } = createFakePluginHost({
      pluginId: "bb-sidebar",
      sdk: {
        plugins: { getSettings: legacySettings({ autoSettleInactive: false, autoSettleOnMerge: false }) },
        projects: { list: async () => projectsWith(visible()) },
        threads: {
          list: async (args: Parameters<BbPluginApi["sdk"]["threads"]["list"]>[0]) => {
            const list = visible();
            const matching = args?.threadIds ? list.filter((t) => args.threadIds!.includes(t.id)) : list;
            return matching.slice(args?.offset ?? 0, (args?.offset ?? 0) + (args?.limit ?? 100));
          },
          markRead: async ({ threadId }) => {
            markedRead.push(threadId);
            const thread = visible().find((t) => t.id === threadId)!;
            thread.lastReadAt = Date.now();
            return makeThreadResponse(thread);
          },
        },
      },
    });
    await plugin(bb);
    disposers.push(() => harness.lifecycle.dispose());
    insertSettled(bb, "parent", 100);
    archived = false;

    await harness.behavior.emitThreadEvent("thread.unarchived", {
      thread: makeThreadResponse({ id: "child", parentThreadId: "parent" }),
    });
    await harness.behavior.emitThreadEvent("thread.unarchived", {
      thread: makeThreadResponse({ id: "other-child", parentThreadId: "other" }),
    });
    expect(markedRead).toEqual(["child"]);
  });

  it("backfills already-settled unread threads once even with both auto-settle rules off", async () => {
    const now = Date.now();
    const threads = [
      projectThread({ id: "settled-parent", lastReadAt: 50, latestAttentionAt: 50 }),
      projectThread({ id: "settled-child", parentThreadId: "settled-parent", lastReadAt: null, latestAttentionAt: 40 }),
      projectThread({ id: "settled-unread", lastReadAt: 10, latestAttentionAt: 50 }),
      projectThread({ id: "active-unread", createdAt: now, updatedAt: now, lastReadAt: null, latestAttentionAt: now }),
    ];
    const { bb, harness, markedRead } = await loadReadHost(threads, {
      getSettings: legacySettings({ autoSettleInactive: false, autoSettleOnMerge: false }),
    });
    insertSettled(bb, "settled-parent", 100);
    insertSettled(bb, "settled-unread", 100);

    await harness.behavior.callRpc("evaluateAutoSettle", {});
    expect(markedRead.sort()).toEqual(["settled-child", "settled-unread"]);

    // Once recorded, the one-time backfill does not run again even if a thread is later marked unread.
    threads[2]!.lastReadAt = null;
    markedRead.length = 0;
    const settings = (await harness.behavior.callRpc("getSidebarSettings", {})) as Record<string, unknown>;
    await harness.behavior.callRpc("updateSidebarSettings", { ...settings, autoSettleInactive: true });
    await harness.behavior.callRpc("evaluateAutoSettle", {});
    expect(markedRead).toEqual([]);
  });

  it("does not mark a policy-settled thread read during startup backfill when re-check unsettles or cannot decide it", async () => {
    const old = Date.now() - 5 * 86_400_000;
    const quiet = { createdAt: old, updatedAt: old, latestAttentionAt: old, lastReadAt: null };
    const threads = [
      projectThread({ id: "reopened", environmentId: "env_open", ...quiet }),
      projectThread({ id: "unknown", environmentId: "env_unknown", ...quiet }),
      projectThread({ id: "still-settled", environmentId: "env_done", ...quiet }),
    ];
    const { bb, harness, markedRead } = await loadReadHost(threads, {
      getSettings: settleQuietThreads,
      pullRequests: (env) => {
        if (env === "env_open") return availablePullRequest("open");
        if (env === "env_unknown") return { outcome: "unavailable", message: "host offline" };
        return { outcome: "absent" };
      },
    });
    insertSettled(bb, "reopened", old + 1_000, null);
    insertSettled(bb, "unknown", old + 1_000, null);
    insertSettled(bb, "still-settled", old + 1_000, null);

    await harness.behavior.callRpc("evaluateAutoSettle", {});
    expect(markedRead).toEqual(["still-settled"]);
  });

  it("retries the backfill when a markRead call fails, without repeating already-read threads", async () => {
    const threads = [
      projectThread({ id: "first", lastReadAt: null, latestAttentionAt: 50 }),
      projectThread({ id: "second", lastReadAt: null, latestAttentionAt: 50 }),
    ];
    const failing = new Set(["second"]);
    const { bb, harness, markedRead } = await loadReadHost(threads, {
      getSettings: settleQuietThreads,
      failMarkReadFor: failing,
    });
    insertSettled(bb, "first", 100);
    insertSettled(bb, "second", 100);

    await harness.behavior.callRpc("evaluateAutoSettle", {});
    expect(markedRead).toEqual(["first"]);

    failing.clear();
    markedRead.length = 0;
    await harness.behavior.callRpc("evaluateAutoSettle", {});
    expect(markedRead).toEqual(["second"]);

    // Now completed and recorded.
    threads[1]!.lastReadAt = null;
    markedRead.length = 0;
    await harness.behavior.callRpc("evaluateAutoSettle", {});
    expect(markedRead).toEqual([]);
  });
});
