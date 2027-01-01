import { useProviders, useSidebarThreadSplit, useSidebarThreads, type ActiveWorkflowRun } from "./bb-sdk";
import { useInboxChildrenByParent } from "./InboxContext";
import { useDragReparent } from "./DragReparentContext";
import { useCallback, useEffect, useId, useRef, useState, type ReactElement } from "react";
import { useRpc, useRealtime, type PluginSidebarThread } from "@get-bb/plugin-sdk/app";
import type { bbSidebarRpcContract } from "./contract";
import { PROJECT_ICONS_CHANNEL } from "./realtime-channels";
import { ThreadHoverCard } from "./components/ThreadHoverCard";
import { threadDisplayTitle } from "./inbox";
import { Icon, type IconName } from "./components/Icon";
import { ProviderGlyph } from "./ProviderGlyph";
import { StatusGlyph } from "./StatusGlyph";
import { retryingStatus, useStatusLimit, useThreadRowStatus, useThreadWithDraft } from "./StatusSlot";
import { StillThreadStatusGlyph } from "./StillThreadStatusGlyph";
import { ProjectFavicon } from "./ProjectFavicon";
import { MachineIcon } from "./MachineIcon";
import { projectIconUrl } from "./project-icons";
import { OpenPortDetails, useLookUpOpenPorts } from "./OpenPorts";
import { ThreadPullRequestDetails } from "./ThreadPullRequests";
import { compareChildThreads, useChildThreadDisplay } from "./ChildThreadDisplay";
import { cn } from "./lib/utils";
import { useLimitActions, useThreadLimit, useThreadRetry } from "./RateLimits";
import { isDismissedLimit, limitDescription, limitStatus, limitTime, retryLabel } from "./rate-limit-labels";

