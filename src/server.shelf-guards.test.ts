import { describe, it, expect, vi } from "vitest";
import { loadPlugin } from "./test-server";

const threadId = "thr_1";
const input = { threadId };

describe("stale shelf actions", () => {
  it.each([
    ["park", "resume"],
    ["resume", "park"],
    ["snooze", "unsnooze"],
    ["unsnooze", "snooze"],
    ["unsettle", "settle"],
  ])("rejects an old %s Undo after another shelf choice", async (action, inverse) => {
    const {
      behavior: { callRpc },
    } = await loadPlugin();
    const until = Date.now() + 60000;
    if (action === "resume") await callRpc("park", input);
    if (action === "unsnooze") await callRpc("snooze", { threadId, snoozedUntil: until });
    if (action === "unsettle") await callRpc("settle", input);
    const { revision } = (await callRpc(action, action === "snooze" ? { threadId, snoozedUntil: until } : input)) as {
      revision: string;
    };
    await callRpc("snooze", { threadId, snoozedUntil: until + 1 });
    const before = await callRpc("listLifecycle", {});
    await expect(
      callRpc(inverse, {
        threadId,
        expectedRevision: revision,
        ...(inverse === "snooze" ? { snoozedUntil: until } : {}),
      }),
    ).rejects.toThrow(/changed/i);
    expect(await callRpc("listLifecycle", {})).toEqual(before);
  });

  it("keeps a newer Park when the old Snooze toast or Woke marker is clicked", async () => {
    const {
      behavior: { callRpc },
    } = await loadPlugin();
    const { revision } = (await callRpc("snooze", { threadId, snoozedUntil: Date.now() - 1 })) as { revision: string };
    await callRpc("park", input);
    const parked = await callRpc("listLifecycle", {});
    for (const method of ["unsnooze", "acknowledgeWake"]) {
      await expect(callRpc(method, { threadId, expectedRevision: revision })).rejects.toThrow(/changed/i);
    }
    expect(await callRpc("listLifecycle", {})).toEqual(parked);
  });

  it("allows a current Undo once, including after a write on another thread", async () => {
    const {
      behavior: { callRpc },
    } = await loadPlugin();
    const { revision } = (await callRpc("park", input)) as { revision: string };
    await callRpc("park", { threadId: "other" });
    const undo = { threadId, expectedRevision: revision };
    await callRpc("resume", undo);
    await expect(callRpc("resume", undo)).rejects.toThrow(/changed/i);
    expect(await callRpc("listLifecycle", {})).toMatchObject({
      rows: expect.arrayContaining([expect.objectContaining({ threadId, settledOverride: "active" })]),
    });
  });

  it("distinguishes repeated snoozes even at the same instant for both Woke and Undo", async () => {
    const {
      behavior: { callRpc },
    } = await loadPlugin();
    const now = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(now);
    try {
      const snooze = { threadId, snoozedUntil: now - 1 };
      await callRpc("snooze", snooze);
      const { rows } = (await callRpc("listLifecycle", {})) as { rows: { revision: string }[] };
      const expectedRevision = rows[0]!.revision;
      const latest = (await callRpc("snooze", snooze)) as { revision: string };
      for (const method of ["acknowledgeWake", "unsnooze"]) {
        await expect(callRpc(method, { threadId, expectedRevision })).rejects.toThrow(/changed/i);
      }
      await callRpc("acknowledgeWake", { threadId, expectedRevision: latest.revision });
      expect(await callRpc("listLifecycle", {})).toEqual({ rows: [] });
    } finally {
      clock.mockRestore();
    }
  });
});
