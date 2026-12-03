import { describe, expect, it } from "vitest";
import { makeThreadResponse } from "@get-bb/plugin-sdk/testing";
import plugin from "./server";
import { createFakePluginHost, disposers, projectThread, projectsWith, type Environment } from "./test-server";

async function settledThreadOn(scan: () => Promise<unknown>) {
  const owner = projectThread({
    id: "thr_owner",
    environmentId: "env_one",
    environmentHostId: "host_1",
    environmentPath: "/workspace/one",
  });
  const { bb, harness } = createFakePluginHost({
    pluginId: "bb-sidebar",
    experimental_callHostRpc: async ({ method, input }) => {
      if (method === "resolveRoots") return { roots: (input as { roots: unknown[] }).roots };
      if (method === "scan") return scan();
      throw new Error(`Unexpected host call: ${method}`);
    },
    sdk: {
      projects: { list: async () => projectsWith([owner]) },
      threads: {
        get: async () => makeThreadResponse({ id: "thr_owner", environmentId: "env_one" }),
        unpin: async () => makeThreadResponse({ id: "thr_owner" }),
        stop: async () => ({ ok: true as const }),
      },
      environments: {
        get: async () => ({ id: "env_one", hostId: "host_1", path: "/workspace/one", status: "ready" }) as Environment,
      },
      terminals: { list: async () => ({ sessions: [] }) },
    },
  });
  await plugin(bb);
  disposers.push(() => harness.lifecycle.dispose());
  await harness.behavior.callRpc("settle", { threadId: "thr_owner" });
  return harness;
}

describe("the port check after Settle", () => {
  it("finds no ports to offer on a host that cannot list them", async () => {
    const harness = await settledThreadOn(async () => ({ ports: [], unsupported: true }));
    expect(await harness.behavior.callRpc("getThreadPorts", { threadId: "thr_owner" })).toEqual({ ports: [] });
  });

  it("still fails when a scan fails", async () => {
    const harness = await settledThreadOn(async () => {
      throw new Error("lsof exited with 2");
    });
    await expect(harness.behavior.callRpc("getThreadPorts", { threadId: "thr_owner" })).rejects.toThrow(
      "lsof exited with 2",
    );
  });

  it("keeps telling Clean that such a host's ports could not be inspected", async () => {
    const harness = await settledThreadOn(async () => ({ ports: [], unsupported: true }));
    const preview = (await harness.behavior.callRpc("previewSettledCleanup", { threadIds: ["thr_owner"] })) as {
      skipped: unknown[];
    };
    expect(preview.skipped).toEqual([
      {
        threadId: "thr_owner",
        resource: "port",
        message: "Could not inspect ports: Port discovery requires macOS or Linux",
      },
    ]);
  });
});
