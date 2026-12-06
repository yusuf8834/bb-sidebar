import { describe, expect, it } from "vitest";
import { makeThreadResponse } from "@get-bb/plugin-sdk/testing";
import { loadPlugin } from "./test-server";

const sections = [
  { id: "sec_a", name: "Billing", createdAt: 1, updatedAt: 1 },
  { id: "sec_b", name: "Search", createdAt: 2, updatedAt: 2 },
];

async function topicHarness() {
  const harness = await loadPlugin();
  const threads = new Map(
    [
      makeThreadResponse({ id: "thr_root" }),
      makeThreadResponse({ id: "thr_child", parentThreadId: "thr_root" }),
      makeThreadResponse({
        id: "thr_side",
        originKind: "fork",
        originPluginId: "side-chat",
        sourceThreadId: "thr_child",
      }),
      makeThreadResponse({ id: "thr_old", archivedAt: 5 }),
      makeThreadResponse({ id: "thr_orphan", parentThreadId: "thr_old" }),
    ].map((thread) => [thread.id, thread]),
  );
  harness.inspection.sdk.stub("threads.get", async ({ threadId }) => {
    const thread = threads.get(threadId);
    if (!thread) throw new Error(`No thread ${threadId}`);
    return thread;
  });
  harness.inspection.sdk.stub("threads.update", async ({ threadId }) => threads.get(threadId)!);
  harness.inspection.sdk.stub("threadSections.list", async () => sections);
  harness.inspection.sdk.stub("threadSections.create", async ({ name }) => ({
    id: "sec_new",
    name,
    createdAt: 3,
    updatedAt: 3,
  }));
  return harness;
}

describe("thread topic RPC", () => {
  it("sets the root's section when a side chat or child is given", async () => {
    const harness = await topicHarness();
    await expect(
      harness.behavior.callRpc("setThreadTopic", { threadId: "thr_side", topic: { sectionId: "sec_b" } }),
    ).resolves.toEqual({ rootThreadId: "thr_root", topic: { id: "sec_b", name: "Search" }, created: false });
    expect(harness.inspection.sdk.callsTo("threads.update")).toEqual([[{ threadId: "thr_root", sectionId: "sec_b" }]]);
  });
  it("stops below an archived parent", async () => {
    const harness = await topicHarness();
    await harness.behavior.callRpc("setThreadTopic", { threadId: "thr_orphan", topic: null });
    expect(harness.inspection.sdk.callsTo("threads.update")).toEqual([[{ threadId: "thr_orphan", sectionId: null }]]);
  });
  it("reuses a section by name and creates a missing one", async () => {
    const harness = await topicHarness();
    await expect(
      harness.behavior.callRpc("setThreadTopic", { threadId: "thr_root", topic: { name: " billing " } }),
    ).resolves.toMatchObject({ topic: { id: "sec_a" }, created: false });
    await expect(
      harness.behavior.callRpc("setThreadTopic", { threadId: "thr_root", topic: { name: "Infra" } }),
    ).resolves.toMatchObject({ topic: { id: "sec_new", name: "Infra" }, created: true });
    expect(harness.inspection.sdk.callsTo("threadSections.create")).toEqual([[{ name: "Infra" }]]);
  });
  it("rejects an unknown section id", async () => {
    const harness = await topicHarness();
    await expect(
      harness.behavior.callRpc("setThreadTopic", { threadId: "thr_root", topic: { sectionId: "sec_gone" } }),
    ).rejects.toThrow("No topic with id sec_gone");
  });
});

describe("bb sidebar topic", () => {
  it("sets, clears and lists topics", async () => {
    const harness = await topicHarness();
    expect(await harness.behavior.runCli(["topic", "Search"], { threadId: "thr_child" })).toMatchObject({
      exitCode: 0,
      stdout: `put thr_child's root thr_root under topic "Search"\n`,
    });
    expect(await harness.behavior.runCli(["topic", "--clear", "--thread", "thr_root"])).toMatchObject({
      stdout: "cleared the topic of thr_root\n",
    });
    expect(await harness.behavior.runCli(["topic", "--list"])).toMatchObject({ stdout: "Billing\nSearch\n" });
  });
  it("refuses a name together with --clear", async () => {
    const harness = await topicHarness();
    expect(await harness.behavior.runCli(["topic", "Search", "--clear"], { threadId: "thr_root" })).toMatchObject({
      exitCode: 1,
      stderr: expect.stringContaining("--clear"),
    });
    expect(harness.inspection.sdk.callsTo("threads.update")).toEqual([]);
  });
});
