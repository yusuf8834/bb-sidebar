import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { Icon } from "./components/Icon";
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from "./components/Popover";
import { filterProjectsByName } from "./inbox";
import { cn } from "./lib/utils";
import { topicName, topicOptions } from "./topics";
import type { TopicsState } from "./useTopics";

const ALL_TOPICS_LABEL = "All topics";
const ALL_TOPICS = "__all__";
const GRID_ID = "bb-sidebar-topic-scope-grid";
const HINT_ID = `${GRID_ID}-hint`;
const rowId = (index: number) => `${GRID_ID}-row-${index}`;

interface ScopeOption {
  key: string;
  name: string;
  count: number;
}

/** Focusing the filter field raises the on-screen keyboard on touch devices. */
function hasCoarsePointer(): boolean {
  return window.matchMedia?.("(pointer: coarse)").matches === true;
}

/**
 * Topic scope picker under the project filter. It works like the project
 * picker: pick one or more topics, or "All topics". Each topic shows how many
 * rows it has in the current project scope.
 */
export function TopicScopeSelect({ topics, counts }: { topics: TopicsState; counts: ReadonlyMap<string, number> }) {
  const { scope, setScope, toggleScope } = topics;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const queryRef = useRef<HTMLInputElement>(null);

  const total = useMemo(() => [...counts.values()].reduce((sum, count) => sum + count, 0), [counts]);
  const options = useMemo<ScopeOption[]>(
    () => [{ key: ALL_TOPICS, name: ALL_TOPICS_LABEL, count: total }, ...topicOptions(topics.topics, counts)],
    [counts, topics.topics, total],
  );
  const matches = useMemo(() => filterProjectsByName(options, query), [options, query]);
  const scopeNames = scope.map((key) => topicName(key, topics.topics));
  const scopeLabel = scope.length === 0 ? ALL_TOPICS_LABEL : scopeNames.join(" + ");
  const selected = (key: string) => (key === ALL_TOPICS ? scope.length === 0 : scope.includes(key));
  const highlighted = matches.length === 0 ? -1 : Math.min(activeIndex, matches.length - 1);

  useEffect(() => {
    if (!open || highlighted < 0) return;
    listRef.current?.querySelector(`[data-scope-option="${highlighted}"]`)?.scrollIntoView({ block: "nearest" });
  }, [highlighted, open]);

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    setQuery("");
    if (nextOpen) {
      const current = options.findIndex((option) => selected(option.key));
      setActiveIndex(current < 0 ? 0 : current);
    }
  };

  const reset = () => setScope([]);
  const select = (key: string) => {
    if (key === ALL_TOPICS) reset();
    else toggleScope(key);
    if (!hasCoarsePointer()) queryRef.current?.focus();
  };

  const handleTriggerKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (open) return;
    if (["Enter", " ", "ArrowDown", "ArrowUp"].includes(event.key)) {
      event.preventDefault();
      handleOpenChange(true);
    }
  };

  const handleQueryKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (matches.length === 0) return;
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActiveIndex((highlighted + step + matches.length) % matches.length);
      return;
    }
    if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      setActiveIndex(event.key === "Home" ? 0 : matches.length - 1);
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      const option = matches[highlighted];
      if (option) select(option.key);
    }
  };

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverAnchor asChild>
        <div className="relative flex items-center">
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-haspopup="grid"
              aria-expanded={open}
              aria-label={`Topic scope: ${scopeLabel}`}
              title={scopeLabel}
              onKeyDown={handleTriggerKeyDown}
              className="flex min-h-7 min-w-0 flex-1 items-center justify-between gap-1 rounded-md px-1.5 py-1 text-xs font-medium text-muted-foreground outline-none transition-colors duration-150 hover:bg-sidebar-accent hover:duration-0"
            >
              <span className="flex min-w-0 flex-1 items-center gap-1.5 text-left">
                <Icon name="Tag" className="size-3 shrink-0" aria-hidden />
                <span className="min-w-0 whitespace-normal [overflow-wrap:anywhere]">{scopeLabel}</span>
              </span>
              <span className="flex shrink-0 items-center gap-1.5">
                {/* Reserve width only; the reset button must not increase the header height. */}
                {scope.length > 0 ? <span aria-hidden className="w-6" /> : null}
                <Icon name="ChevronDown" className="size-4 shrink-0 opacity-50" />
              </span>
            </button>
          </PopoverTrigger>
          {scope.length > 0 ? (
            <button
              type="button"
              aria-label="Reset topic filter"
              title="Reset topic filter"
              onClick={reset}
              className="absolute right-7 top-1/2 flex size-6 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-sidebar-accent hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
            >
              <Icon name="ArrowTurnBackward" className="size-3.5" aria-hidden />
            </button>
          ) : null}
        </div>
      </PopoverAnchor>
      <PopoverContent
        className="w-[var(--radix-popover-trigger-width)] min-w-48 p-0"
        onOpenAutoFocus={(event) => {
          if (hasCoarsePointer()) event.preventDefault();
        }}
      >
        <div className="flex items-center gap-1.5 border-b border-border px-2">
          <Icon name="Search" className="size-3 shrink-0 opacity-50" aria-hidden="true" />
          <input
            ref={queryRef}
            role="combobox"
            aria-haspopup="grid"
            aria-label="Filter topics"
            aria-expanded
            aria-autocomplete="list"
            aria-controls={GRID_ID}
            aria-describedby={HINT_ID}
            aria-activedescendant={highlighted < 0 ? undefined : rowId(highlighted)}
            value={query}
            placeholder="Filter topics"
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={handleQueryKeyDown}
            className="h-8 w-full bg-transparent text-xs text-foreground outline-none placeholder:text-muted-foreground"
          />
        </div>
        <p id={HINT_ID} className="px-3 pb-1 pt-2 text-xs text-muted-foreground">
          Select one or more topics
        </p>
        <div
          ref={listRef}
          id={GRID_ID}
          role="grid"
          aria-label="Topics"
          aria-multiselectable="true"
          className="max-h-72 overflow-y-auto p-1"
        >
          {matches.length === 0 ? (
            <p className="px-2 py-3 text-center text-xs text-muted-foreground">No topics found</p>
          ) : (
            matches.map((option, index) => (
              <div
                key={option.key}
                id={rowId(index)}
                data-scope-option={index}
                role="row"
                aria-label={option.name}
                aria-selected={selected(option.key)}
                onPointerMove={() => setActiveIndex(index)}
                onClick={() => select(option.key)}
                className={cn(
                  "flex w-full cursor-default select-none items-center rounded-sm px-2 text-xs outline-none",
                  index === highlighted && "bg-state-hover text-foreground",
                  option.count === 0 && !selected(option.key) && "text-muted-foreground",
                )}
              >
                <div role="gridcell" className="flex min-w-0 flex-1 items-center gap-1.5 py-1.5">
                  <span className="truncate">{option.name}</span>
                </div>
                <div role="gridcell" className="ml-1 flex shrink-0 items-center gap-2">
                  <span className="text-2xs tabular-nums text-muted-foreground/60">{option.count}</span>
                  <span aria-hidden="true" className="flex size-3.5 shrink-0 items-center justify-center">
                    {selected(option.key) || index === highlighted ? (
                      <Icon
                        name="Check"
                        className={cn("size-4", !selected(option.key) && "text-muted-foreground/40")}
                      />
                    ) : null}
                  </span>
                </div>
              </div>
            ))
          )}
        </div>
        <div className="flex items-center justify-between gap-2 border-t border-border px-2 py-1.5">
          <span role="status" className="px-1 text-xs text-muted-foreground">
            {scope.length === 0
              ? ALL_TOPICS_LABEL
              : `${scope.length} ${scope.length === 1 ? "topic" : "topics"} selected`}
          </span>
          <div className="flex shrink-0 items-center gap-1">
            {scope.length > 0 ? (
              <button
                type="button"
                aria-label="Reset to all topics"
                onClick={() => select(ALL_TOPICS)}
                className="rounded-sm px-1 py-0.5 text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              >
                Reset
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => handleOpenChange(false)}
              className="rounded-sm px-1 py-0.5 text-xs font-medium hover:bg-state-hover focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            >
              Done
            </button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
