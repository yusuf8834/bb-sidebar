import { describe, expect, it, vi } from "vitest";
import { makeThreadResponse } from "@get-bb/plugin-sdk/testing";
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import {
  deferred,
  loadPlugin,
  projectThread,
  projectsWith,
  settleQuietThreads,
  terminalSession,
  type ProjectThread,
} from "./test-server";

// Park and Snooze keep a native pin. Only those explicit actions may reclaim
// a pinned thread's resources; Settle and automatic passes keep protecting it.
describe("pinned threads on Parked and Snoozed", () => {
  async function host(threads: ProjectThread[]) {
    const harness = await loadPlugin({ getSettings: settleQuietThreads });
    harness.inspection.sdk.stub("projects.list", async () => projectsWith(threads));
    harness.inspection.sdk.stub("threads.list", async (args: Parameters<BbPluginApi["sdk"]["threads"]["list"]>[0]) => {
      const { offset = 0, limit = 100, threadIds } = args ?? {};
      const matching = threadIds ? threads.filter((t) => threadIds.includes(t.id)) : threads;
      return matching.slice(offset, offset + limit);
    });
    harness.inspection.sdk.stub("threads.get", async ({ threadId }) =>
      makeThreadResponse(threads.find((t) => t.id === threadId)!),
    );
    harness.inspection.sdk.stub("threads.unpin", async ({ threadId }) => {
      const thread = threads.find((t) => t.id === threadId)!;
      thread.pinnedAt = null;
      return makeThreadResponse(thread);
    });
    harness.inspection.sdk.stub("threads.stop", async () => ({ ok: true }));
    harness.inspection.sdk.stub(
      "terminals.list",
      async (args: Parameters<BbPluginApi["sdk"]["terminals"]["list"]>[0]) => {
        const scope = args?.scope;
        const threadId = scope?.kind === "thread" ? scope.threadId : null;
        return { sessions: threadId ? [{ ...terminalSession({ id: `term-${threadId}` }), threadId }] : [] };
      },
    );
    harness.inspection.sdk.stub("terminals.close", async () => ({ ok: true }));
    return harness;
  }

  const shelve = (method: "park" | "snooze", threadId: string) => ({
    threadId,
    ...(method === "snooze" ? { snoozedUntil: Date.now() + 60 * 60_000 } : {}),
  });

  it.each(["park", "snooze"] as const)("reclaims an idle pinned thread on %s and keeps its pin", async (method) => {
    const threads = [projectThread({ id: "pinned", pinnedAt: 1, pinSortKey: "A" })];
    const h = await host(threads);
    const result = (await h.behavior.callRpc(method, shelve(method, "pinned"))) as {
      reclaim: { stoppedRuntime: boolean; closedTerminals: number };
    };
    expect(h.inspection.sdk.callsTo("threads.unpin")).toEqual([]);
    expect(threads[0]!.pinnedAt).toBe(1);
    expect(h.inspection.sdk.callsTo("threads.stop")).toEqual([[{ threadId: "pinned" }]]);
    expect(h.inspection.sdk.callsTo("terminals.close")).toEqual([[{ terminalId: "term-pinned", mode: "if-clean" }]]);
    expect(result.reclaim).toMatchObject({ stoppedRuntime: true, closedTerminals: 1 });
  });

  it.each(["park", "snooze"] as const)(
    "keeps the session and terminals of a thread pinned in the same millisecond as %s",
    async (method) => {
      // Same-millisecond order is unknown, so the pin may be the newer choice.
      const at = Date.UTC(2026, 0, 1);
      const clock = vi.spyOn(Date, "now").mockReturnValue(at);
      try {
        const threads = [projectThread({ id: "tie", pinnedAt: at, pinSortKey: "A" })];
        const h = await host(threads);
        const result = (await h.behavior.callRpc(method, shelve(method, "tie"))) as {
          reclaim: { stoppedRuntime: boolean; closedTerminals: number };
        };
        await expect(h.behavior.callRpc("listLifecycle", {})).resolves.toMatchObject({
          rows: [{ threadId: "tie", ...(method === "park" ? { parkedAt: at } : { snoozedAt: at }) }],
        });
        expect(h.inspection.sdk.callsTo("threads.stop")).toEqual([]);
        expect(h.inspection.sdk.callsTo("terminals.close")).toEqual([]);
        expect(result.reclaim).toMatchObject({ stoppedRuntime: false, closedTerminals: 0 });
        expect(threads[0]!.pinnedAt).toBe(at);
      } finally {
        clock.mockRestore();
      }
    },
  );

  it.each(["park", "snooze"] as const)("skips reclaim for a busy pinned thread on %s", async (method) => {
    const threads = [projectThread({ id: "pinned", pinnedAt: 1, status: "active" })];
    const h = await host(threads);
    await h.behavior.callRpc(method, shelve(method, "pinned"));
    expect(h.inspection.sdk.callsTo("threads.stop")).toEqual([]);
    expect(h.inspection.sdk.callsTo("terminals.close")).toEqual([]);
    expect(threads[0]!.pinnedAt).toBe(1);
  });

  it.each(["park", "snooze"] as const)("stops reclaiming a pinned thread after a newer %s return", async (method) => {
    const threads = [projectThread({ id: "pinned", pinnedAt: 1 })];
    const h = await host(threads);
    const gate = deferred<void>();
    const entered = deferred<void>();
    h.inspection.sdk.stub("threads.stop", async () => {
      entered.resolve();
      await gate.promise;
      return { ok: true };
    });
    const shelving = h.behavior.callRpc(method, shelve(method, "pinned"));
    await entered.promise;
    await h.behavior.callRpc(method === "park" ? "resume" : "unsnooze", { threadId: "pinned" });
    gate.resolve();
    await shelving;
    expect(h.inspection.sdk.callsTo("terminals.close")).toEqual([]);
  });

  it.each(["park", "snooze"] as const)("treats a pin made after %s as a newer choice", async (method) => {
    const threads = [projectThread({ id: "late" })];
    const h = await host(threads);
    const gate = deferred<void>();
    const entered = deferred<void>();
    h.inspection.sdk.stub("threads.stop", async () => {
      entered.resolve();
      await gate.promise;
      return { ok: true };
    });
    const shelving = h.behavior.callRpc(method, shelve(method, "late"));
    await entered.promise;
    threads[0]!.pinnedAt = Date.now() + 1;
    gate.resolve();
    await shelving;
    expect(h.inspection.sdk.callsTo("terminals.close")).toEqual([]);
  });

  it("still unpins before Settle, and automatic settle leaves pinned parked threads alone", async () => {
    const old = Date.now() - 30 * 86_400_000;
    const quiet = { createdAt: old, latestAttentionAt: old, updatedAt: old };
    const threads = [
      projectThread({ id: "parked", pinnedAt: 1, ...quiet }),
      projectThread({ id: "settling", pinnedAt: 2, ...quiet }),
    ];
    const h = await host(threads);
    await h.behavior.callRpc("park", { threadId: "parked" });
    const stopsAfterPark = h.inspection.sdk.callsTo("threads.stop").length;
    await h.behavior.callRpc("evaluateAutoSettle", {});
    expect(threads[0]!.pinnedAt).toBe(1);
    expect(h.inspection.sdk.callsTo("threads.stop")).toHaveLength(stopsAfterPark);
    await expect(h.behavior.callRpc("listLifecycle", {})).resolves.toMatchObject({
      rows: [{ threadId: "parked", parkedAt: expect.any(Number), settledAt: null }],
    });

    await h.behavior.callRpc("settle", { threadId: "settling" });
    expect(h.inspection.sdk.callsTo("threads.unpin")).toEqual([[{ threadId: "settling" }]]);
    expect(threads[1]!.pinnedAt).toBeNull();
  });
});
