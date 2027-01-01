import { toast } from "./lib/toast";
import { describeReclaim, type ReclaimSummary } from "./reclaim";

/**
 * How long a parking toast that carries a reclaim reminder stays up.
 *
 * Sonner's four-second default is sized for a confirmation nobody needs to
 * read. "2 terminals left running" is the opposite: it is the one line worth
 * acting on, and it can sit behind a wake time and a session clause. Toasts
 * without a reminder keep the default, so a bare confirmation still gets out
 * of the way.
 */
const REMINDER_TOAST_MS = 10_000;

interface ShelvedToast {
  /** Adds the reminder, when there is one, to whatever else the toast says. */
  describe: (reminder: string | undefined) => string | undefined;
  /** More than a bare confirmation even without a reminder. */
  notice?: boolean;
  action?: { label: string; onClick: () => void };
  /** False once a newer move of the same thread made the reminder out of date. */
  isCurrent?: () => boolean;
}

/**
 * Confirms that a thread was filed away. A clean-up that is still running
 * does not hold the toast or its Undo back; the reminder joins it afterwards.
 */
export async function confirmShelved(
  message: string,
  { describe, notice = false, action, isCurrent = () => true }: ShelvedToast,
  reclaim: ReclaimSummary | Promise<ReclaimSummary>,
): Promise<void> {
  const options = (reminder: string | undefined) => ({
    description: describe(reminder),
    duration: reminder === undefined && !notice ? undefined : REMINDER_TOAST_MS,
    ...(notice && { closeButton: true }),
    action,
  });
  if (!(reclaim instanceof Promise)) {
    toast.success(message, options(describeReclaim(reclaim)));
    return;
  }
  // Timing out leaves room for a late reminder. Answering or closing does not.
  const seen = { expired: false, closed: false };
  const id = toast.success(message, {
    ...options(undefined),
    duration: REMINDER_TOAST_MS,
    onAutoClose: () => {
      seen.expired = true;
    },
    onDismiss: () => {
      seen.closed = true;
    },
    action: action && {
      ...action,
      onClick: () => {
        seen.closed = true;
        action.onClick();
      },
    },
  });
  const summary = await reclaim;
  if (seen.closed) return;
  const reminder = isCurrent() ? describeReclaim(summary) : undefined;
  if (reminder === undefined && seen.expired) return;
  // Without a reminder this only gives the toast its usual, shorter time.
  toast.success(message, { ...options(reminder), ...(!seen.expired && { id }) });
}
