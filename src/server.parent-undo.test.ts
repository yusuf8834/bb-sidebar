import { describe, expect, it } from "vitest";
import { makeThreadResponse } from "@get-bb/plugin-sdk/testing";
import { loadPlugin, projectThread, type ProjectThread } from "./test-server";

async function setup(
  threads: ProjectThread[] = [projectThread({ id: "a" }), projectThread({ id: "b" }), projectThread({ id: "c" })],
) {
  const h = await loadPlugin();
  const get = (id: string) => threads.find((t) => t.id === id)!;
  const sdk = h.inspection.sdk;
  sdk.stub("threads.list", async () => threads);
  sdk.stub("threads.get", async ({ threadId }) => makeThreadResponse(get(threadId)));
  sdk.stub("threads.update", async ({ threadId, parentThreadId }) => {
    const thread = get(threadId);
    thread.parentThreadId = parentThreadId ?? null;
    return makeThreadResponse(thread);
  });
  for (const method of ["threads.pin", "threads.unpin"] as const) {
    sdk.stub(method, async ({ threadId }) => {
      const thread = get(threadId);
      thread.pinnedAt = method === "threads.pin" ? Date.now() : null;
      return makeThreadResponse(thread);
    });
  }
  const rpc = h.behavior.callRpc.bind(h.behavior);
  const move = async (parentThreadId: string | null, inboxThreadIds?: string[]) => {
    const { undoRevision } = (await rpc("setThreadParent", {
      threadId: "a",
      expectedParentId: get("a").parentThreadId,
      parentThreadId,
      inboxThreadIds,
    })) as { undoRevision: string };
    expect(undoRevision).toBeTruthy();
    return () => rpc("undoThreadMove", { threadId: "a", revision: undoRevision });
  };
  return { get, rpc, move, sdk, threads };
}

