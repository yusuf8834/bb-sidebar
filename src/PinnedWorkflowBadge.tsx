import { usePinnedWorkflowRun } from "./bb-sdk";
import { Icon } from "./components/Icon";

export function PinnedWorkflowBadge({ threadId, compact }: { threadId: string; compact: boolean }) {
  const run = usePinnedWorkflowRun(threadId);
  return (
    <span
      role="status"
      className={
        run
          ? "inline-flex min-w-0 max-w-36 items-center gap-0.5 rounded bg-muted px-1 text-2xs font-medium text-[color:var(--bb-sidebar-tone-working)]"
          : "sr-only"
      }
    >
      {run ? (
        <>
          <span className="sr-only">{`Workflow ${run.status}${run.phase ? ` · ${run.phase}` : ""}`}</span>
          <Icon name="Workflow" aria-hidden className="size-3 shrink-0" />
          <span aria-hidden className="shrink-0">
            {compact ? run.status : `Workflow ${run.status}`}
          </span>
          {!compact && run.phase ? (
            <span aria-hidden className="min-w-0 truncate">
              · {run.phase}
            </span>
          ) : null}
        </>
      ) : null}
    </span>
  );
}
