import { useEffect, useRef, useState, type RefObject } from "react";
import { Icon } from "./components/Icon";
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from "./components/Popover";
import { BROWSER_EVENTS } from "./lib/browser-events";
import { releaseChanges, releaseVersion } from "./lib/release-notes";
import { STORAGE_KEYS } from "./lib/storage-keys";
import { usePersistedPreference, type PreferenceCodec } from "./lib/use-persisted-preference";
import { cn } from "./lib/utils";
import { SettingRow } from "./settings-ui";

const seenCodec: PreferenceCodec<string | null> = {
  fallback: () => null,
  decode: (value) => (value && /^\d+\.\d+\.\d+$/.test(value) ? value : null),
  encode: (value) => value ?? "",
  subscribe(listener) {
    window.addEventListener("storage", listener);
    window.addEventListener(BROWSER_EVENTS.whatsNewChanged, listener);
    return () => {
      window.removeEventListener("storage", listener);
      window.removeEventListener(BROWSER_EVENTS.whatsNewChanged, listener);
    };
  },
  notify: () => window.dispatchEvent(new Event(BROWSER_EVENTS.whatsNewChanged)),
};

// Notes only use stable major.minor.patch tags. Never replay an older release on rollback.
function hasUpdate(seen: string | null) {
  return seen !== null && seen !== releaseVersion && releaseVersion.localeCompare(seen, "en", { numeric: true }) > 0;
}

const accent = "text-[color:var(--bb-sidebar-release)]";
const iconColors = [accent, "text-[color:var(--bb-sidebar-tone-working)]", "text-[color:var(--bb-sidebar-tone-draft)]"];
const closeClass =
  "flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-state-hover hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring";
const count = `${releaseChanges.length} ${releaseChanges.length === 1 ? "change" : "changes"}`;

function ReleaseNotes({ close }: { close: () => void }) {
  return (
    <>
      <div className="flex shrink-0 items-center gap-2 px-3 pt-2 pb-1 text-xs font-semibold">
        <Icon name="Megaphone" className={cn("size-4", accent)} aria-hidden />
        What’s new
        <span className="font-normal text-muted-foreground">v{releaseVersion}</span>
        <button
          type="button"
          aria-label="Close release notes"
          className={cn("ml-auto -mr-1", closeClass)}
          onClick={close}
        >
          <Icon name="Close" className="size-3.5" aria-hidden />
        </button>
      </div>
      <ul className="min-h-0 overflow-y-auto overscroll-contain px-3 text-xs">
        {releaseChanges.map(({ icon, title, description }, index) => (
          <li key={title} className="flex gap-2.5 border-t border-border py-3 first:border-0 first:pt-1.5">
            <span
              className={cn(
                "flex size-6 shrink-0 items-center justify-center rounded-md bg-current/10",
                iconColors[index % iconColors.length],
              )}
            >
              <Icon name={icon} className="size-3.5" aria-hidden />
            </span>
            <div>
              <h3 className="font-semibold">{title}</h3>
              <p className="mt-1 leading-relaxed text-muted-foreground">{description}</p>
            </div>
          </li>
        ))}
      </ul>
      <div className="flex shrink-0 items-center justify-between gap-2 border-t border-border px-3 py-2 text-xs">
        <a
          href={`https://github.com/yusuf8834/bb-sidebar/releases/tag/v${releaseVersion}`}
          target="_blank"
          rel="noreferrer"
          className={cn("inline-flex items-center gap-1 hover:underline", accent)}
        >
          GitHub release <Icon name="ExternalLink" className="size-3.5" aria-hidden />
        </a>
        <button
          type="button"
          className="rounded-md bg-foreground px-3 py-1.5 font-medium text-background hover:opacity-90"
          onClick={close}
        >
          Got it
        </button>
      </div>
    </>
  );
}

type WhatsNewProps =
  | { placement: "settings" }
  | { placement: "inbox"; scopeTrigger: RefObject<HTMLButtonElement | null> };

export function WhatsNew(props: WhatsNewProps) {
  const [seen, setSeen] = usePersistedPreference(STORAGE_KEYS.whatsNew.key, seenCodec);
  const [open, setOpen] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const outside = useRef(false);

  // New devices and the first rollout start quietly. Settings always offers the notes.
  useEffect(() => {
    if (seen === null) setSeen((current) => current ?? releaseVersion);
  }, [seen, setSeen]);

  const acknowledge = () => {
    setDismissed(true);
    if (hasUpdate(seen)) setSeen((current) => (hasUpdate(current) ? releaseVersion : current));
  };

  // Keep the trigger mounted until close, even if another window marks the notes seen.
  if (props.placement === "inbox" && !open && (dismissed || !hasUpdate(seen))) return null;

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) {
          outside.current = false;
          acknowledge();
        }
        setOpen(next);
      }}
    >
      {props.placement === "settings" ? (
        <SettingRow
          title="Release notes"
          description={`BB Sidebar v${releaseVersion} · ${count}`}
          control={
            <PopoverTrigger asChild>
              <button
                type="button"
                className="inline-flex items-center gap-2 rounded-md border border-border px-3 py-1.5 text-xs font-medium hover:bg-state-hover"
              >
                <Icon name="Megaphone" className={cn("size-4", accent)} aria-hidden />
                What’s new
              </button>
            </PopoverTrigger>
          }
        />
      ) : (
        <div
          className={cn(
            "relative mt-1 flex items-center rounded-md border border-current/20 bg-current/5 px-0.5 text-xs",
            accent,
            open && "invisible",
          )}
        >
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label={`What’s new v${releaseVersion}, ${count}`}
              className="flex min-h-8 min-w-0 flex-1 items-center gap-1.5 rounded-md px-1.5 font-medium hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-ring"
            >
              <Icon name="Megaphone" className="size-3.5 shrink-0" aria-hidden />
              What’s new
              <span className="truncate font-normal text-muted-foreground">v{releaseVersion}</span>
              <span className="ml-auto whitespace-nowrap rounded bg-current/10 px-1.5 py-0.5 text-2xs">{count}</span>
            </button>
          </PopoverTrigger>
          <button
            type="button"
            aria-label="Dismiss this update"
            className={closeClass}
            onClick={() => {
              acknowledge();
              setOpen(false);
              props.scopeTrigger.current?.focus();
            }}
          >
            <Icon name="Close" className="size-3.5" aria-hidden />
          </button>
          {/* Place the anchor after Radix registers its default trigger, at the top of the row. */}
          <PopoverAnchor aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-px" />
        </div>
      )}
      <PopoverContent
        aria-label={`What’s new in BB Sidebar v${releaseVersion}`}
        align={props.placement === "settings" ? "end" : "start"}
        sideOffset={props.placement === "inbox" ? 0 : 4}
        collisionPadding={8}
        className={cn(
          "flex max-h-[var(--radix-popover-content-available-height)] max-w-[calc(100vw-1rem)] flex-col rounded-lg border-border p-0 shadow-lg",
          props.placement === "settings" ? "w-80" : "w-[var(--radix-popover-trigger-width)]",
        )}
        onInteractOutside={() => {
          outside.current = true;
        }}
        onCloseAutoFocus={(event) => {
          if (props.placement === "inbox" && !outside.current) {
            event.preventDefault();
            props.scopeTrigger.current?.focus();
          }
        }}
      >
        <ReleaseNotes close={() => setOpen(false)} />
      </PopoverContent>
    </Popover>
  );
}
