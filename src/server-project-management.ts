import type { ServerContext, ServerHandlers } from "./server-context";
import type { createServerProjectIcons } from "./server-project-icons";
import { PROJECT_ICONS_CHANNEL } from "./contract";
import { PROJECTS_TAG } from "./rpc-tags";

export function createServerProjectManagement(ctx: ServerContext, icons: ReturnType<typeof createServerProjectIcons>) {
  const { defaultProjectHostIds } = icons;

  const handlers = {
    async listProjects() {
      const projects = await ctx.bb.sdk.projects.list();
      return {
        projects: projects
          .filter((project) => project.kind === "standard")
          .map((project) => ({ id: project.id, name: project.name })),
      };
    },
    async renameProject({ projectId, name }) {
      const project = await ctx.bb.sdk.projects.get({ projectId });
      if (project.kind !== "standard") throw new Error("Personal projects cannot be renamed");
      await ctx.bb.sdk.projects.update({ projectId, name });
      ctx.bb.rpc.experimental_invalidate([PROJECTS_TAG]);
      ctx.bb.realtime.publish(PROJECT_ICONS_CHANNEL, { projectId });
      return { ok: true as const };
    },
    async projectPathHosts({ projectId }) {
      const project = await ctx.bb.sdk.projects.get({ projectId });
      if (project.kind !== "standard") return { hosts: [] };
      const hosts = await ctx.bb.sdk.hosts.list();
      return {
        hosts: hosts
          .filter((host) => host.status === "connected" && !project.sources.some((source) => source.hostId === host.id))
          .map(({ id, name }) => ({ id, name })),
      };
    },
    async addProjectPath({ projectId, hostId, path }) {
      const project = await ctx.bb.sdk.projects.get({ projectId });
      if (project.kind !== "standard") throw new Error("Personal projects cannot have local paths added");
      if (project.sources.some((source) => source.hostId === hostId)) {
        throw new Error("This project already has a path on that machine");
      }
      await ctx.bb.sdk.projects.sources.add({ projectId, hostId, path, type: "local_path" });
      defaultProjectHostIds.delete(projectId);
      ctx.bb.realtime.publish(PROJECT_ICONS_CHANNEL, { projectId });
      return { ok: true as const };
    },
  } satisfies Pick<ServerHandlers, "listProjects" | "renameProject" | "projectPathHosts" | "addProjectPath">;

  return { handlers };
}
