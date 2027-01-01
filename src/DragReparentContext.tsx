import {
  createContext,
  useContext,
  useLayoutEffect,
  useState,
  type RefObject,
  type PointerEventHandler,
  type ReactNode,
} from "react";
import type { PluginSidebarThread } from "@get-bb/plugin-sdk/app";
import { showsDragCard, type ThreadDragReparentState } from "./drag-reparent";

export interface DragReparentContextValue {
  reparentDrag: ThreadDragReparentState | null;
  liftRef: RefObject<HTMLDivElement | null>;
  expandedTarget: { id: string } | null;
  isAnyDragActive: boolean;
  isReordering: boolean;
  directPointerDown: (thread: PluginSidebarThread) => PointerEventHandler<HTMLElement> | undefined;
}

const DragReparentContext = createContext<DragReparentContextValue | null>(null);

export function DragReparentProvider({ value, children }: { value: DragReparentContextValue; children: ReactNode }) {
  return <DragReparentContext.Provider value={value}>{children}</DragReparentContext.Provider>;
}

/** Null when rendered outside the inbox (for example, standalone ChildThreadList tests). */
export function useDragReparent(): DragReparentContextValue | null {
  return useContext(DragReparentContext);
}

export function useRowDragReparent(threadId: string) {
  const ctx = useDragReparent();
  const drag = ctx?.reparentDrag ?? null;
  const source = drag?.movingId === threadId;
  const isDraggingSource = source && !ctx?.isReordering;
  const carded = source && showsDragCard(drag);
  const lifted = isDraggingSource && !carded;
  return {
    nestProps: {
      "data-nest-drop-target": drag?.targetParentId === threadId ? "true" : undefined,
      "data-drag-hidden": carded ? "" : undefined,
      "data-direct-lift": lifted ? "" : undefined,
      ref: lifted && !drag.placement ? ctx?.liftRef : undefined,
    },
    showChildPreview: carded,
    isDraggingSource,
    livePlacement: source && !!drag.placement,
    directPointerDown: ctx?.directPointerDown,
  };
}

export function useExpandedDescendantParents() {
  const target = useDragReparent()?.expandedTarget;
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  useLayoutEffect(() => {
    if (target) setExpanded((current) => new Set(current).add(target.id));
  }, [target]);
  return [expanded, setExpanded] as const;
}
