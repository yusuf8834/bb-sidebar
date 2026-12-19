import { randomUUID } from "node:crypto";
import type { ServerContext, ServerHandlers } from "./server-context";
import type { createServerLifecycle, StoredLifecycleRow } from "./server-lifecycle";
import type { createThreadPortActions } from "./thread-ports";
import type { createServerProjectIcons } from "./server-project-icons";
import type { createServerProjectColors } from "./server-project-colors";
import type { createServerProjectManagement } from "./server-project-management";
import type { createServerSettleActions } from "./server-settle-actions";
import type { createServerSettings } from "./server-settings";
import type { createServerPolicy } from "./server-policy";
import type { createServerSettleCleanup } from "./server-settle-cleanup";
import type { createPortDiscovery } from "./port-discovery";
import { autoArchiveSettingsChanged } from "./server-auto-archive";
import type { createThreadPullRequests } from "./thread-pull-requests";
import type { createTitleRegenerator } from "./regenerate-title";
import { SIDEBAR_SETTINGS_CHANNEL } from "./contract";
import { PortDiscoveryUnsupportedError } from "./port-scan-contract";
import { INBOX_ORDER_TAG, SIDEBAR_SETTINGS_TAG } from "./rpc-tags";

const CATALOG_TTL_MS = 5 * 60_000;

