import { describe, expect, it } from "vitest";
import plugin from "./server";
import {
  createFakePluginHost,
  disposers,
  projectThread,
  projectsWith,
  availablePullRequest,
  legacySettings,
  pullRequestStatus,
  settleQuietThreads,
  type LifecycleListResult,
} from "./test-server";

const old = Date.now() - 4 * 24 * 60 * 60 * 1_000;
const quiet = { createdAt: old, updatedAt: old, latestAttentionAt: old, status: "idle" as const };

describe("automatic settle with GitHub PR Status", () => {
  it.each([
    ["the machine is unavailable", () => ({ outcome: "unavailable" as const, message: "host_1 is offline" })],
    [
      "the remote is not one gh can read",
      () => ({
        outcome: "unavailable" as const,
        message:
          "gh pr view failed: none of the git remotes configured for this repository point to a known GitHub host",
      }),
    ],
    [
      "the plugin is disabled",
      () => {
        throw new Error("Plugin bb--github-pr-status is disabled");
      },
    ],
    ["a row is malformed", () => ({ outcome: "available", pullRequest: { state: "merged" } }) as never],
  ])("keeps quiet workspace threads in place when %s", async (_, row) => {
    const { bb, harness } = createFakePluginHost({
      pluginId: "bb-sidebar",
      sdk: {
        projects: {
          list: async () =>
            projectsWith([
              projectThread({ id: "thr_workspace", environmentId: "env_1", ...quiet }),
              projectThread({ id: "thr_plain", ...quiet }),
            ]),
        },
        plugins: { callRpc: pullRequestStatus(row), getSettings: settleQuietThreads },
      },
    });
    await plugin(bb);
    disposers.push(() => harness.lifecycle.dispose());

    // A failed lookup is not evidence that no open PR exists, so only the
    // thread without a workspace reaches the inactivity rule.
    await expect(harness.behavior.callRpc("evaluateAutoSettle", {})).resolves.toEqual({
      changedThreadIds: ["thr_plain"],
    });
    const { rows } = (await harness.behavior.callRpc("listLifecycle", {})) as LifecycleListResult;
    expect(rows.map((lifecycle) => lifecycle.threadId)).toEqual(["thr_plain"]);
  });

  // What GitHub PR Status answers for a Git workspace without a remote.
  const noGitRemote = () => ({
    outcome: "unavailable" as const,
    message: "gh pr view failed: no git remotes found",
  });

  it.each([
    ["only the quiet rule on", settleQuietThreads],
    ["both rules on", legacySettings({ autoSettleInactive: true, autoSettleOnMerge: true })],
  ])("settles a quiet thread whose workspace has no Git remote, with %s", async (_, getSettings) => {
    const batches: string[][] = [];
    const { bb, harness } = createFakePluginHost({
      pluginId: "bb-sidebar",
      sdk: {
        projects: {
          list: async () => projectsWith([projectThread({ id: "thr_local", environmentId: "env_local", ...quiet })]),
        },
        plugins: { callRpc: pullRequestStatus(noGitRemote, batches), getSettings },
      },
    });
    await plugin(bb);
    disposers.push(() => harness.lifecycle.dispose());

    // No remote means no pull request can exist, so the thread reaches the
    // inactivity rule. The lookup is still what says so.
    await expect(harness.behavior.callRpc("evaluateAutoSettle", {})).resolves.toEqual({
      changedThreadIds: ["thr_local"],
    });
    expect(batches).toEqual([["env_local"]]);
  });

  it("keeps a quiet thread with an open pull request while only the quiet rule is on", async () => {
    const { bb, harness } = createFakePluginHost({
      pluginId: "bb-sidebar",
      sdk: {
        projects: {
          list: async () =>
            projectsWith([
              projectThread({ id: "thr_open", environmentId: "env_open", ...quiet }),
              projectThread({ id: "thr_local", environmentId: "env_local", ...quiet }),
            ]),
        },
        plugins: {
          callRpc: pullRequestStatus((environmentId) =>
            environmentId === "env_open" ? availablePullRequest("open") : noGitRemote(),
          ),
          getSettings: settleQuietThreads,
        },
      },
    });
    await plugin(bb);
    disposers.push(() => harness.lifecycle.dispose());

    await expect(harness.behavior.callRpc("evaluateAutoSettle", {})).resolves.toEqual({
      changedThreadIds: ["thr_local"],
    });
  });

  it("reads at most 200 environments per call", async () => {
    const batches: string[][] = [];
    const threads = Array.from({ length: 201 }, (_, index) =>
      projectThread({ id: `thr_${index}`, environmentId: `env_${index}`, ...quiet }),
    );
    const { bb, harness } = createFakePluginHost({
      pluginId: "bb-sidebar",
      sdk: {
        projects: { list: async () => projectsWith(threads) },
        plugins: {
          callRpc: pullRequestStatus(() => ({ outcome: "absent" }), batches),
          getSettings: settleQuietThreads,
        },
      },
    });
    await plugin(bb);
    disposers.push(() => harness.lifecycle.dispose());

    const { changedThreadIds } = (await harness.behavior.callRpc("evaluateAutoSettle", {})) as {
      changedThreadIds: string[];
    };
    expect(changedThreadIds).toHaveLength(201);
    expect(batches.map((keys) => keys.length)).toEqual([200, 1]);
    expect(new Set(batches.flat())).toEqual(new Set(threads.map((thread) => thread.environmentId)));
  });
});
