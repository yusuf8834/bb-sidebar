import type { ReactNode } from "react";
import { Icon } from "./components/Icon";
import { cn } from "./lib/utils";

export function SettleButton({ onActivate }: { onActivate: () => void }) {
  return (
    <button
      type="button"
      aria-label="Settle thread"
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onActivate();
      }}
      className={cn(
        "bb-sidebar-settle relative flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground",
        "transition-colors duration-200 ease-out hover:text-[color:var(--bb-sidebar-settle-active)]",
        "focus-visible:text-[color:var(--bb-sidebar-settle-active)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50",
        "motion-reduce:transition-none",
      )}
    >
      {/* Move only the artwork so hovering an edge cannot move the hit area. */}
      <span
        aria-hidden="true"
        className="bb-sidebar-settle-art pointer-events-none relative flex size-full items-center justify-center rounded-[inherit]"
      >
        <Icon name="Check" aria-hidden className="bb-sidebar-settle-check size-3.5" />
        <span className="bb-sidebar-settle-stars">
          {[0, 1, 2].map((star) => (
            <span key={star} className="bb-sidebar-settle-star" />
          ))}
        </span>
      </span>
    </button>
  );
}

/** A compact row's provider icon. Settle takes its place on hover or keyboard focus. */
export function ProviderOrSettle({ onSettle, children }: { onSettle?: () => void; children: ReactNode }) {
  if (!onSettle) return children;
  return (
    <span
      data-settle-swap=""
      className="group/settle-swap relative flex shrink-0 items-center [@media(hover:none)]:gap-1.5"
    >
      {/* The icon stays before the button: settle-button.css hides it while the row sweeps. */}
      <span className="flex items-center transition-opacity duration-150 ease-out motion-reduce:transition-none [@media(hover:hover)]:group-hover/card:opacity-0 [@media(hover:hover)]:group-has-[:focus-visible]/settle-swap:opacity-0">
        {children}
      </span>
      {/* Out of flow and centered: the button is larger than the icon and must not move the row.
        Without hover, the two sit side by side. */}
      <span className="pointer-events-none absolute inset-y-0 -inset-x-1 flex items-center justify-center opacity-0 transition-opacity duration-150 ease-out has-[:focus-visible]:pointer-events-auto has-[:focus-visible]:opacity-100 group-hover/card:pointer-events-auto group-hover/card:opacity-100 [@media(hover:none)]:pointer-events-auto [@media(hover:none)]:static [@media(hover:none)]:opacity-100 motion-reduce:transition-none">
        <SettleButton onActivate={onSettle} />
      </span>
    </span>
  );
}
