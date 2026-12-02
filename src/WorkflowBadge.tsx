import { useEffect, useId, useRef, useState } from "react";
import type { ActiveWorkflowRun } from "./bb-sdk";
import { Icon } from "./components/Icon";
import { cn } from "./lib/utils";
import "./workflow-badge.css";

export function useWorkflowAnnouncement(
  workflow: ActiveWorkflowRun | null | undefined,
  title: string,
  enabled: boolean,
) {
  const id = useId();
  const wasActive = useRef(false);
  const [finishedTitle, setFinishedTitle] = useState<string | null>(null);
  const active = !!workflow;
  const empty = workflow === null;
  useEffect(() => {
    if (enabled && empty) {
      if (wasActive.current) setFinishedTitle(title);
      else setFinishedTitle((previous) => (previous === title ? previous : null));
      wasActive.current = false;
      return;
    }
    // Keep the last confirmed state through failed or pending reads.
    if (!enabled || active) wasActive.current = enabled && active;
    setFinishedTitle(null);
  }, [enabled, empty, active, title]);
  const phase = workflow?.status === "running" ? workflow.phase : null;
  const text = workflow
    ? `Workflow ${workflow.status} for ${title}${phase ? ` · ${phase}` : ""}`
    : enabled && empty && finishedTitle === title
      ? `No active workflow for ${title}`
      : "";
  const queuedPhase = workflow?.status === "queued" ? workflow.phase : null;
  const phaseId = queuedPhase ? `${id}-phase` : undefined;
  return { id, text, phaseId, describedBy: phaseId ? `${id} ${phaseId}` : text ? id : undefined };
}

export function WorkflowBadge({
  workflow,
  announcement,
  className,
}: {
  workflow: ActiveWorkflowRun | null | undefined;
  announcement: ReturnType<typeof useWorkflowAnnouncement>;
  className?: string;
}) {
  return (
    <span
      aria-live="polite"
      aria-atomic="true"
      className={
        workflow
          ? cn(
              "inline-flex min-w-5 max-w-24 items-center gap-0.5 rounded bg-muted px-1 text-2xs font-medium text-foreground",
              className,
            )
          : "sr-only"
      }
    >
      <span id={announcement.id} className="sr-only">
        {announcement.text}
      </span>
      {announcement.phaseId ? <span id={announcement.phaseId} hidden>{`· ${workflow?.phase}`}</span> : null}
      {workflow ? (
        <Icon name="Workflow" aria-hidden className="size-3 shrink-0 text-[color:var(--bb-sidebar-tone-working)]" />
      ) : null}
      {workflow?.phase ? (
        <span aria-hidden className="min-w-0 truncate">
          {workflow.phase}
        </span>
      ) : null}
    </span>
  );
}
