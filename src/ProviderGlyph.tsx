import { ProviderIcon, type useProviders } from "./bb-sdk";

import { cn } from "./lib/utils";
import { TRAILING_GLYPH_BOX_CLASS } from "./StatusSlot";

export type SidebarProvider = ReturnType<typeof useProviders>["providers"][number];

/**
 * The agent a thread runs on, resolved from bb's live provider directory.
 *
 * Ends the card's third line or a compact row. bb draws a known provider's
 * artwork, with its theme tint. A provider missing from the current directory
 * gets a neutral dot. With `threadId`, a provider can draw that thread's own
 * mark, such as a Bot's avatar.
 */
export function ProviderGlyph({
  providerId,
  provider,
  threadId,
  className,
}: {
  providerId: string;
  provider: SidebarProvider | null;
  threadId?: string;
  className?: string;
}) {
  const label = provider?.displayName ?? providerId;
  return (
    <span
      role="img"
      aria-label={label}
      // bb's own list marks its icons this way, and the Bots plugin's CSS keeps
      // a moving avatar still inside it until hover.
      data-sidebar-thread-provider={providerId}
      className={cn(TRAILING_GLYPH_BOX_CLASS, className)}
    >
      {provider ? (
        <ProviderIcon
          providerKind="agent"
          provider={provider}
          threadId={threadId}
          aria-hidden
          className="size-3 text-muted-foreground/70"
        />
      ) : (
        <span className="size-2 rounded-full bg-muted-foreground/50" />
      )}
    </span>
  );
}