export function ThreadDetailsTooltip({
  thread,
  disabled,
  isOpen = false,
  workflow,
  workflowDescriptionId,
  children,
}: {
  thread: PluginSidebarThread;
  disabled: boolean;
  /** The thread is open in bb. That also looks it up: touch screens never open the card. */
  isOpen?: boolean;
  workflow?: ActiveWorkflowRun | null;
  workflowDescriptionId?: string;
  children: ReactElement;
}) {
  const { providers } = useProviders();
  const provider = providers.find((entry) => entry.id === thread.providerId);
  const { projects, threads } = useSidebarThreads();
  const { call } = useRpc<typeof bbSidebarRpcContract>();
  const [iconRevision, setIconRevision] = useState(0);
  useRealtime(PROJECT_ICONS_CHANNEL, () => {
    setIconRevision((revision) => revision + 1);
  });
  const [open, setOpen] = useState(false);
  const [subthreadsExpanded, setSubthreadsExpanded] = useState(false);
  const subthreadsId = useId();
  const [execution, setExecution] = useState<{
    model: string;
    modelDisplayName?: string;
    reasoningLabel?: string;
    reasoningLevel: string;
  }>({ model: "Loading…", reasoningLevel: "" });
  const dragReparent = useDragReparent();
  const visible = open && !disabled && !dragReparent?.isAnyDragActive;
  const modelLabel = execution.modelDisplayName || execution.model;
  // Labels come from bb: the model's catalog entry, then the provider's levels.
  const effortLabel =
    execution.reasoningLabel ||
    provider?.reasoningLevels?.find((level) => level.id === execution.reasoningLevel)?.label ||
    execution.reasoningLevel;
  const modelIncludesReasoning = [execution.reasoningLevel, effortLabel].some(
    (label) =>
      label &&
      (modelLabel.toLowerCase().endsWith(` ${label.toLowerCase()}`) ||
        modelLabel.toLowerCase().endsWith(` (${label.toLowerCase()})`)),
  );
  const reasoningLabel = modelIncludesReasoning ? "" : effortLabel;
  const executionLabel = [modelLabel, reasoningLabel].filter(Boolean).join(" ");

  useEffect(() => {
    setSubthreadsExpanded(false);
    if (!visible) return;
    let cancelled = false;
    setExecution({ model: "Loading…", reasoningLevel: "" });
    void call("getThreadExecutionDetails", { threadId: thread.id }).then(
      (details) => {
        if (!cancelled) {
          setExecution(details ?? { model: "Not set", reasoningLevel: "" });
        }
      },
      () => {
        if (!cancelled) setExecution({ model: "Unavailable", reasoningLevel: "" });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [call, thread.id, visible]);

  // A settled thread is skipped by the recurring lookups, so looking at it
  // asks once. Keyed on the open state alone: a context update mid-open must
  // not ask again. Live threads make this a no-op.
  const lookUpLimit = useLimitActions()?.lookUp;
  const lookUpPorts = useLookUpOpenPorts();
  const lookUps = useRef({ lookUpLimit, lookUpPorts, environmentId: thread.environment?.id });
  lookUps.current = { lookUpLimit, lookUpPorts, environmentId: thread.environment?.id };
  const lookUp = useCallback(
    (looking: boolean) => {
      if (!looking) return;
      lookUps.current.lookUpLimit?.(thread.id);
      lookUps.current.lookUpPorts(lookUps.current.environmentId ?? undefined);
    },
    [thread.id],
  );
  // Each trigger on its own: hovering the open thread still asks again once
  // the last answer is older than 30s.
  useEffect(() => lookUp(visible), [lookUp, visible]);
  useEffect(() => lookUp(isOpen), [lookUp, isOpen]);

  const { sort: childSort } = useChildThreadDisplay();
  const status = useCardStatus(thread);
  const rowStatus = useThreadRowStatus(thread);
  const threadLimit = useThreadLimit(thread);
  const limit = isDismissedLimit(threadLimit) ? null : threadLimit;
  const project = projects.find((entry) => entry.id === thread.projectId);
  const isWorktree = thread.environment?.isWorktree === true;
  const inboxChildren = useInboxChildrenByParent();
  const subthreads = !visible
    ? []
    : inboxChildren
      ? (inboxChildren.get(thread.id) ?? [])
      : threads
          .filter((child) => !child.isArchived && child.parentThreadId === thread.id && child.id !== thread.id)
          .sort(compareChildThreads(childSort));
  const label = (
    <div className="flex flex-col gap-2">
      <div className="line-clamp-2 break-words text-xs font-semibold leading-4 text-popover-foreground">
        {threadDisplayTitle(thread)}
      </div>
      <div className="flex flex-col gap-1.5 text-xs leading-4 text-muted-foreground">
        {project ? (
          <div className="flex items-center gap-2">
            <ProjectFavicon src={projectIconUrl(project.id, iconRevision)} name={project.name} />
            <span className="truncate">
              <span className="sr-only">Project: </span>
              {project.name}
            </span>
          </div>
        ) : null}
        {thread.host ? (
          <div className="flex items-center gap-2">
            <MachineIcon icon={thread.host.experimental_icon} className="size-3.5 shrink-0" aria-hidden />
            <span className="truncate" title={thread.host.name}>
              <span className="sr-only">Machine: </span>
              {thread.host.name}
            </span>
          </div>
        ) : null}
        {thread.environment?.branchName ? (
          <DetailRow
            icon={isWorktree ? "FolderGit" : "GitBranch"}
            label={isWorktree ? "Worktree branch" : "Branch"}
            value={thread.environment.branchName}
          />
        ) : null}
        <div className="flex items-center gap-2">
          <span className="relative flex size-3.5 shrink-0 items-center justify-center">
            <ProviderGlyph
              providerId={thread.providerId}
              provider={provider ?? null}
              threadId={thread.id}
              className="bb-sidebar-moving-mark size-3.5 [&_span]:size-3.5"
            />
            {status.indicator !== "none" ? (
              <span className="absolute -bottom-1 -right-1 rounded-full bg-popover">
                <StatusGlyph indicator={status.indicator} label={status.label} className="size-2.5" />
              </span>
            ) : null}
          </span>
          <span className="min-w-0 flex-1 truncate" title={executionLabel}>
            <span className="sr-only">Model: </span>
            {modelLabel}
            {reasoningLabel ? (
              <>
                {" "}
                <span className="sr-only">Reasoning: </span>
                {reasoningLabel}
              </>
            ) : null}
          </span>
        </div>
        <span className="sr-only">Status: {status.label}</span>
        {limit ? <DetailRow icon="Clock" label="Provider limit" value={limitDescription(limit)} /> : null}
        {!limit && status.retryAt !== undefined ? (
          // The row only has room for "Retrying"; the card says when.
          <DetailRow
            icon="Clock"
            label="Retry"
            value={
              status.retryAt === null
                ? "bb retries this turn soon"
                : `bb retries this turn at ${limitTime(status.retryAt, null)}`
            }
          />
        ) : null}
        {rowStatus ? (
          // Another plugin's row status, spelled out: the row only has room for its glyph.
          <div className="flex items-center gap-2">
            <span className="flex size-3.5 shrink-0 items-center justify-center">
              <StillThreadStatusGlyph indicator="none" rowStatus={rowStatus} size="compact" />
            </span>
            <span className="min-w-0 flex-1 truncate">{rowStatus.label}</span>
          </div>
        ) : null}
        {subthreads.length > 0 ? (
          <div className="flex min-w-0 flex-col gap-1.5">
            <button
              type="button"
              aria-expanded={subthreadsExpanded}
              aria-controls={subthreadsExpanded ? subthreadsId : undefined}
              onClick={(event) => {
                event.stopPropagation();
                setSubthreadsExpanded((expanded) => !expanded);
              }}
              className="pointer-events-auto flex items-center gap-2 rounded-sm text-left hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            >
              <Icon name="Workflow" className="size-3.5 shrink-0" aria-hidden />
              <span>Subthreads ({subthreads.length})</span>
              <Icon
                name={subthreadsExpanded ? "ChevronUp" : "ChevronDown"}
                className="ml-auto size-3 shrink-0"
                aria-hidden
              />
            </button>
            {subthreadsExpanded ? (
              <ul
                id={subthreadsId}
                aria-label="Subthreads"
                className="pointer-events-auto flex max-h-[min(12rem,30dvh)] flex-col gap-1.5 overflow-y-auto"
              >
                {subthreads.map((child) => (
                  <li key={child.id} className="min-w-0 pl-5">
                    <SubthreadRow thread={child} onOpen={() => setOpen(false)} />
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
        <ThreadPullRequestDetails thread={thread} />
        <OpenPortDetails thread={thread} />
      </div>
    </div>
  );

  return (
    <ThreadHoverCard
      content={label}
      descriptionId={workflowDescriptionId}
      footer={
        workflow ? (
          <div className="mt-1.5 flex items-start gap-2 text-xs leading-4 text-popover-foreground">
            <Icon name="Workflow" className="mt-px size-3.5 shrink-0" aria-hidden />
            <span className="min-w-0 break-words">
              {`Workflow ${workflow.status}${workflow.phase ? ` · ${workflow.phase}` : ""}`}
            </span>
          </div>
        ) : null
      }
      open={visible}
      onOpenChange={setOpen}
    >
      {children}
    </ThreadHoverCard>
  );
}

/** The status of the card and of each subthread, worded once so its glyph and its text agree. */
function useCardStatus(thread: PluginSidebarThread) {
  const shown = useThreadWithDraft(thread);
  const limit = useStatusLimit(thread);
  const retry = useThreadRetry(thread);
  if (thread.hasPendingInteraction) return { label: "Needs you", indicator: "waiting-for-input" } as const;
  // While bb waits to resend a failed turn, its queued glyph stands in for the failure's, limit or not.
  const indicator = retryingStatus(shown, retry) ? "queued-waiting" : shown.indicator;
  if (limit && !isDismissedLimit(limit)) return { label: limitStatus(limit), indicator };
  if (indicator === "queued-waiting" && retry)
    return { label: retryLabel(retry, null), indicator, retryAt: retry.sendAt };
  return { label: shown.indicatorLabel ?? "Idle", indicator };
}

/** bb's link routing opens the subthread; `onOpen` only closes the card. */
function SubthreadRow({ thread, onOpen }: { thread: PluginSidebarThread; onOpen: () => void }) {
  const { splitProps } = useSidebarThreadSplit(thread.id);
  const { providers } = useProviders();
  const provider = providers.find((entry) => entry.id === thread.providerId);
  const status = useCardStatus(thread);
  return (
    <a
      href={thread.href}
      aria-label={`Open subthread: ${threadDisplayTitle(thread)}`}
      draggable={false}
      onPointerDown={splitProps.onPointerDown}
      onClick={onOpen}
      className={cn(
        "flex w-full min-w-0 items-start gap-2 rounded-sm text-left hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
        splitProps.onPointerDown ? "cursor-grab active:cursor-grabbing" : "cursor-pointer",
      )}
    >
      <ProviderGlyph
        providerId={thread.providerId}
        provider={provider ?? null}
        threadId={thread.id}
        className="mt-px size-3.5 shrink-0 [&_span]:size-3.5"
      />
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 break-words">{threadDisplayTitle(thread)}</span>
        <span className="flex items-center gap-1 text-[11px] leading-4 text-muted-foreground">
          <span className="truncate">
            {provider?.displayName ?? thread.providerId} · {status.label}
          </span>
          <StatusGlyph indicator={status.indicator} label={null} className="size-2.5" />
        </span>
      </span>
    </a>
  );
}

function DetailRow({ icon, label, value }: { icon: IconName; label: string; value: string }) {
  return (
    <div className="flex items-center gap-2">
      <Icon name={icon} className="size-3.5 shrink-0" aria-hidden />
      <span className="truncate" title={value}>
        <span className="sr-only">{label}: </span>
        {value}
      </span>
    </div>
  );
}
