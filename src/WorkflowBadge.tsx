import { useEffect, useId, useRef, useState } from "react";
import { useActiveWorkflowRun, type ActiveWorkflowRun } from "./bb-sdk";
import { Icon } from "./components/Icon";
import "./workflow-badge.css";

function useWorkflowAnnouncement(workflow: ActiveWorkflowRun | null | undefined, title: string, enabled: boolean) {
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

/**
 * One row's read of its thread's active workflow: `badge` for `WorkflowBadge`,
 * `card` for the hover card (`ThreadDetailsTooltip`). `enabled` false reads nothing.
 */
export function useThreadWorkflow(threadId: string, title: string, enabled: boolean) {
  const workflow = useActiveWorkflowRun(threadId, enabled);
  const announcement = useWorkflowAnnouncement(workflow, title, enabled);
  return { badge: { workflow, announcement }, card: { workflow, workflowDescriptionId: announcement.describedBy } };
}

/**
 * The row's sign that a workflow is queued or running: the icon alone, drawn
 * like the open-ports plug it sits beside. The phase is in the hover card and
 * in the row's description, not in the row.
 */
export function WorkflowBadge({
  workflow,
  announcement,
}: {
  workflow: ActiveWorkflowRun | null | undefined;
  announcement: ReturnType<typeof useWorkflowAnnouncement>;
}) {
  return (
    <span
      aria-live="polite"
      aria-atomic="true"
      className={
        workflow ? "pointer-events-none relative flex shrink-0 items-center text-muted-foreground/60" : "sr-only"
      }
    >
      <span id={announcement.id} className="sr-only">
        {announcement.text}
      </span>
      {announcement.phaseId ? <span id={announcement.phaseId} hidden>{`· ${workflow?.phase}`}</span> : null}
      {workflow ? <Icon name="Workflow" aria-hidden className="size-3" /> : null}
    </span>
  );
}
