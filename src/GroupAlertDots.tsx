import { childStatusIndicator } from "./child-status";
import type { GroupAlert } from "./inbox-layout";
import { statusToneClass } from "./StatusSlot";
import { syncWorkingPulse } from "./StatusGlyph";
import { cn } from "./lib/utils";

/** The alerts as label text, e.g. ", 1 failed, 2 need you". */
export function groupAlertPhrase(alerts: readonly GroupAlert[]): string {
  const words = { failed: "failed", "needs-you": "need you", done: "done", working: "working" } as const;
  return alerts.map((alert) => `, ${alert.count} ${words[alert.kind]}`).join("");
}

/** One dot per status, however many hidden threads share it. */
export function GroupAlertDots({ alerts }: { alerts: readonly GroupAlert[] }) {
  if (alerts.length === 0) return null;
  return (
    <span
      data-group-alerts=""
      title={groupAlertPhrase(alerts).slice(2)}
      aria-hidden
      className="flex shrink-0 items-center gap-0.5"
    >
      {alerts.map((alert) => (
        <span
          key={alert.kind}
          data-group-alert={alert.kind}
          className={cn(
            "size-1.5 rounded-full bg-current",
            statusToneClass(childStatusIndicator(alert.kind)),
            alert.kind === "working" && "bb-sidebar-working-pulse",
          )}
          onAnimationStart={alert.kind === "working" ? syncWorkingPulse : undefined}
        />
      ))}
    </span>
  );
}
