import { describe, expect, it } from "vitest";
import { makeThreadResponse } from "@get-bb/plugin-sdk/testing";
import plugin from "./server";
import { createFakePluginHost, disposers, loadPlugin, projectThread, projectsWith } from "./test-server";

const HOUR_MS = 60 * 60_000;

describe("bb sidebar CLI", () => {
  it("snoozes the calling thread by default", async () => {
    const harness = await loadPlugin();
    const before = Date.now();
    const result = await harness.behavior.runCli(["snooze", "2h"], { threadId: "thr_1" });
    expect(result).toMatchObject({ exitCode: 0, stdout: expect.stringMatching(/^snoozed thr_1 until /) });
    const { rows } = (await harness.behavior.callRpc("listLifecycle", {})) as {
      rows: { threadId: string; snoozedUntil: number }[];
    };
    expect(rows).toHaveLength(1);
    expect(rows[0]!.threadId).toBe("thr_1");
    expect(rows[0]!.snoozedUntil).toBeGreaterThanOrEqual(before + 2 * HOUR_MS);
    expect(rows[0]!.snoozedUntil).toBeLessThanOrEqual(Date.now() + 2 * HOUR_MS);
  });

  it("rejects wake times it cannot read and threads it cannot find", async () => {
    const harness = await loadPlugin();
    expect(await harness.behavior.runCli(["snooze", "soonish"], { threadId: "thr_1" })).toMatchObject({
      exitCode: 1,
      stderr: expect.stringContaining("tomorrow@09:00"),
    });
    expect(await harness.behavior.runCli(["settle"], {})).toMatchObject({
      exitCode: 1,
      stderr: expect.stringContaining("--thread"),
    });
    expect(await harness.behavior.callRpc("listLifecycle", {})).toEqual({ rows: [] });
  });

  it.each(["park", "settle"])("rejects unsnooze after %s without clearing the shelf", async (method) => {
    const { behavior } = await loadPlugin();
    const input = { threadId: "thr_1" };
    await behavior.callRpc(method, input);
    const before = await behavior.callRpc("listLifecycle", {});
    expect(await behavior.runCli(["unsnooze"], input)).toMatchObject({
      exitCode: 1,
      stderr: expect.stringContaining("bb sidebar resume"),
    });
    expect(await behavior.callRpc("listLifecycle", {})).toEqual(before);
  });

  it("resumes each shelf the way the sidebar does", async () => {
    const harness = await loadPlugin();
    await harness.behavior.runCli(["park", "--thread", "thr_1"]);
    expect(await harness.behavior.runCli(["resume", "--thread", "thr_1"])).toMatchObject({ exitCode: 0 });
    expect(await harness.behavior.callRpc("listLifecycle", {})).toMatchObject({
      rows: [{ parkedAt: null, settledOverride: "active" }],
    });
    await harness.behavior.runCli(["snooze", "1h", "--thread", "thr_1"]);
    await harness.behavior.runCli(["resume", "--thread", "thr_1"]);
    expect(await harness.behavior.callRpc("listLifecycle", {})).toMatchObject({
      rows: [{ threadId: "thr_1", snoozedUntil: null, returnToken: expect.any(String) }],
    });
    expect(await harness.behavior.runCli(["resume", "--thread", "thr_1"])).toMatchObject({
      stdout: "thr_1 is already active\n",
    });
  });

  it("lists threads by shelf", async () => {
    const harness = await loadPlugin();
    await harness.behavior.runCli(["snooze", "1d"], { threadId: "thr_1" });
    const snoozed = await harness.behavior.runCli(["list", "--all", "--state", "snoozed", "--json"]);
    expect(JSON.parse(snoozed.stdout)).toMatchObject({
      threads: [{ threadId: "thr_1", shelf: "snoozed" }],
      total: 1,
      offset: 0,
      nextOffset: null,
    });
    expect(await harness.behavior.runCli(["list", "--all", "--state", "active"])).toMatchObject({
      stdout: "No threads\n",
    });
  });

  it("pages through every filter with --offset", async () => {
    const threads = ["thr_a", "thr_b", "thr_c", "thr_d", "thr_e"].map((id, index) =>
      projectThread({ id, title: id, latestAttentionAt: 100 - index, projectId: index < 4 ? "proj_1" : "proj_2" }),
    );
    const { bb, harness } = createFakePluginHost({
      pluginId: "bb-sidebar",
      sdk: {
        projects: { list: async () => projectsWith(threads) },
        threads: {
          get: async ({ threadId }) => makeThreadResponse({ id: threadId }),
          unpin: async ({ threadId }) => makeThreadResponse({ id: threadId }),
        },
      },
    });
    await plugin(bb);
    disposers.push(() => harness.lifecycle.dispose());
    const page = async (args: string[]) =>
      JSON.parse((await harness.behavior.runCli(["list", ...args, "--json"], { projectId: "proj_1" })).stdout) as {
        threads: { threadId: string }[];
        total: number;
        nextOffset: number | null;
      };
    const ids = (result: { threads: { threadId: string }[] }) => result.threads.map((thread) => thread.threadId);

    expect(await page(["--limit", "2"])).toMatchObject({ total: 4, nextOffset: 2 });
    expect(ids(await page(["--limit", "2", "--offset", "2"]))).toEqual(["thr_c", "thr_d"]);
    expect(await page(["--limit", "2", "--offset", "2"])).toMatchObject({ nextOffset: null });
    expect(ids(await page(["--all", "--limit", "2", "--offset", "4"]))).toEqual(["thr_e"]);

    await harness.behavior.runCli(["snooze", "1h", "--thread", "thr_b"]);
    await harness.behavior.runCli(["snooze", "1h", "--thread", "thr_d"]);
    expect(await page(["--state", "snoozed", "--limit", "1"])).toMatchObject({ total: 2, nextOffset: 1 });
    expect(ids(await page(["--state", "snoozed", "--limit", "1", "--offset", "1"]))).toEqual(["thr_d"]);

    const text = await harness.behavior.runCli(["list", "--limit", "2"], { projectId: "proj_1" });
    expect(text.stdout.trim().split("\n").at(-1)).toBe("Showing 1-2 of 4; next page: --offset 2");
    const past = await harness.behavior.runCli(["list", "--offset", "9"], { projectId: "proj_1" });
    expect(past.stdout).toBe("No threads at offset 9; 4 match\n");
  });

  describe("list --project", () => {
    const load = async () => {
      const threads = [
        projectThread({ id: "thr_a", latestAttentionAt: 100 }),
        projectThread({ id: "thr_b", latestAttentionAt: 90, projectId: "proj_2" }),
        projectThread({ id: "thr_c", latestAttentionAt: 80, projectId: "proj_2", parentThreadId: "thr_a" }),
        projectThread({ id: "thr_d", latestAttentionAt: 70, projectId: "proj_2" }),
      ];
      const projects = ["proj_1", "proj_2", "proj_empty"].map((id) => ({
        ...projectsWith(threads.filter((thread) => thread.projectId === id))[0]!,
        id,
      }));
      const { bb, harness } = createFakePluginHost({
        pluginId: "bb-sidebar",
        sdk: {
          projects: { list: async () => projects },
          threads: { get: async ({ threadId }) => makeThreadResponse({ id: threadId }) },
        },
      });
      await plugin(bb);
      disposers.push(() => harness.lifecycle.dispose());
      const run = (args: string[], caller = {}) => harness.behavior.runCli(["list", ...args], caller);
      const page = async (args: string[], caller = {}) => {
        const { threads: rows, ...rest } = JSON.parse((await run([...args, "--json"], caller)).stdout) as {
          threads: { threadId: string; shelf: string }[];
          total: number;
          nextOffset: number | null;
        };
        return { ids: rows.map((row) => row.threadId), rows, ...rest };
      };
      return { harness, run, page };
    };

    it("lists only that project from a terminal or another project's thread", async () => {
      const { page } = await load();
      const only = { ids: ["thr_b", "thr_c", "thr_d"], total: 3 };
      expect(await page(["--project", "proj_2"])).toMatchObject(only);
      expect(await page(["--project", "proj_2"], { threadId: "thr_a", projectId: "proj_1" })).toMatchObject(only);
      // Without it, the calling thread's project and the terminal's full list stay.
      expect(await page([], { threadId: "thr_a", projectId: "proj_1" })).toMatchObject({ ids: ["thr_a"], total: 1 });
      expect(await page([])).toMatchObject({ total: 4 });
    });

    it("counts pages and shelves within that project and keeps the JSON shape", async () => {
      const { harness, run, page } = await load();
      const limited = ["--project", "proj_2", "--limit", "2"];
      expect(await page(limited)).toMatchObject({ ids: ["thr_b", "thr_c"], total: 3, nextOffset: 2 });
      expect(await page([...limited, "--offset", "2"])).toMatchObject({ ids: ["thr_d"], total: 3, nextOffset: null });
      expect((await run(limited)).stdout).toContain("Showing 1-2 of 3; next page: --offset 2\n");

      // thr_c sits in the row of a parent in the other project.
      await harness.behavior.runCli(["snooze", "1h", "--thread", "thr_a"]);
      await harness.behavior.runCli(["snooze", "1h", "--thread", "thr_d"]);
      const snoozed = ["--project", "proj_2", "--state", "snoozed"];
      expect(await page([...snoozed, "--limit", "1"])).toMatchObject({ ids: ["thr_c"], total: 2, nextOffset: 1 });
      const { stdout } = await run([...snoozed, "--offset", "1", "--json"]);
      expect(JSON.parse(stdout)).toEqual({
        threads: [
          {
            threadId: "thr_d",
            title: null,
            shelf: "snoozed",
            pinned: false,
            parentThreadId: null,
            snoozedUntil: expect.any(Number),
          },
        ],
        total: 2,
        offset: 1,
        nextOffset: null,
      });
    });

    it("rejects --all with it", async () => {
      const { run } = await load();
      expect(await run(["--project", "proj_2", "--all"])).toMatchObject({
        exitCode: 1,
        stderr: expect.stringContaining("Use --project or --all, not both"),
      });
    });

    it("tells an unknown project from one without threads", async () => {
      const { run } = await load();
      // An empty value, such as an unset shell variable, must not list the caller's project.
      for (const id of ["proj_typo", ""]) {
        expect(await run(["--project", id], { projectId: "proj_1" })).toMatchObject({
          exitCode: 1,
          stderr: expect.stringContaining(`No project with ID '${id}'`),
        });
      }
      expect(await run(["--project", "proj_empty"])).toMatchObject({ exitCode: 0, stdout: "No threads\n" });
    });
  });

  it("needs exactly one of a parent or --clear", async () => {
    const harness = await loadPlugin();
    expect(await harness.behavior.runCli(["parent"], { threadId: "thr_1" })).toMatchObject({ exitCode: 1 });
    expect(await harness.behavior.runCli(["parent", "thr_2", "--clear"], { threadId: "thr_1" })).toMatchObject({
      exitCode: 1,
    });
  });
});
