import type { ComponentProps, CSSProperties, ReactNode } from "react";
import type { PluginSidebarThread } from "@get-bb/plugin-sdk/app";
import { InlineThreadTitle } from "./InlineThreadTitle";
import { useInboxEnvironment } from "./InboxContext";
import { ProjectFavicon, ProjectStripe } from "./ProjectFavicon";
import { ThreadDetailsTooltip } from "./ThreadDetailsTooltip";
import { cn } from "./lib/utils";
import { DRAG_LIFT_CLASS } from "./drag-preview";
import type { useThreadWorkflow } from "./WorkflowBadge";

export function CompactRow({
  thread,
  tone,
  showProject = true,
  projectIconOnly = false,
  projectName,
  projectIconUrl,
  projectColor,
  label,
  workflowCard,
  isActive,
  isSplitOpen = false,
  isDragging = false,
  nestProps,
  isDraggingSource = false,
  isRenaming,
  onRenamingChange,
  onOpen,
  linkProps,
  trailing,
}: {
  thread: PluginSidebarThread;
  tone: "normal" | "muted";
  showProject?: boolean;
  projectIconOnly?: boolean;
  projectName: string | null;
  projectIconUrl: string;
  projectColor?: CSSProperties;
  label: string;
  /** The thread's active workflow, for the hover card. The caller draws its icon in `trailing`. */
  workflowCard?: ReturnType<typeof useThreadWorkflow>["card"];
  isActive: boolean;
  isSplitOpen?: boolean;
  isDragging?: boolean;
  nestProps?: { "data-nest-drop-target"?: string };
  isDraggingSource?: boolean;
  isRenaming: boolean;
  onRenamingChange: (editing: boolean) => void;
  /** Runs on a click that bb's link routing opens; it does not navigate. */
  onOpen: () => void;
  linkProps?: Pick<
    ComponentProps<"a">,
    "draggable" | "aria-keyshortcuts" | "onPointerDown" | "onKeyDown" | "className"
  >;
  trailing: ReactNode;
}) {
  const muted = tone === "muted";
  const { twoLineCompactRows: twoLines } = useInboxEnvironment();
  const project = showProject && projectName && !isRenaming ? projectName : null;
  const projectLabel = project ? (
    <span
      style={projectColor}
      className={
        projectIconOnly
          ? "sr-only"
          : cn(
              "truncate",
              twoLines ? "min-w-0 flex-1" : "bb-sidebar-compact-project-label max-w-[40%] shrink",
              projectColor
                ? "bb-sidebar-project-name"
                : !muted || isActive
                  ? "text-muted-foreground/70"
                  : "text-muted-foreground/50 group-hover/slim:text-muted-foreground/70",
            )
      }
    >
      {project}
    </span>
  ) : null;
  return (
    <div
      data-parent-card=""
      data-active={isActive ? "true" : undefined}
      {...nestProps}
      className={cn(
        "relative items-center rounded-md px-2.5 text-xs transition-colors duration-150 ease-out motion-reduce:transition-none",
        muted ? "group/slim" : "group/card",
        twoLines ? "grid h-14 grid-cols-1 grid-rows-2 py-1" : "flex h-8 gap-2",
        isActive ? "bg-sidebar-accent" : "hover:bg-sidebar-accent/60",
        !isActive && isSplitOpen && "bg-sidebar-accent/30",
        (isDragging || isDraggingSource) && ["relative z-20", DRAG_LIFT_CLASS],
      )}
    >
      {showProject && projectName ? <ProjectStripe projectId={thread.projectId} view="collapsed" /> : null}
      <ThreadDetailsTooltip thread={thread} disabled={isRenaming || isDragging} isOpen={isActive} {...workflowCard}>
        <a
          // Both attributes, or bb's nine thread shortcuts stop finding rows.
          data-sidebar-thread-shortcut-target=""
          data-sidebar-thread-id={thread.id}
          // bb routes a plain click in place and a Cmd/Ctrl-click to a split.
          href={thread.href}
          aria-label={label}
          aria-current={isActive ? "page" : undefined}
          {...linkProps}
          onClick={(event) => {
            if (isRenaming || event.detail > 1) {
              event.preventDefault();
              return;
            }
            onOpen();
          }}
          onDoubleClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            onRenamingChange(true);
          }}
          className={linkProps?.className ?? "absolute inset-0 cursor-pointer rounded-md"}
        />
      </ThreadDetailsTooltip>
      <span
        data-settle-fade=""
        className={cn(
          "pointer-events-none relative flex min-w-0 flex-1 items-center gap-1",
          twoLines && "gap-1.5 text-sm",
          !twoLines && workflowCard?.workflow && "bb-sidebar-compact-workflow-title",
          isRenaming && "pointer-events-auto",
          muted && (isActive ? "text-foreground" : "text-muted-foreground/70"),
          muted && "group-hover/slim:text-foreground",
        )}
      >
        {project ? (
          <>
            <ProjectFavicon
              projectId={thread.projectId}
              src={projectIconUrl}
              name={project}
              className={twoLines ? "size-4" : "size-3"}
            />
            {!twoLines && projectLabel}
            {!twoLines && !projectIconOnly ? (
              <span
                aria-hidden="true"
                className={cn(
                  "bb-sidebar-compact-project-label shrink-0 text-sm leading-none",
                  !muted || isActive
                    ? "text-muted-foreground/60"
                    : "text-muted-foreground/45 group-hover/slim:text-muted-foreground/60",
                )}
              >
                ·
              </span>
            ) : null}
          </>
        ) : null}
        <InlineThreadTitle
          thread={thread}
          editing={isRenaming}
          onEditingChange={onRenamingChange}
          className={
            muted
              ? cn(
                  "min-w-0 flex-1 truncate",
                  isActive ? "text-foreground" : "text-foreground/80 group-hover/slim:text-foreground",
                )
              : cn("min-w-0 flex-1 truncate text-foreground", thread.isUnread && "font-medium")
          }
        />
      </span>
      {twoLines ? (
        <span className="pointer-events-none relative flex min-w-0 items-center justify-end gap-2 [@media(hover:none)]:[&_[data-limit-control]>[role=status]]:sr-only">
          {projectLabel}
          {trailing}
        </span>
      ) : (
        trailing
      )}
    </div>
  );
}
