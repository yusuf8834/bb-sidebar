import { useSidebarThreads } from "./bb-sdk";
import { useEffect, useMemo, useRef, useState } from "react";
import * as ContextMenu from "@radix-ui/react-context-menu";
import { useRpc, type PluginSidebarThread } from "@get-bb/plugin-sdk/app";
import { errorDetail, toast } from "./lib/toast";
import type { bbSidebarRpcContract } from "./contract";
import { Icon } from "./components/Icon";
import { usePortalScopeProps } from "./lib/portal-scope";
import { NO_TOPIC, topicKeysByThread } from "./topics";

const NEW_TOPIC = "new";
const ITEM_CLASS =
  "flex cursor-pointer items-center gap-2 rounded-md px-2 py-[0.3125rem] text-xs outline-none data-[highlighted]:bg-accent data-[disabled]:opacity-50";

/**
 * Puts the row's whole tree under a topic (a bb section), or a new one typed
 * in the search field. bb sets it on the root, so children and side chats move
 * with their parent.
 */
export function TopicMenu({ thread }: { thread: PluginSidebarThread }) {
  const { threads, sections } = useSidebarThreads();
  const rpc = useRpc<typeof bbSidebarRpcContract>();
  const portalScope = usePortalScopeProps();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [saving, setSaving] = useState(false);
  const inFlight = useRef(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    // Focus after Radix finishes moving focus into the submenu.
    const timer = window.setTimeout(() => searchRef.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [open]);
  // The row's own copy goes last, so a side chat keeps the parent the sidebar gave it.
  const current = useMemo(() => topicKeysByThread([...threads, thread]).get(thread.id), [thread, threads]);
  const all = sections ?? [];
  const typed = query.trim();
  const matches = all.filter((section) => section.name.toLocaleLowerCase().includes(typed.toLocaleLowerCase()));
  const exact = all.find((section) => section.name.toLocaleLowerCase() === typed.toLocaleLowerCase());
  const save = async (value: string) => {
    if (inFlight.current || value === current) return;
    inFlight.current = true;
    setSaving(true);
    try {
      const topic = value === NO_TOPIC ? null : value === NEW_TOPIC ? { name: typed } : { sectionId: value };
      const result = await rpc.call("setThreadTopic", { threadId: thread.id, topic });
      toast.success(result.topic ? `Moved to ${result.topic.name}` : "Topic removed");
      setOpen(false);
    } catch (error) {
      toast.error("Could not change topic", { description: errorDetail(error) });
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  };
  return (
    <ContextMenu.Sub
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        if (nextOpen) setQuery("");
      }}
    >
      <ContextMenu.SubTrigger
        disabled={saving}
        className="flex cursor-pointer items-center rounded-md px-2 py-[0.3125rem] text-xs outline-none data-[state=open]:bg-accent data-[highlighted]:bg-accent data-[disabled]:opacity-50"
      >
        Topic
        <Icon name="ChevronRight" className="ml-auto size-4 opacity-60" />
      </ContextMenu.SubTrigger>
      <ContextMenu.Portal>
        <ContextMenu.SubContent
          {...portalScope}
          ref={contentRef}
          aria-label="Choose topic"
          sideOffset={4}
          className="z-50 w-60 max-w-[calc(100vw-2rem)] rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-md"
        >
          <div className="mb-1 flex items-center gap-2 border-b border-border px-2 py-2">
            <Icon name="Tag" className="size-4 shrink-0 text-muted-foreground" />
            <input
              ref={searchRef}
              aria-label="Find or create a topic"
              placeholder="Find or create a topic…"
              value={query}
              maxLength={120}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape" || event.key === "Tab") return;
                // Keep menu typeahead and arrow-left navigation out of the input.
                event.stopPropagation();
                if (event.key === "Enter" && typed) {
                  event.preventDefault();
                  void save(exact?.id ?? (matches.length === 1 ? matches[0]!.id : NEW_TOPIC));
                } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                  event.preventDefault();
                  const items = contentRef.current?.querySelectorAll<HTMLElement>(
                    '[role="menuitemradio"]:not([data-disabled])',
                  );
                  (event.key === "ArrowDown" ? items?.[0] : items?.[items.length - 1])?.focus();
                }
              }}
              className="min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-muted-foreground"
            />
          </div>
          <ContextMenu.Label className="px-2 py-1 text-xs text-muted-foreground">
            {thread.parentThreadId ? "Sets the topic of the whole tree" : "Topic"}
          </ContextMenu.Label>
          <ContextMenu.RadioGroup
            value={current ?? NO_TOPIC}
            onValueChange={(value) => void save(value)}
            className="max-h-64 overflow-y-auto"
          >
            {typed && !exact ? (
              <ContextMenu.RadioItem value={NEW_TOPIC} disabled={saving} textValue={typed} className={ITEM_CLASS}>
                <span className="flex-1 truncate">New topic “{typed}”</span>
              </ContextMenu.RadioItem>
            ) : null}
            {typed ? null : (
              <ContextMenu.RadioItem value={NO_TOPIC} disabled={saving} textValue="No topic" className={ITEM_CLASS}>
                <span className="flex-1 truncate text-muted-foreground">No topic</span>
                <ContextMenu.ItemIndicator>
                  <Icon name="Check" className="size-4" />
                </ContextMenu.ItemIndicator>
              </ContextMenu.RadioItem>
            )}
            {matches.map((section) => (
              <ContextMenu.RadioItem
                key={section.id}
                value={section.id}
                disabled={saving}
                textValue={section.name}
                className={ITEM_CLASS}
              >
                <span className="flex-1 truncate">{section.name}</span>
                <ContextMenu.ItemIndicator>
                  <Icon name="Check" className="size-4" />
                </ContextMenu.ItemIndicator>
              </ContextMenu.RadioItem>
            ))}
          </ContextMenu.RadioGroup>
        </ContextMenu.SubContent>
      </ContextMenu.Portal>
    </ContextMenu.Sub>
  );
}
