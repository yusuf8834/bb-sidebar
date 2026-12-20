import { describe, expect, it } from "vitest";
import { makeThreadResponse } from "@get-bb/plugin-sdk/testing";
import { loadPlugin } from "./test-server";

describe("parent thread RPC", () => {
  it("uses BB's thread update for assigning and removing a parent", async () => {
    const harness = await loadPlugin();
    let state = makeThreadResponse({ id: "thr_1" });
    harness.inspection.sdk.stub("threads.get", async () => state);
    harness.inspection.sdk.stub("threads.update", async ({ parentThreadId }) => {
      state = { ...state, parentThreadId: parentThreadId ?? null };
      return state;
    });
    for (const parentThreadId of ["thr_parent", null]) {
      await expect(harness.behavior.callRpc("setThreadParent", { threadId: "thr_1", parentThreadId })).resolves.toEqual(
        { ok: true },
      );
    }
    expect(harness.inspection.sdk.callsTo("threads.update")).toEqual([
      [{ threadId: "thr_1", parentThreadId: "thr_parent" }],
      [{ threadId: "thr_1", parentThreadId: null }],
    ]);
  });
  it("propagates BB's validation failures", async () => {
    const harness = await loadPlugin();
    harness.inspection.sdk.stub("threads.update", async () => {
      throw new Error("Invalid parent relationship");
    });
    await expect(
      harness.behavior.callRpc("setThreadParent", { threadId: "thr_1", parentThreadId: "thr_parent" }),
    ).rejects.toThrow("Invalid parent relationship");
  });
});

it("explains the host depth limit when the sidebar cannot see a descendant", async () => {
  const harness = await loadPlugin();
  harness.inspection.sdk.stub("threads.update", async () => {
    throw Object.assign(new Error("Parent thread is invalid"), {
      body: { error: { details: { reason: "too_deep" } } },
    });
  });
  await expect(
    harness.behavior.callRpc("setThreadParent", { threadId: "source", parentThreadId: "target" }),
  ).rejects.toThrow("four-level limit");
  expect(harness.inspection.sdk.callsTo("threads.unpin")).toHaveLength(0);
});
