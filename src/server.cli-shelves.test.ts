import { describe, expect, it } from "vitest";
import { makeQueueEntry, makeThreadResponse } from "@get-bb/plugin-sdk/testing";
import plugin from "./server";
import { createFakePluginHost, disposers, projectThread, projectsWith, type ProjectThread } from "./test-server";

const HOUR_MS = 60 * 60_000;

interface Row {
  settledAt?: number | null;
  settledOverride?: "active" | "settled" | null;
  snoozedUntil?: number | null;
  snoozedAt?: number | null;
  parkedAt?: number | null;
}

type Queue = ReturnType<typeof makeQueueEntry>[];

async function loadWith(threads: ProjectThread[], rows: Record<string, Row>, queues: Record<string, Queue> = {}) {
  const { bb, harness } = createFakePluginHost({
    pluginId: "bb-sidebar",
    sdk: {
      projects: { list: async () => projectsWith(threads) },
      threads: {
        get: async ({ threadId }) => makeThreadResponse({ id: threadId }),
        unpin: async ({ threadId }) => makeThreadResponse({ id: threadId }),
        queuedMessages: { list: async ({ threadId }) => queues[threadId] ?? [] },
        events: { list: async () => [] },
      },
    },
  });
  await plugin(bb);
  disposers.push(() => harness.lifecycle.dispose());
  const insert = bb.storage.database().prepare(
    `INSERT INTO thread_lifecycle
       (thread_id, settled_at, settled_override, parked_at, snoozed_until, snoozed_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  );
  for (const [threadId, row] of Object.entries(rows)) {
    insert.run(
      threadId,
      row.settledAt ?? null,
      row.settledOverride ?? null,
      row.parkedAt ?? null,
      row.snoozedUntil ?? null,
      row.snoozedAt ?? null,
    );
  }
  const list = async (args: string[], projectId?: string) => {
    const result = await harness.behavior.runCli(["list", ...args, "--json"], projectId ? { projectId } : {});
    return JSON.parse(result.stdout) as {
      threads: { threadId: string; shelf: string; snoozedUntil: number | null }[];
    };
  };
  const shelves = async (args: string[] = ["--all"], projectId?: string) =>
    Object.fromEntries((await list(args, projectId)).threads.map((thread) => [thread.threadId, thread.shelf]));
  const ids = async (args: string[], projectId?: string) =>
    (await list(args, projectId)).threads.map((thread) => thread.threadId).sort();
  return { harness, list, shelves, ids };
}

// A tree settled before Settle covered whole trees: only the parent's row
// says settled. One child kept an elapsed snooze, another an explicit Active.
const legacySettledTree = () => ({
  threads: [
    projectThread({ id: "parent", latestAttentionAt: 50 }),
    projectThread({ id: "woken", parentThreadId: "parent", latestAttentionAt: 30 }),
    projectThread({ id: "returned", parentThreadId: "parent", latestAttentionAt: 20 }),
    projectThread({ id: "sibling", parentThreadId: "parent", latestAttentionAt: 40 }),
    projectThread({ id: "other", latestAttentionAt: 60 }),
  ],
  rows: {
    parent: { settledAt: 100, settledOverride: "settled" },
    woken: { snoozedUntil: 60, snoozedAt: 35 },
    returned: { settledOverride: "active" },
    sibling: { settledAt: 100, settledOverride: "settled" },
  } satisfies Record<string, Row>,
});

describe("bb sidebar list places children on their parent's shelf", () => {
  it("files the children of a settled parent under Settled, like the sidebar", async () => {
    const { threads, rows } = legacySettledTree();
    const { harness, shelves, ids } = await loadWith(threads, rows);

    expect(await shelves()).toEqual({
      parent: "settled",
      woken: "settled",
      returned: "settled",
      sibling: "settled",
      other: "active",
    });
    expect(await ids(["--all", "--state", "active"])).toEqual(["other"]);
    expect(await ids(["--all", "--state", "settled"])).toEqual(["parent", "returned", "sibling", "woken"]);

    const text = await harness.behavior.runCli(["list", "--all"]);
    expect(text.stdout).toContain("woken\tsettled\tUntitled thread (child of parent)");
    expect(text.stdout).toContain("returned\tsettled\tUntitled thread (child of parent)");
    const active = await harness.behavior.runCli(["list", "--all", "--state", "active"]);
    expect(active.stdout).toBe("other\tactive\tUntitled thread\n");
  });

  it("follows the top of a nested tree and resolves it before the project filter", async () => {
    const threads = [
      projectThread({ id: "root", latestAttentionAt: 50 }),
      projectThread({ id: "middle", parentThreadId: "root", latestAttentionAt: 40 }),
      projectThread({ id: "leaf", parentThreadId: "middle", latestAttentionAt: 30, projectId: "proj_2" }),
    ];
    const { shelves } = await loadWith(threads, { root: { settledAt: 100, settledOverride: "settled" } });
    expect(await shelves()).toEqual({ root: "settled", middle: "settled", leaf: "settled" });
    // The sidebar shows every project by default, so a child in another
    // project still sits inside its parent's row.
    expect(await shelves([], "proj_2")).toEqual({ leaf: "settled" });
  });

  it("gives the children of a snoozed parent the parent's wake time", async () => {
    const wake = Date.now() + HOUR_MS;
    const threads = [
      projectThread({ id: "parent", latestAttentionAt: 50 }),
      projectThread({ id: "child", parentThreadId: "parent", latestAttentionAt: 40 }),
    ];
    const { list } = await loadWith(threads, { parent: { snoozedUntil: wake, snoozedAt: 60 } });
    expect((await list(["--all", "--state", "snoozed"])).threads).toEqual([
      expect.objectContaining({ threadId: "parent", shelf: "snoozed", snoozedUntil: wake }),
      expect.objectContaining({ threadId: "child", shelf: "snoozed", snoozedUntil: wake }),
    ]);
  });

  it("keeps a snooze that waits on the sidebar's scheduled Continue on Snoozed", async () => {
    const wake = Date.now() + HOUR_MS;
    const continueAt = (sendAt: number, originPluginId = "bb-sidebar") =>
      makeQueueEntry({ sendAt, originPluginId, content: [{ type: "text", text: "Continue", mentions: [] }] });
    const threads = ["scheduled", "other-time", "someone-else"].map((id) =>
      projectThread({ id, status: "error", queuedWork: "waiting", latestAttentionAt: 50 }),
    );
    const snoozed = { snoozedUntil: wake, snoozedAt: 60 };
    const { shelves } = await loadWith(
      threads,
      { scheduled: snoozed, "other-time": snoozed, "someone-else": snoozed },
      {
        scheduled: [continueAt(wake)],
        "other-time": [continueAt(wake + 1)],
        "someone-else": [continueAt(wake, "another-plugin")],
      },
    );
    expect(await shelves()).toEqual({ scheduled: "snoozed", "other-time": "active", "someone-else": "active" });
  });

  it("keeps a thread visible while anything else is queued with Continue", async () => {
    const wake = Date.now() + HOUR_MS;
    const scheduled = makeQueueEntry({
      id: "continue",
      sendAt: wake,
      originPluginId: "bb-sidebar",
      content: [{ type: "text", text: "Continue", mentions: [] }],
    });
    const queue = [scheduled];
    const { shelves } = await loadWith(
      [projectThread({ id: "waiting", queuedWork: "waiting", latestAttentionAt: 50 })],
      { waiting: { snoozedUntil: wake, snoozedAt: 60 } },
      { waiting: queue },
    );
    for (const sendAt of [null, wake - 1, wake + 1]) {
      queue.push(makeQueueEntry({ id: "other", sendAt }));
      expect(await shelves()).toEqual({ waiting: "active" });
      queue.pop();
      expect(await shelves()).toEqual({ waiting: "snoozed" });
    }
  });

  it("lists a snoozed thread as Active when its limit lookup fails", async () => {
    const wake = Date.now() + HOUR_MS;
    const threads = [projectThread({ id: "waiting", status: "error", queuedWork: "waiting", latestAttentionAt: 50 })];
    const { harness, shelves } = await loadWith(threads, { waiting: { snoozedUntil: wake, snoozedAt: 60 } });
    harness.inspection.sdk.stub("threads.queuedMessages.list", async () => {
      throw new Error("host unreachable");
    });
    expect(await shelves()).toEqual({ waiting: "active" });
  });

  it("keeps a child on its own shelf when its parent is not in the list", async () => {
    const threads = [projectThread({ id: "orphan", parentThreadId: "archived-parent", latestAttentionAt: 40 })];
    const { shelves } = await loadWith(threads, { orphan: { settledAt: 100, settledOverride: "settled" } });
    expect(await shelves()).toEqual({ orphan: "settled" });
  });

  it("brings a settled tree back to Active when a child asks for input", async () => {
    const threads = [
      projectThread({ id: "parent", latestAttentionAt: 50 }),
      projectThread({ id: "asking", parentThreadId: "parent", latestAttentionAt: 40, hasPendingInteraction: true }),
    ];
    const { shelves } = await loadWith(threads, {
      parent: { settledAt: 100, settledOverride: "settled" },
      asking: { settledAt: 100, settledOverride: "settled" },
    });
    expect(await shelves()).toEqual({ parent: "active", asking: "active" });
  });

  it("keeps a pinned thread Active unless the user filed it away explicitly", async () => {
    const threads = [
      projectThread({ id: "pinned", pinnedAt: 10, latestAttentionAt: 50 }),
      projectThread({ id: "pinned-settled", pinnedAt: 11, latestAttentionAt: 50 }),
    ];
    const { shelves } = await loadWith(threads, {
      pinned: { settledAt: 100 },
      "pinned-settled": { settledAt: 100, settledOverride: "settled" },
    });
    expect(await shelves()).toEqual({ pinned: "active", "pinned-settled": "settled" });
  });
});

function loadSnoozed(threads: ProjectThread[]) {
  const wake = Date.now() + HOUR_MS;
  const rows: Record<string, Row> = {};
  const queues: Record<string, Queue> = {};
  for (const { id, queuedWork } of threads) {
    rows[id] = { snoozedUntil: wake, snoozedAt: 60 };
    if (queuedWork === "waiting") {
      queues[id] = [
        makeQueueEntry({
          threadId: id,
          sendAt: wake,
          originPluginId: "bb-sidebar",
          content: [{ type: "text", text: "Continue", mentions: [] }],
        }),
      ];
    }
  }
  return loadWith(threads, rows, queues);
}

describe.each(["unsnooze", "resume"])("bb sidebar %s queue lookups", (command) => {
  it("skips all recovery reads for a manual snooze among scheduled Continues", async () => {
    const others = Array.from({ length: 20 }, (_, index) =>
      projectThread({ id: `other-${index}`, queuedWork: "waiting", latestAttentionAt: 50 }),
    );
    const threads = [projectThread({ id: "manual", latestAttentionAt: 50 }), ...others];
    const { harness } = await loadSnoozed(threads);

    expect(await harness.behavior.runCli([command, "--thread", "manual"])).toMatchObject({ exitCode: 0 });
    for (const method of ["threads.get", "threads.queuedMessages.list", "threads.events.list"] as const) {
      expect(harness.inspection.sdk.callsTo(method)).toHaveLength(0);
    }
  });

  it("checks only the owning row when a child is nested under a scheduled parent", async () => {
    const threads = [
      projectThread({ id: "parent", queuedWork: "waiting", latestAttentionAt: 50 }),
      projectThread({ id: "child", parentThreadId: "parent", queuedWork: "waiting", latestAttentionAt: 40 }),
      projectThread({ id: "other", queuedWork: "waiting", latestAttentionAt: 50 }),
    ];
    const { harness } = await loadSnoozed(threads);

    expect(await harness.behavior.runCli([command, "--thread", "child"])).toMatchObject({
      exitCode: 1,
      stderr: expect.stringContaining("parent"),
    });
    expect(harness.inspection.sdk.callsTo("threads.queuedMessages.list")).toEqual([[{ threadId: "parent" }]]);
  });
});

it("keeps a replacement snooze made while CLI unsnooze is checking the queue", async () => {
  const threadId = "waiting";
  const wake = Date.now() + HOUR_MS;
  const { harness } = await loadWith([projectThread({ id: threadId, queuedWork: "waiting", latestAttentionAt: 50 })], {
    waiting: { snoozedUntil: wake, snoozedAt: 60 },
  });
  const replacement = wake + HOUR_MS;
  harness.inspection.sdk.stub("threads.queuedMessages.list", async () => {
    await harness.behavior.callRpc("snooze", { threadId, snoozedUntil: replacement });
    return [
      makeQueueEntry({
        threadId,
        sendAt: replacement,
        originPluginId: "bb-sidebar",
        content: [{ type: "text", text: "Continue", mentions: [] }],
      }),
    ];
  });
  expect(await harness.behavior.runCli(["unsnooze", "--thread", threadId])).toMatchObject({
    exitCode: 1,
    stderr: expect.stringContaining("changed"),
  });
  expect(await harness.behavior.callRpc("listLifecycle", {})).toMatchObject({
    rows: [{ threadId, snoozedUntil: replacement }],
  });
});

describe("bb sidebar resume reads the shelf the sidebar shows", () => {
  it("leaves a thread that woke on its own alone", async () => {
    const threads = [projectThread({ id: "woke", latestAttentionAt: 50 })];
    const { harness } = await loadWith(threads, { woke: { snoozedUntil: Date.now() - HOUR_MS, snoozedAt: 60 } });
    expect(await harness.behavior.runCli(["resume", "--thread", "woke"])).toMatchObject({
      stdout: "woke is already active\n",
    });
    // The row keeps the sidebar's Woke marker until the user dismisses it.
    expect(await harness.behavior.callRpc("listLifecycle", {})).toMatchObject({ rows: [{ threadId: "woke" }] });
  });

  it("names the parent instead of calling a child in a settled tree active", async () => {
    const { threads, rows } = legacySettledTree();
    const { harness, shelves } = await loadWith(threads, rows);

    expect(await harness.behavior.runCli(["resume", "--thread", "returned"])).toMatchObject({
      exitCode: 1,
      stderr: expect.stringContaining("returned is settled with parent, the thread it is nested under"),
    });
    expect(await shelves()).toMatchObject({ parent: "settled", returned: "settled" });

    expect(await harness.behavior.runCli(["resume", "--thread", "parent"])).toMatchObject({
      exitCode: 0,
      stdout: "resumed parent\n",
    });
    expect(await shelves()).toMatchObject({ parent: "active", returned: "active", woken: "active" });
    expect(await harness.behavior.runCli(["resume", "--thread", "returned"])).toMatchObject({
      stdout: "returned is already active\n",
    });
  });
});