export function createServerHandlers(
  ctx: ServerContext,
  lifecycle: ReturnType<typeof createServerLifecycle>,
  settings: Awaited<ReturnType<typeof createServerSettings>>,
  policy: ReturnType<typeof createServerPolicy>,
  cleanup: ReturnType<typeof createServerSettleCleanup>,
  threadPortActions: ReturnType<typeof createThreadPortActions>,
  getOpenPorts: ReturnType<typeof createPortDiscovery>,
  threadPullRequests: ReturnType<typeof createThreadPullRequests>,
  regenerateTitle: ReturnType<typeof createTitleRegenerator>,
  modules: {
    icons: ReturnType<typeof createServerProjectIcons>;
    colors: ReturnType<typeof createServerProjectColors>;
    projects: ReturnType<typeof createServerProjectManagement>;
    settle: ReturnType<typeof createServerSettleActions>;
  },
) {
  const { readSidebarSettings, writeSidebarSettings } = settings;
  const { evaluatePolicies } = policy;
  const { reclaimShelvedThread } = cleanup;
  const { guards } = lifecycle;
  const { readOne, readAll, withPinParentChange, write, clear, readInboxOrder, replaceInboxOrder, wakeAncestors } =
    lifecycle;

  // Keep the prior Active override and any unopened return with the toast's
  // revision. Undo must never recreate an earlier wait or scheduled message.
  function activeSnapshot(threadId: string) {
    const row = readOne(threadId);
    if (row && row.parkedAt == null && row.snoozedUntil === null && row.settledAt === null) return row;
  }

  function undoShelf(threadId: string, previousActive?: StoredLifecycleRow) {
    if (!previousActive) return clear(threadId);
    // A delayed open of the original return cannot acknowledge the restored one.
    write(previousActive.returnToken ? { ...previousActive, returnToken: randomUUID() } : previousActive);
  }

  // Hover cards resolve model names on every open. Share one catalog request
  // per environment and provider for a few minutes instead of refetching.
  const catalogs = new Map<string, { expiresAt: number; catalog: ReturnType<typeof ctx.bb.sdk.providers.models> }>();
  const providerCatalog = (environmentId: string, providerId: string) => {
    const now = Date.now();
    for (const [key, entry] of catalogs) if (entry.expiresAt <= now) catalogs.delete(key);
    const key = JSON.stringify([environmentId, providerId]);
    const cached = catalogs.get(key);
    if (cached) return cached.catalog;
    const catalog = ctx.bb.sdk.providers.models({ environmentId, providerId });
    catalogs.set(key, { expiresAt: now + CATALOG_TTL_MS, catalog });
    // A failed lookup is retried on the next hover rather than cached.
    catalog.catch(() => {
      if (catalogs.get(key)?.catalog === catalog) catalogs.delete(key);
    });
    return catalog;
  };

  const handlers = {
    getOpenPorts,
    // Asked after Settle, to offer closing the thread's ports. A host that
    // cannot list ports has none to offer, which is not a failed check.
    async getThreadPorts(input) {
      try {
        return await threadPortActions.getThreadPorts(input);
      } catch (error) {
        if (error instanceof PortDiscoveryUnsupportedError) return { ports: [] };
        throw error;
      }
    },
    getThreadPullRequests: threadPullRequests.getThreadPullRequests,
    async closeThreadPorts(input) {
      if (readOne(input.threadId)?.settledOverride !== "settled") {
        throw new Error("Thread is no longer settled");
      }
      try {
        return await threadPortActions.closeThreadPorts(input);
      } finally {
        getOpenPorts.invalidate();
      }
    },
    async stopWorkspacePort({ threadId, port }) {
      try {
        return await threadPortActions.closeThreadPorts({ threadId, ports: [port], scope: "workspace" });
      } finally {
        getOpenPorts.invalidate();
      }
    },
    async getThreadExecutionDetails({ threadId }) {
      const options = await ctx.bb.sdk.threads.defaultExecutionOptions({ threadId });
      if (!options) return null;
      const details = { model: options.model, reasoningLevel: options.reasoningLevel };
      try {
        const thread = await ctx.bb.sdk.threads.get({ threadId });
        if (!thread.environmentId) return details;
        const catalog = await providerCatalog(thread.environmentId, thread.providerId);
        const models = [...catalog.models, ...catalog.selectedOnlyModels];
        const model =
          models.find((entry) => entry.id === options.model) ?? models.find((entry) => entry.model === options.model);
        const modelDisplayName = model?.displayName.trim();
        // Effort labels arrived in SDK 0.6.49; older hosts leave them out.
        const reasoningLabel = model?.supportedReasoningEfforts
          ?.find((effort) => effort.reasoningEffort === options.reasoningLevel)
          ?.label?.trim();
        return {
          ...details,
          ...(modelDisplayName ? { modelDisplayName } : {}),
          ...(reasoningLabel ? { reasoningLabel } : {}),
        };
      } catch {
        // Offline hosts and unavailable provider catalogs must still show execution details.
        return details;
      }
    },
    async setThreadParent({ threadId, parentThreadId }) {
      return withPinParentChange(threadId, async () => {
        const thread = await ctx.bb.sdk.threads.get({ threadId });
        if (parentThreadId === thread.parentThreadId) return { ok: true };
        // Validate the parent before unpinning: a rejected update must keep the pin.
        await ctx.bb.sdk.threads.update({ threadId, parentThreadId });
        // A shelved tree keeps a row for every thread in it, so the new parent's
        // row tells whether this move puts unsettled work inside one. If so,
        // return the new ancestors to Active, as new child work does.
        const parentRow = parentThreadId == null ? null : readOne(parentThreadId);
        if (
          parentThreadId != null &&
          parentRow &&
          (parentRow.settledAt !== null || parentRow.parkedAt != null || parentRow.snoozedUntil !== null)
        )
          await wakeAncestors({ id: threadId, parentThreadId });
        if (parentThreadId != null && thread.pinnedAt != null) {
          try {
            await ctx.bb.sdk.threads.unpin({ threadId });
          } catch (error) {
            ctx.bb.log.error(
              `Parent updated but unpinning failed for thread ${threadId}, parent ${parentThreadId}: ${error instanceof Error ? error.message : String(error)}`,
            );
            return { ok: true, unpinFailed: true as const };
          }
        }
        return { ok: true };
      });
    },
    async deleteThread({ threadId, childThreadsConfirmed }) {
      // The sidebar shows its own confirmation naming the thread and project,
      // so bb's generic one is skipped. Deletion is recursive; bb refuses it
      // unless the caller confirmed the children too.
      await ctx.bb.sdk.threads.delete({ threadId, childThreadsConfirmed });
      return { ok: true };
    },
    regenerateTitle: ({ threadId }) => regenerateTitle(threadId),
    async getSidebarSettings() {
      return readSidebarSettings();
    },
    async updateSidebarSettings(values) {
      const stored = readSidebarSettings();
      const next = { ...stored, ...values };
      // Keep the legacy switch in step with thread display, both ways.
      if (values.threadDisplay !== undefined) next.compactWorkingThreads = values.threadDisplay !== "full";
      else if (values.compactWorkingThreads !== undefined)
        next.threadDisplay = values.compactWorkingThreads ? "compact-working" : "full";
      writeSidebarSettings(next);
      autoArchiveSettingsChanged(ctx, stored, next);
      ctx.bb.rpc.experimental_invalidate([SIDEBAR_SETTINGS_TAG]);
      // The settings page still reloads its drafts on this channel.
      ctx.bb.realtime.publish(SIDEBAR_SETTINGS_CHANNEL, {});
      if (
        next.autoSettleInactive !== stored.autoSettleInactive ||
        next.autoSettleAfterDays !== stored.autoSettleAfterDays ||
        next.autoSettleOnMerge !== stored.autoSettleOnMerge
      ) {
        policy.settingsChanged();
        void evaluatePolicies().catch((error) => {
          ctx.bb.log.error(
            `Automatic settle evaluation failed after a settings change: ${error instanceof Error ? error.message : String(error)}`,
          );
        });
      }
      return readSidebarSettings();
    },
    async listLifecycle() {
      return {
        rows: readAll().map((row) =>
          row.snoozedUntil === null ? row : { ...row, revision: guards.snoozeRevision(row.threadId) },
        ),
      };
    },
    async pin({ threadId }) {
      return withPinParentChange(threadId, async () => {
        const thread = await ctx.bb.sdk.threads.get({ threadId });
        if (thread.parentThreadId != null) {
          throw new Error("Child threads cannot be pinned");
        }
        // Preserve the previous shelf if the native pin fails.
        await ctx.bb.sdk.threads.pin({ threadId });
        write({
          threadId,
          parkedAt: null,
          settledAt: null,
          settledOverride: "active",
          snoozedUntil: null,
          snoozedAt: null,
        });
        return { ok: true };
      });
    },
    // Park and Snooze keep a native pin and its sort position: the shelf row
    // outranks the pin while it lasts, and the thread returns to Pinned in its
    // old slot on wake, resume or Undo. Settle still unpins.
    async park({ threadId, expectedRevision }) {
      guards.check(threadId, expectedRevision);
      const previousActive = activeSnapshot(threadId);
      write({
        threadId,
        parkedAt: Date.now(),
        settledAt: null,
        settledOverride: null,
        snoozedUntil: null,
        snoozedAt: null,
      });
      const revision = guards.remember(threadId, { previousActive });
      return { ok: true, revision, reclaim: await reclaimShelvedThread(threadId) };
    },
    async resume({ threadId, expectedRevision, undo }) {
      const previousActive = guards.check(threadId, expectedRevision);
      const parked = readOne(threadId)?.parkedAt != null;
      if (undo) {
        if (!parked) throw new Error("This thread is no longer parked.");
        undoShelf(threadId, previousActive);
      } else {
        write({
          threadId,
          returnToken: parked ? randomUUID() : undefined,
          settledAt: null,
          settledOverride: "active",
          snoozedUntil: null,
          snoozedAt: null,
        });
      }
      return { ok: true, revision: guards.remember(threadId) };
    },
    async snooze({ threadId, snoozedUntil, expectedRevision }) {
      guards.check(threadId, expectedRevision);
      const previousActive = activeSnapshot(threadId);
      const now = Date.now();
      write({
        threadId,
        settledAt: null,
        settledOverride: null,
        snoozedUntil,
        snoozedAt: now,
      });
      // Capture the revision before cleanup yields to another shelf change.
      const revision = guards.snoozeRevision(threadId, previousActive);
      return { ok: true, revision, reclaim: await reclaimShelvedThread(threadId) };
    },
    async unsnooze({ threadId, expectedRevision, undo }) {
      const previousActive = guards.check(threadId, expectedRevision);
      if (readOne(threadId)?.snoozedUntil == null) throw new Error("This thread is no longer snoozed.");
      if (undo) {
        undoShelf(threadId, previousActive);
      } else {
        write({
          threadId,
          settledAt: null,
          settledOverride: null,
          snoozedUntil: null,
          snoozedAt: null,
          returnToken: randomUUID(),
        });
      }
      return { ok: true, revision: guards.remember(threadId) };
    },
    async acknowledgeReturn({ threadId, returnToken }) {
      lifecycle.acknowledgeReturn(threadId, returnToken);
      return { ok: true };
    },
    async acknowledgeWake({ threadId, expectedRevision }) {
      guards.check(threadId, expectedRevision);
      if (readOne(threadId)?.snoozedUntil == null) throw new Error("This thread is no longer snoozed.");
      // A woken snooze row is retained only to make the marker durable. Once
      // the user opens or dismisses it, the thread is ordinary active work.
      clear(threadId);
      return { ok: true };
    },
    async listInboxOrder() {
      return { inboxThreadIds: readInboxOrder() };
    },
    async reorderInbox({ inboxThreadIds }) {
      replaceInboxOrder(inboxThreadIds);
      ctx.bb.rpc.experimental_invalidate([INBOX_ORDER_TAG]);
      return { inboxThreadIds: readInboxOrder() };
    },
    async evaluateAutoSettle() {
      return { changedThreadIds: await evaluatePolicies() };
    },
  } satisfies Pick<
    ServerHandlers,
    | "getOpenPorts"
    | "getThreadPorts"
    | "getThreadPullRequests"
    | "closeThreadPorts"
    | "stopWorkspacePort"
    | "getThreadExecutionDetails"
    | "setThreadParent"
    | "deleteThread"
    | "regenerateTitle"
    | "getSidebarSettings"
    | "updateSidebarSettings"
    | "listLifecycle"
    | "pin"
    | "park"
    | "resume"
    | "snooze"
    | "unsnooze"
    | "acknowledgeReturn"
    | "acknowledgeWake"
    | "listInboxOrder"
    | "reorderInbox"
    | "evaluateAutoSettle"
  >;

  return {
    ...cleanup.handlers,
    ...modules.settle.handlers,
    ...modules.colors.handlers,
    ...modules.icons.handlers,
    ...modules.projects.handlers,
    ...handlers,
  } satisfies Omit<
    ServerHandlers,
    "getThreadLimits" | "scheduleLimitContinue" | "cancelLimitContinue" | "listSideChats" | "releaseRuntimes"
  >;
}
