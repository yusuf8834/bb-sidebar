import { useEffect, useRef, useState, type RefObject } from "react";
import { Icon } from "./components/Icon";
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from "./components/Popover";
import { BROWSER_EVENTS } from "./lib/browser-events";
import { releaseHistory, releaseVersion } from "./lib/release-notes";
import { readStorageRaw } from "./lib/storage-codec";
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
function isNewer(version: string, seen: string | null) {
  return seen !== null && version !== seen && version.localeCompare(seen, "en", { numeric: true }) > 0;
}

const dismissLabel = "Dismiss until the next release";
const closeClass =
  "flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-state-hover hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring";
const githubReleases = "https://github.com/yusuf8834/bb-sidebar/releases";

function ReleaseNotes({
  releases,
  close,
  closeLabel,
}: {
  releases: typeof releaseHistory;
  close: () => void;
  closeLabel: string;
}) {
  const grouped = releases.length > 1;
  return (
    <>
      <div className="flex shrink-0 items-center gap-1.5 border-b border-border px-3 py-1 text-xs font-medium">
        <Icon name="Megaphone" className="size-3.5 text-muted-foreground" aria-hidden />
        What’s new
        <span className="font-normal text-muted-foreground">
          {grouped ? `${releases.length} releases` : `v${releaseVersion}`}
        </span>
        <button
          type="button"
          aria-label={closeLabel}
          title={closeLabel}
          className={cn("ml-auto -mr-1", closeClass)}
          onClick={close}
        >
          <Icon name="Close" className="size-3.5" aria-hidden />
        </button>
      </div>
      <div className="min-h-0 space-y-4 overflow-y-auto overscroll-contain p-3 text-xs">
        {releases.map(({ version, changes }) => (
          <div key={version}>
            {grouped && (
              <h2 className="mb-2 flex items-center gap-2 text-2xs font-medium text-muted-foreground">
                v{version}
                <span className="h-px flex-1 bg-border" />
              </h2>
            )}
            <ul className="space-y-3" aria-label={grouped ? `v${version}` : undefined}>
              {changes.map(({ icon, title, description }) => (
                <li key={title} className="flex gap-2">
                  <Icon name={icon} className="mt-px size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                  <div>
                    <h3 className="font-medium">{title}</h3>
                    <p className="mt-0.5 leading-4 text-muted-foreground">{description}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="flex shrink-0 items-center justify-between gap-2 border-t border-border px-2 py-1.5 text-xs">
        <a
          href={grouped ? githubReleases : `${githubReleases}/tag/v${releaseVersion}`}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 rounded-sm px-1 py-0.5 text-muted-foreground hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
        >
          {grouped ? "GitHub releases" : "GitHub release"} <Icon name="ExternalLink" className="size-3.5" aria-hidden />
        </a>
        <button
          type="button"
          className="rounded-sm px-1 py-0.5 font-medium hover:bg-state-hover focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          onClick={close}
        >
          Done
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
  // Opening marks the batch seen. Keep that same list visible while reading,
  // even if the saved version changes here or in another window.
  const [opened, setOpened] = useState<typeof releaseHistory | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const outside = useRef(false);

  // v0.3.24 saved these even at their defaults. Check before the inbox effects
  // write them on a fresh device. Settings can mount before the inbox, too.
  const [initialVersion] = useState(() => {
    if (readStorageRaw(STORAGE_KEYS.whatsNew.key) !== null) return releaseVersion;
    const usedInbox = readStorageRaw(STORAGE_KEYS.activeSort.key) || readStorageRaw(STORAGE_KEYS.shelfExpansion.key);
    return usedInbox ? "0.3.24" : releaseVersion;
  });
  useEffect(() => {
    if (seen === null) setSeen((current) => current ?? initialVersion);
  }, [seen, setSeen, initialVersion]);

  const acknowledge = () => {
    setDismissed(true);
    if (isNewer(releaseVersion, seen)) {
      setSeen((current) => (isNewer(releaseVersion, current) ? releaseVersion : current));
    }
  };

  // Keep the trigger mounted until close, even if another window marks the notes seen.
  const open = opened !== null;
  if (props.placement === "inbox" && !open && (dismissed || !isNewer(releaseVersion, seen))) return null;

  const releases =
    opened ??
    (props.placement === "settings" ? releaseHistory : releaseHistory.filter(({ version }) => isNewer(version, seen)));
  const total = releases.reduce((sum, release) => sum + release.changes.length, 0);
  const count = `${total} ${total === 1 ? "change" : "changes"}`;

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) {
          outside.current = false;
          acknowledge();
        }
        setOpened(next ? releases : null);
      }}
    >
      {props.placement === "settings" ? (
        <SettingRow
          title="Release notes"
          description={`BB Sidebar v${releaseVersion} · ${releaseHistory.length} releases`}
          control={
            <PopoverTrigger asChild>
              <button
                type="button"
                className="inline-flex items-center gap-2 rounded-md border border-border px-3 py-1.5 text-xs font-medium hover:bg-state-hover"
              >
                <Icon name="Megaphone" className="size-3.5 text-muted-foreground" aria-hidden />
                What’s new
              </button>
            </PopoverTrigger>
          }
        />
      ) : (
        <div className={cn("relative flex items-center text-xs text-muted-foreground", open && "invisible")}>
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label={`What’s new v${releaseVersion}, ${count}`}
              className="flex min-h-7 min-w-0 flex-1 items-center gap-1.5 rounded-md px-1.5 font-medium hover:bg-sidebar-accent hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
            >
              <Icon name="Megaphone" className="size-3.5 shrink-0 opacity-70" aria-hidden />
              What’s new
              <span className="truncate text-2xs font-normal text-muted-foreground/70">v{releaseVersion}</span>
              <span className="ml-auto whitespace-nowrap text-2xs font-normal text-muted-foreground/70">{count}</span>
            </button>
          </PopoverTrigger>
          <button
            type="button"
            aria-label={dismissLabel}
            title={dismissLabel}
            className={closeClass}
            onClick={() => {
              acknowledge();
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
          "flex max-h-[min(36rem,var(--radix-popover-content-available-height))] max-w-[calc(100vw-1rem)] flex-col border-border p-0",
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
        <ReleaseNotes
          releases={releases}
          close={() => setOpened(null)}
          closeLabel={props.placement === "inbox" ? dismissLabel : "Close release notes"}
        />
      </PopoverContent>
    </Popover>
  );
}
