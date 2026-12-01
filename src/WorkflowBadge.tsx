import { useActiveWorkflowRun } from "./bb-sdk";
import { Icon } from "./components/Icon";

export function WorkflowBadge({ threadId }: { threadId: string }) {
  const run = useActiveWorkflowRun(threadId);
  return (
    <span
      aria-live="polite"
      aria-atomic="true"
      className={
        run
          ? "inline-flex min-w-0 max-w-24 items-center gap-0.5 rounded bg-muted px-1 text-2xs font-medium text-[color:var(--bb-sidebar-tone-working)]"
          : "sr-only"
      }
    >
      {run ? (
        <>
          <span className="sr-only">{`Workflow ${run.status}${run.phase ? ` · ${run.phase}` : ""}`}</span>
          <Icon name="Workflow" aria-hidden className="size-3 shrink-0" />
          {run.phase ? (
            <span aria-hidden className="min-w-0 truncate">
              {run.phase}
            </span>
          ) : null}
        </>
      ) : null}
    </span>
  );
}
