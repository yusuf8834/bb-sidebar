import { useEffect, useId, useState, type ComponentProps, type ReactNode } from "react";
import { SettingsList, SettingsListItem, SETTINGS_INLINE_SELECT_CLASS } from "./components/SettingsList";
import { Select, SelectContent, SelectItem, SelectTrigger } from "./components/Select";
import { Switch } from "./components/Switch";
import { Icon } from "./components/Icon";
import { cn } from "./lib/utils";
import type { SidebarSettingsValues } from "./sidebar-settings-values";

export { SettingsListItem as SettingRow };

export function SettingsSection({
  title,
  status,
  children,
  dividers,
}: {
  title: string;
  status?: SaveStatus;
  children: ReactNode;
  dividers?: boolean;
}) {
  const id = `settings-${title.toLowerCase().replaceAll(" ", "-")}`;
  return (
    <section id={id} aria-labelledby={`${id}-heading`} className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h2 id={`${id}-heading`} className="text-sm font-semibold text-foreground">
          {title}
        </h2>
        <SaveIndicator status={status} />
      </div>
      <SettingsList label={`${title} settings`} dividers={dividers}>
        {children}
      </SettingsList>
    </section>
  );
}

export type SaveStatus = "saving" | "saved" | "error";

export interface SettingsDraftSectionProps {
  draft: SidebarSettingsValues;
  update: <Key extends keyof SidebarSettingsValues>(key: Key, value: SidebarSettingsValues[Key]) => void;
  status?: SaveStatus;
}

/**
 * "Saving…", then "Saved", beside the section that changed. The last label
 * stays in place while it fades, so the heading row never jumps.
 */
function SaveIndicator({ status }: { status: SaveStatus | undefined }) {
  const [shown, setShown] = useState(status);
  useEffect(() => {
    if (status) setShown(status);
  }, [status]);
  return (
    <span
      role="status"
      className={cn(
        "flex items-center gap-1 text-xs transition-opacity duration-300 motion-reduce:transition-none",
        status ? "opacity-100" : "opacity-0",
        shown === "error" ? "text-destructive" : "text-muted-foreground",
      )}
    >
      {shown === "saving" ? (
        <>
          <Icon name="Loading" aria-hidden className="size-3 animate-spin motion-reduce:animate-none" />
          Saving…
        </>
      ) : shown === "saved" ? (
        <>
          <Icon name="Check" aria-hidden className="size-3.5 text-[color:var(--bb-sidebar-tone-success)]" />
          Saved
        </>
      ) : shown === "error" ? (
        <>
          <Icon name="CircleX" aria-hidden className="size-3.5" />
          Not saved
        </>
      ) : null}
    </span>
  );
}

export function SwitchRow({
  checked,
  onChange,
  ...row
}: Omit<ComponentProps<typeof SettingsListItem>, "title" | "control"> & {
  title: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <SettingsListItem
      {...row}
      control={<Switch aria-label={row.title} checked={checked} onCheckedChange={onChange} />}
    />
  );
}

export function CompactProjectNames({ draft, update }: Pick<SettingsDraftSectionProps, "draft" | "update">) {
  return (
    <SwitchRow
      title="Hide project names in compact cards"
      description="Hover over a project icon to see its name."
      checked={draft.compactProjectIconOnly}
      onChange={(checked) => update("compactProjectIconOnly", checked)}
    />
  );
}

interface SettingsSelectProps<Key extends string> {
  label: string;
  options: { key: Key; title: string; description?: string }[];
  value: Key;
  onChange: (key: Key) => void;
}

export function SettingsSelect<Key extends string>({ label, options, value, onChange }: SettingsSelectProps<Key>) {
  const selected = options.find((option) => option.key === value);
  const id = useId();
  return (
    <Select
      value={value}
      onValueChange={(key) => {
        const option = options.find((item) => item.key === key);
        if (option) onChange(option.key);
      }}
    >
      <SelectTrigger
        aria-label={label}
        aria-describedby={id}
        value={value}
        className={cn(SETTINGS_INLINE_SELECT_CLASS, "max-w-[min(15rem,48cqw)]")}
      >
        <span id={id} className="truncate">
          {selected?.title}
        </span>
      </SelectTrigger>
      <SelectContent align="end" className="max-w-[calc(100vw-2rem)]">
        {options.map((option, index) => (
          <SelectItem
            key={option.key}
            value={option.key}
            textValue={option.title}
            aria-labelledby={undefined}
            aria-label={option.title}
            aria-describedby={option.description ? `${id}-description-${index}` : undefined}
            className={option.description ? "w-72 max-w-full" : undefined}
          >
            {option.description ? (
              <span className="flex min-w-0 flex-col">
                <span className="font-medium">{option.title}</span>
                <span
                  id={`${id}-description-${index}`}
                  className="whitespace-normal break-words text-xs text-muted-foreground"
                >
                  {option.description}
                </span>
              </span>
            ) : (
              option.title
            )}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

// bb 0.52.0 settings-choice-dropdown, adapted to the sidebar's vendored
// Select so described options use the same keyboard and portal behavior.
export function ChoiceDropdownSetting<Key extends string>({
  title,
  children,
  ...select
}: SettingsSelectProps<Key> & {
  title?: string;
  children?: ReactNode;
}) {
  return (
    <SettingsListItem title={title ?? select.label} control={<SettingsSelect {...select} />}>
      {children}
    </SettingsListItem>
  );
}

export function InlineNumber({
  label,
  title,
  suffix,
  value,
  min,
  max,
  valid,
  errorId,
  onChange,
}: {
  label: string;
  title: string;
  suffix: string;
  value: number;
  min: number;
  max: number;
  valid: boolean;
  errorId: string;
  onChange: (value: number) => void;
}) {
  return (
    <SettingsListItem
      title={title}
      error={
        valid ? null : (
          <span id={errorId}>
            Enter a whole number from {min} to {max}.
          </span>
        )
      }
      control={
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <input
            type="number"
            aria-label={label}
            min={min}
            max={max}
            value={Number.isNaN(value) ? "" : value}
            aria-invalid={!valid}
            aria-describedby={valid ? undefined : errorId}
            onChange={(event) => onChange(event.target.valueAsNumber)}
            className="h-7 w-16 rounded-md border border-border bg-background px-2 text-right text-sm tabular-nums text-foreground outline-none focus-visible:border-ring focus-visible:ring-1 focus-visible:ring-ring aria-[invalid=true]:border-destructive"
          />
          <span>{suffix}</span>
        </div>
      }
    />
  );
}

// Every settings and dialog button: one height, and one keyboard focus ring.
const buttonClass =
  "h-8 shrink-0 rounded-md px-3 text-xs font-medium focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50";
export const secondaryButtonClass = `${buttonClass} border border-border bg-background text-foreground hover:bg-accent`;
export const primaryButtonClass = `${buttonClass} bg-primary text-primary-foreground hover:opacity-90`;
export const destructiveButtonClass = `${buttonClass} bg-destructive text-destructive-foreground hover:opacity-90`;
