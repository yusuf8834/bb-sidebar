// Adapted from bb desktop-v0.52.0, packages/plugin-registry/r/settings-section (MIT).
import { createContext, useContext, type ReactNode } from "react";
import { cn } from "../lib/utils";

function SettingsBadge({ children }: { children: ReactNode }) {
  return (
    <span className="shrink-0 rounded-sm border border-border bg-muted/40 px-1.5 py-0.5 text-2xs leading-none text-subtle-foreground">
      {children}
    </span>
  );
}

export const SETTINGS_INLINE_SELECT_CLASS =
  "h-8 w-auto gap-1.5 border-transparent px-2 shadow-none hover:bg-state-hover data-[state=open]:bg-state-hover";

const SETTINGS_CARD_CLASS = "rounded-lg border border-border bg-card px-4 py-3.5";

export function SettingsList({
  children,
  label,
  dividers = true,
}: {
  children: ReactNode;
  label?: string;
  dividers?: boolean;
}) {
  return (
    <div className={SETTINGS_CARD_CLASS}>
      <div
        role="list"
        aria-label={label}
        className={cn("@container/settings-list", dividers && "divide-y divide-border")}
      >
        {children}
      </div>
    </div>
  );
}

export function SettingsListMessage({ children, tone = "muted" }: { children: ReactNode; tone?: "muted" | "error" }) {
  return (
    <p
      role={tone === "error" ? "alert" : "status"}
      className={cn(
        "py-2.5 text-sm first:pt-0 last:pb-0",
        tone === "error" ? "text-destructive-text" : "text-subtle-foreground",
      )}
    >
      {children}
    </p>
  );
}

const SettingsListDepthContext = createContext(0);

interface SettingsListItemProps {
  title: ReactNode;
  badge?: ReactNode;
  description?: ReactNode;
  control?: ReactNode;
  error?: ReactNode;
  children?: ReactNode;
}

export function SettingsListItem({ title, badge, description, control, error, children }: SettingsListItemProps) {
  const depth = useContext(SettingsListDepthContext);
  const nested = depth > 0;
  const hasError = error !== undefined && error !== null;
  const hasDetails = description !== undefined || hasError;
  return (
    <div role="listitem" className={cn("text-sm", nested ? "py-1" : "py-2.5 first:pt-0 last:pb-0")}>
      <div
        className={cn(
          "grid items-center gap-x-3",
          control === undefined
            ? "grid-cols-1"
            : "grid-cols-1 @min-[30rem]/settings-list:grid-cols-[minmax(0,1fr)_auto] has-[>[data-settings-control]_:is([role=switch],[role=combobox],[aria-haspopup=menu])]:grid-cols-[minmax(0,1fr)_auto]",
          !hasDetails && "min-h-8",
        )}
      >
        <div className="min-w-0 break-words">
          <span className={cn("text-foreground", nested ? "font-normal" : "font-medium")}>{title}</span>
          {badge === undefined ? null : (
            <>
              {" "}
              <span className="inline-flex align-middle">
                {typeof badge === "string" ? <SettingsBadge>{badge}</SettingsBadge> : badge}
              </span>
            </>
          )}
        </div>
        {hasDetails ? (
          <div className="min-w-0 col-start-1 break-words">
            {description === undefined ? null : (
              <div className="mt-0.5 text-xs leading-snug text-subtle-foreground/75">{description}</div>
            )}
            {hasError ? (
              <p
                role="alert"
                className={cn(
                  "text-xs leading-snug break-words text-destructive-text",
                  description !== undefined && "mt-1",
                )}
              >
                {error}
              </p>
            ) : null}
          </div>
        ) : null}
        {control === undefined ? null : (
          <div
            data-settings-control=""
            className={cn(
              "flex items-center gap-2",
              "col-start-1 mt-2 justify-self-start @min-[30rem]/settings-list:col-start-2 @min-[30rem]/settings-list:row-start-1 @min-[30rem]/settings-list:mt-0 @min-[30rem]/settings-list:justify-self-end has-[[role=switch],[role=combobox],[aria-haspopup=menu]]:col-start-2 has-[[role=switch],[role=combobox],[aria-haspopup=menu]]:row-start-1 has-[[role=switch],[role=combobox],[aria-haspopup=menu]]:mt-0 has-[[role=switch],[role=combobox],[aria-haspopup=menu]]:justify-self-end",
            )}
          >
            {control}
          </div>
        )}
      </div>
      {children == null ? null : (
        <SettingsListDepthContext.Provider value={depth + 1}>
          <div role="list" className="mt-1 ml-1.5 pl-3.5 border-l border-border">
            {children}
          </div>
        </SettingsListDepthContext.Provider>
      )}
    </div>
  );
}
