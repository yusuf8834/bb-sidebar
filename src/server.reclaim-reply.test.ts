import { describe, expect, it } from "vitest";
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { createReclaimResults } from "./server-reclaim-results";
import { EMPTY_RECLAIM, type ReclaimSummary } from "./reclaim";
import {
  deferred,
  loadPlugin,
  projectThread,
  projectsWith,
  terminalSession,
  type LifecycleListResult,
} from "./test-server";

interface Reply {
  ok: boolean;
  undoToken?: string;
  reclaim?: ReclaimSummary;
  reclaimToken?: string;
}

const moves = [
  ["settle", {}],
  ["park", {}],
  ["snooze", { snoozedUntil: Date.now() + 86_400_000 }],
] as const;

/** A thread whose machine takes until `machine` resolves to stop its agent. */
async function slowHost() {
  const machine = deferred<void>();
  const stopping = deferred<void>();
  const thread = projectThread({ id: "thr_1" });
  const harness = await loadPlugin();
  const { sdk } = harness.inspection;
  sdk.stub("projects.list", async () => projectsWith([thread]));
  sdk.stub("threads.list", async (args: Parameters<BbPluginApi["sdk"]["threads"]["list"]>[0]) =>
    args?.offset ? [] : [thread],
  );
  sdk.stub("threads.stop", async () => {
    stopping.resolve();
    await machine.promise;
    return { ok: true };
  });
  // In use, so filing the thread away leaves it running and says so.
  sdk.stub("terminals.list", async () => ({
    sessions: [{ ...terminalSession({ id: "terminal", lastUserInputAt: Date.now() }), threadId: "thr_1" }],
  }));
  const call = (method: string, input: object) => harness.behavior.callRpc(method, input) as Promise<Reply>;
  const rows = async () => ((await harness.behavior.callRpc("listLifecycle", {})) as LifecycleListResult).rows;
  return { harness, machine, stopping, call, rows };
}

describe("replying to a shelf move", () => {
  it.each(moves)("%s answers once it is saved and reports the clean-up later", async (method, input) => {
    const { machine, stopping, call, rows } = await slowHost();
    const reply = await call(method, { threadId: "thr_1", ...input, replyWhenSaved: true });
    expect(reply).toMatchObject({ ok: true, reclaimToken: expect.any(String) });
    expect(reply).not.toHaveProperty("reclaim");
    expect(await rows()).toMatchObject([{ threadId: "thr_1" }]);

    await stopping.promise;
    let collected = false;
    const result = call("getReclaimResult", { reclaimToken: reply.reclaimToken }).then((answer) => {
      collected = true;
      return answer;
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(collected).toBe(false);
    machine.resolve();
    expect(await result).toEqual({ reclaim: { closedTerminals: 0, keptTerminals: 1, stoppedRuntime: true } });
  });

  it.each(moves)("%s still waits for callers that did not ask for an early answer", async (method, input) => {
    const { machine, stopping, call } = await slowHost();
    let answered = false;
    const reply = call(method, { threadId: "thr_1", ...input }).then((answer) => {
      answered = true;
      return answer;
    });
    await stopping.promise;
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(answered).toBe(false);
    machine.resolve();
    expect(await reply).toMatchObject({ reclaim: { keptTerminals: 1, stoppedRuntime: true } });
    expect(await reply).not.toHaveProperty("reclaimToken");
  });

  it("lets Undo answer while the clean-up is still running", async () => {
    const { machine, stopping, call, rows } = await slowHost();
    const { undoToken, reclaimToken } = await call("settle", { threadId: "thr_1", replyWhenSaved: true });
    await stopping.promise;
    await expect(call("unsettle", { threadId: "thr_1", undoToken })).resolves.toMatchObject({ ok: true });
    expect((await rows()).every((row) => row.settledAt === null)).toBe(true);
    machine.resolve();
    // The thread is back, so nothing more of it is looked at or released.
    expect(await call("getReclaimResult", { reclaimToken })).toMatchObject({ reclaim: { closedTerminals: 0 } });
  });

  it("has nothing to report for a token from before a reload", async () => {
    const { call } = await slowHost();
    expect(await call("getReclaimResult", { reclaimToken: "98bb67b5-b58b-4fc4-9a55-34e557dc8f55" })).toEqual({
      reclaim: EMPTY_RECLAIM,
    });
  });
});

describe("clean-up results", () => {
  const done = { closedTerminals: 1, keptTerminals: 0, stoppedRuntime: true };

  it("hands a result out once and treats a failed clean-up as nothing released", async () => {
    const results = createReclaimResults();
    const ok = (await results.reply(Promise.resolve(done), true)) as { reclaimToken: string };
    const failed = (await results.reply(Promise.reject(new Error("host gone")), true)) as { reclaimToken: string };
    expect(await results.take(ok.reclaimToken)).toEqual(done);
    expect(await results.take(ok.reclaimToken)).toEqual(EMPTY_RECLAIM);
    expect(await results.take(failed.reclaimToken)).toEqual(EMPTY_RECLAIM);
  });

  it("drops the oldest results nobody collected", async () => {
    const results = createReclaimResults();
    const tokens: string[] = [];
    for (let i = 0; i < 101; i++) {
      tokens.push(((await results.reply(Promise.resolve(done), true)) as { reclaimToken: string }).reclaimToken);
    }
    expect(await results.take(tokens[0]!)).toEqual(EMPTY_RECLAIM);
    expect(await results.take(tokens[1]!)).toEqual(done);
    expect(await results.take(tokens[100]!)).toEqual(done);
  });
});
