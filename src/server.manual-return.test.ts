import { expect, it } from "vitest";
import plugin from "./server";
import { disposers, loadPlugin, type LifecycleListResult } from "./test-server";

const input = { threadId: "thr_1" };
const snooze = { ...input, snoozedUntil: Date.now() + 3_600_000 };

it.each([
  ["snooze", "unsnooze"],
  ["park", "resume"],
  ["settle", "unsettle"],
] as const)(
  "keeps a manual %s return through reload until opened, preserving the previous override rules",
  async (shelve, restore) => {
    const host = await loadPlugin();
    await host.behavior.callRpc(shelve, shelve === "snooze" ? snooze : input);
    await host.behavior.callRpc(restore, input);
    const { harness } = await host.lifecycle.reload(plugin);
    disposers.push(() => harness.lifecycle.dispose());
    const { callRpc } = harness.behavior;
    const { rows } = (await callRpc("listLifecycle", {})) as LifecycleListResult;
    const returnToken = rows[0]?.returnToken;
    expect(returnToken).toEqual(expect.any(String));
    expect(rows[0]).toMatchObject({ snoozedUntil: null, parkedAt: null, settledAt: null });
    await callRpc("acknowledgeReturn", { ...input, returnToken });
    const after = (await callRpc("listLifecycle", {})) as LifecycleListResult;
    if (shelve === "snooze") expect(after.rows).toEqual([]);
    else {
      expect(after.rows[0]?.settledOverride).toBe("active");
      expect(after.rows[0]?.returnToken).toBeUndefined();
    }
  },
);

it("ignores a delayed open after a new shelf choice or a second return", async () => {
  const {
    behavior: { callRpc },
  } = await loadPlugin();
  await callRpc("park", input);
  await callRpc("resume", input);
  const { rows } = (await callRpc("listLifecycle", {})) as LifecycleListResult;
  const old = { ...input, returnToken: rows[0]!.returnToken };
  await callRpc("snooze", snooze);
  const newer = await callRpc("listLifecycle", {});
  await callRpc("acknowledgeReturn", old);
  expect(await callRpc("listLifecycle", {})).toEqual(newer);
  await callRpc("unsnooze", input);
  const latest = (await callRpc("listLifecycle", {})) as LifecycleListResult;
  expect(latest.rows[0]?.returnToken).not.toEqual(old.returnToken);
  await callRpc("acknowledgeReturn", old);
  expect(await callRpc("listLifecycle", {})).toEqual(latest);
});

it("a stale open cannot consume the return restored by Settle Undo", async () => {
  const {
    behavior: { callRpc },
  } = await loadPlugin();
  await callRpc("park", input);
  await callRpc("resume", input);
  const { rows } = (await callRpc("listLifecycle", {})) as LifecycleListResult;
  const { undoToken } = (await callRpc("settle", input)) as { undoToken: string };
  await callRpc("unsettle", { ...input, undoToken });
  await callRpc("acknowledgeReturn", { ...input, returnToken: rows[0]!.returnToken });
  const restored = (await callRpc("listLifecycle", {})) as LifecycleListResult;
  expect(restored.rows[0]?.returnToken).toEqual(expect.any(String));
  expect(restored.rows[0]?.returnToken).not.toBe(rows[0]!.returnToken);
});

it("opening a manually returned thread leaves its toast Undo usable", async () => {
  const {
    behavior: { callRpc },
  } = await loadPlugin();
  await callRpc("snooze", snooze);
  const { revision } = (await callRpc("unsnooze", input)) as { revision: string };
  const { rows } = (await callRpc("listLifecycle", {})) as LifecycleListResult;
  await callRpc("acknowledgeReturn", { ...input, returnToken: rows[0]!.returnToken });
  await callRpc("snooze", { ...snooze, expectedRevision: revision });
  expect(await callRpc("listLifecycle", {})).toMatchObject({ rows: [snooze] });
});

it.each([
  ["park", "resume", "snooze", "unsnooze"],
  ["park", "resume", "park", "resume"],
  ["snooze", "unsnooze", "park", "resume"],
  ["snooze", "unsnooze", "snooze", "unsnooze"],
] as const)("after %s and %s, Undo of %s restores the unopened return", async (first, restore, second, inverse) => {
  const host = await loadPlugin();
  const { callRpc } = host.behavior;
  await callRpc(first, first === "park" ? input : snooze);
  await callRpc(restore, input);
  const before = (await callRpc("listLifecycle", {})) as LifecycleListResult;
  const oldToken = before.rows[0]!.returnToken;
  const { revision } = (await callRpc(second, second === "park" ? input : snooze)) as { revision: string };
  const undo = { ...input, expectedRevision: revision, undo: true };
  await callRpc(inverse, undo);
  await expect(callRpc(inverse, undo)).rejects.toThrow(/changed/i);
  await callRpc("acknowledgeReturn", { ...input, returnToken: oldToken });

  const { harness } = await host.lifecycle.reload(plugin);
  disposers.push(() => harness.lifecycle.dispose());
  const rpc = harness.behavior.callRpc;
  const { rows } = (await rpc("listLifecycle", {})) as LifecycleListResult;
  expect(rows).toEqual([{ ...before.rows[0], returnToken: expect.any(String) }]);
  const returnToken = rows[0]!.returnToken;
  expect(returnToken).not.toBe(oldToken);
  await rpc("acknowledgeReturn", { ...input, returnToken });
  const after = (await rpc("listLifecycle", {})) as LifecycleListResult;
  if (first === "snooze") expect(after.rows).toEqual([]);
  else {
    expect(after.rows[0]?.settledOverride).toBe("active");
    expect(after.rows[0]?.returnToken).toBeUndefined();
  }
});

it.each(["snooze", "park"])("Undo of %s does not promote an originally inactive thread", async (method) => {
  const {
    behavior: { callRpc },
  } = await loadPlugin();
  const { revision } = (await callRpc(method, method === "snooze" ? snooze : input)) as { revision: string };
  await callRpc(method === "snooze" ? "unsnooze" : "resume", { ...input, expectedRevision: revision, undo: true });
  const { rows } = (await callRpc("listLifecycle", {})) as LifecycleListResult;
  expect(rows).toEqual([]);
});

it.each(["snooze", "park"])(
  "Undo of %s preserves an already opened Resume without protecting it again",
  async (method) => {
    const {
      behavior: { callRpc },
    } = await loadPlugin();
    await callRpc("park", input);
    await callRpc("resume", input);
    const { rows } = (await callRpc("listLifecycle", {})) as LifecycleListResult;
    await callRpc("acknowledgeReturn", { ...input, returnToken: rows[0]!.returnToken });
    const opened = await callRpc("listLifecycle", {});
    const { revision } = (await callRpc(method, method === "snooze" ? snooze : input)) as { revision: string };
    await callRpc(method === "snooze" ? "unsnooze" : "resume", { ...input, expectedRevision: revision, undo: true });
    expect(await callRpc("listLifecycle", {})).toEqual(opened);
  },
);