describe("Undo a thread drag", () => {
  it.each(["park", "snooze", "settle"])("restores the original %s after waking ancestors", async (method) => {
    const { move, rpc, get } = await setup();
    get("b").parentThreadId = "c";
    await rpc(method, { threadId: "c", ...(method === "snooze" ? { snoozedUntil: Date.now() + 60000 } : {}) });
    if (method !== "settle") await rpc("park", { threadId: "b" });
    const rows = async () =>
      ((await rpc("listLifecycle", {})) as { rows: { threadId: string; revision?: string }[] }).rows
        .map(({ revision, ...row }) => row)
        .sort((a, b) => a.threadId.localeCompare(b.threadId));
    const before = await rows();
    expect(before).toHaveLength(2);
    const undo = await move("b");
    expect(await rows()).toEqual([]);
    await undo();
    expect(get("a").parentThreadId).toBeNull();
    expect(await rows()).toEqual(before);
  });
  it.each(["park", "snooze"])("keeps a %s row and puts the pin between the original neighbors", async (method) => {
    const { move, rpc, get, sdk } = await setup(
      ["b", "a", "c"].map((id, i) => projectThread({ id, pinnedAt: 1, pinSortKey: String(i) })),
    );
    await rpc(method, { threadId: "a", ...(method === "snooze" ? { snoozedUntil: Date.now() + 60000 } : {}) });
    const before = await rpc("listLifecycle", {});
    const undo = await move("b");
    expect(get("a").pinnedAt).toBeNull();
    await undo();
    expect(get("a").pinnedAt).not.toBeNull();
    expect(await rpc("listLifecycle", {})).toEqual(before);
    expect(sdk.callsTo("threads.reorderPinned")).toEqual([
      [{ threadId: "a", previousThreadId: "b", nextThreadId: "c" }],
    ]);
  });
  it("reports a partial Undo if bb rejects the pin without losing the parent's shelf", async () => {
    const { move, get, rpc, sdk } = await setup();
    get("a").pinnedAt = 1;
    await rpc("park", { threadId: "b" });
    const before = await rpc("listLifecycle", {});
    const undo = await move("b");
    sdk.stub("threads.pin", async () => {
      throw new Error("Pin failed");
    });
    await expect(undo()).rejects.toThrow(/Parent restored.*pin position/);
    expect(get("a").parentThreadId).toBeNull();
    expect(await rpc("listLifecycle", {})).toEqual(before);
  });
  it("rejects a superseded, replayed or externally stale Undo", async () => {
    const { move, get } = await setup();
    const first = await move("b");
    const second = await move("c");
    await expect(first()).rejects.toThrow(/changed/);
    expect(get("a").parentThreadId).toBe("c");
    await second();
    await expect(second()).rejects.toThrow(/changed/);
    const third = await move("c");
    get("a").parentThreadId = null;
    await expect(third()).rejects.toThrow(/changed/);
    expect(get("a").parentThreadId).toBeNull();
  });
  it.each(["shelf", "attention", "new child"])("protects newer %s on a woken parent", async (change) => {
    const { rpc, move, get } = await setup();
    await rpc("park", { threadId: "b" });
    const undo = await move("b");
    if (change === "shelf") await rpc("snooze", { threadId: "b", snoozedUntil: Date.now() + 60000 });
    if (change === "attention") get("b").latestAttentionAt++;
    if (change === "new child") get("c").parentThreadId = "b";
    const before = await rpc("listLifecycle", {});
    await expect(undo()).rejects.toThrow(/changed/);
    expect(get("a").parentThreadId).toBe("b");
    expect(await rpc("listLifecycle", {})).toEqual(before);
  });
  it.each(["undo", "reorder", "shelf", "failure"])("protects a child's move into Pinned on %s", async (mode) => {
    const { rpc, get, sdk } = await setup([
      projectThread({ id: "a", parentThreadId: "b" }),
      projectThread({ id: "b", pinnedAt: 1, pinSortKey: "a" }),
      projectThread({ id: "c", pinnedAt: 2, pinSortKey: "c" }),
    ]);
    await rpc("park", { threadId: "a" });
    const before = await rpc("listLifecycle", {});
    sdk.stub("threads.reorderPinned", async ({ threadId }) => {
      if (mode === "failure") throw new Error("Stale neighbor");
      const row = get(threadId);
      row.pinSortKey = "b";
      return [{ ...makeThreadResponse(row), pinSortKey: "b" }];
    });
    const request = rpc("setThreadParent", {
      threadId: "a",
      expectedParentId: "b",
      parentThreadId: null,
      pinnedThreadIds: ["b", "a", "c"],
    });
    if (mode === "failure") {
      await expect(request).rejects.toThrow(/Stale neighbor/);
    } else {
      const { undoRevision, pinSortKey } = (await request) as { undoRevision: string; pinSortKey: string };
      expect(pinSortKey).toBe("b");
      expect(get("a").parentThreadId).toBeNull();
      expect(get("a").pinnedAt).not.toBeNull();
      expect(sdk.callsTo("threads.reorderPinned")).toEqual([
        [{ threadId: "a", previousThreadId: "b", nextThreadId: "c" }],
      ]);
      expect(await rpc("listInboxOrder", {})).toEqual({ inboxThreadIds: [] });
      if (mode === "reorder") get("a").pinSortKey = "z";
      if (mode === "shelf") await rpc("park", { threadId: "a" });
      const undo = rpc("undoThreadMove", { threadId: "a", revision: undoRevision });
      if (mode !== "undo") {
        await expect(undo).rejects.toThrow(/changed/);
        expect(get("a").parentThreadId).toBeNull();
        expect(get("a").pinnedAt).not.toBeNull();
        return;
      }
      await undo;
    }
    expect(get("a").parentThreadId).toBe("b");
    expect(get("a").pinnedAt).toBeNull();
    expect(await rpc("listLifecycle", {})).toEqual(before);
  });

  it.each(["settle", "park", "snooze", "idle"])(
    "returns a child to Active and undoes the move after opening it (%s)",
    async (method) => {
      const { move, rpc, get } = await setup();
      get("a").parentThreadId = "b";
      if (method === "settle") await rpc("settle", { threadId: "b" });
      if (method === "park") await rpc("park", { threadId: "a" });
      if (method === "snooze") await rpc("snooze", { threadId: "a", snoozedUntil: Date.now() + 60000 });
      const rows = async () =>
        (
          (await rpc("listLifecycle", {})) as { rows: { threadId: string; revision?: string; returnToken?: string }[] }
        ).rows.map(({ revision, ...row }) => row);
      const before = await rows();
      const undo = await move(null, method === "park" ? undefined : ["c", "a", "b"]);
      expect(get("a").parentThreadId).toBeNull();
      const after = await rows();
      expect(after.filter((row) => row.threadId !== "a")).toEqual(before.filter((row) => row.threadId !== "a"));
      const child = after.find((row) => row.threadId === "a");
      expect(child).toMatchObject({
        parkedAt: null,
        snoozedUntil: null,
        settledAt: null,
        returnToken: expect.any(String),
      });
      await rpc("acknowledgeReturn", { threadId: "a", returnToken: child!.returnToken });
      await undo();
      expect(get("a").parentThreadId).toBe("b");
      expect(await rows()).toEqual(before);
    },
  );

  it("protects a new shelf choice after a drop on the Active header", async () => {
    const { move, rpc, get } = await setup();
    get("a").parentThreadId = "b";
    await rpc("park", { threadId: "a" });
    const undo = await move(null);
    await rpc("snooze", { threadId: "a", snoozedUntil: Date.now() + 60000 });
    const newer = await rpc("listLifecycle", {});
    await expect(undo()).rejects.toThrow(/changed/);
    expect(get("a").parentThreadId).toBeNull();
    expect(await rpc("listLifecycle", {})).toEqual(newer);
  });

  it("keeps the shelf on menu-only parent removal and rejected drops", async () => {
    const { rpc, get, sdk } = await setup();
    get("a").parentThreadId = "b";
    await rpc("park", { threadId: "a" });
    const before = await rpc("listLifecycle", {});
    await rpc("setThreadParent", { threadId: "a", parentThreadId: null });
    expect(await rpc("listLifecycle", {})).toEqual(before);
    get("a").parentThreadId = "b";
    sdk.stub("threads.update", async () => {
      throw new Error("Rejected");
    });
    await expect(
      rpc("setThreadParent", { threadId: "a", parentThreadId: null, expectedParentId: "b" }),
    ).rejects.toThrow("Rejected");
    expect(await rpc("listLifecycle", {})).toEqual(before);
  });

  it("saves a child's slot with the parent change and restores the previous order on Undo", async () => {
    const { rpc, move, get } = await setup();
    get("a").parentThreadId = "b";
    const before = { inboxThreadIds: ["a", "b", "c"] };
    await rpc("reorderInbox", before);
    const undo = await move(null, ["b", "a", "c"]);
    expect(await rpc("listInboxOrder", {})).toEqual({ inboxThreadIds: ["b", "a", "c"] });
    await undo();
    expect(await rpc("listInboxOrder", {})).toEqual(before);
    expect(get("a").parentThreadId).toBe("b");
  });
  it("does not change order after a rejected drop or overwrite a newer reorder on Undo", async () => {
    const { rpc, move, get } = await setup();
    get("a").parentThreadId = "b";
    await expect(
      rpc("setThreadParent", {
        threadId: "a",
        expectedParentId: "c",
        parentThreadId: null,
        inboxThreadIds: ["b", "a", "c"],
      }),
    ).rejects.toThrow(/changed/);
    expect(await rpc("listInboxOrder", {})).toEqual({ inboxThreadIds: [] });
    const undo = await move(null, ["b", "a", "c"]);
    const newer = { inboxThreadIds: ["c", "a", "b"] };
    await rpc("reorderInbox", newer);
    await undo();
    expect(await rpc("listInboxOrder", {})).toEqual(newer);
  });
});
