import { MAX_INACTIVE_AFTER_HOURS, MIN_INACTIVE_AFTER_HOURS } from "./inactive";
import {
  CompactProjectNames,
  InlineNumber,
  SettingRow,
  SettingsSection,
  SwitchRow,
  type SettingsDraftSectionProps,
} from "./settings-ui";

export function ShelfSettings({
  draft,
  update,
  status,
  inactiveHoursValid,
  snoozePresetsError,
  snoozePreview,
}: SettingsDraftSectionProps & {
  inactiveHoursValid: boolean;
  snoozePresetsError: string | null;
  snoozePreview: string[];
}) {
  return (
    <SettingsSection title="Shelves" status={status} dividers={false}>
      <SwitchRow
        title="Working shelf"
        description="Show working threads on one line until they finish or need you. Pinned threads stay put."
        checked={draft.workingShelf}
        onChange={(checked) => update("workingShelf", checked)}
      >
        {draft.workingShelf && draft.threadDisplay === "full" && !draft.compactPinnedThreads ? (
          <CompactProjectNames draft={draft} update={update} />
        ) : null}
      </SwitchRow>
      <SwitchRow
        title="Inactive shelf"
        description="Move quiet, unpinned threads out of Active until activity resumes."
        checked={draft.inactiveThreadsEnabled}
        onChange={(checked) => update("inactiveThreadsEnabled", checked)}
      >
        {draft.inactiveThreadsEnabled ? (
          <>
            <InlineNumber
              label="Hours before inactive"
              title="Move after"
              suffix="hours without activity"
              value={draft.inactiveAfterHours}
              min={MIN_INACTIVE_AFTER_HOURS}
              max={MAX_INACTIVE_AFTER_HOURS}
              valid={inactiveHoursValid}
              errorId="inactive-hours-error"
              onChange={(value) => update("inactiveAfterHours", value)}
            />
            <SwitchRow
              title="Keep unread threads in Active"
              checked={draft.keepUnreadThreadsActive}
              onChange={(checked) => update("keepUnreadThreadsActive", checked)}
            />
          </>
        ) : null}
      </SwitchRow>
      <SwitchRow
        title="Dock shelves to the bottom"
        description="Expanded shelves scroll with the thread list."
        checked={draft.dockShelves}
        onChange={(checked) => update("dockShelves", checked)}
      />
      <SettingRow
        title="Snooze shortcuts"
        error={snoozePresetsError && <span id="snooze-error">{snoozePresetsError}</span>}
        description={
          <>
            <label htmlFor="snooze-presets">
              Separate up to eight shortcuts with commas. Use Label=value to rename one.
            </label>
            <textarea
              id="snooze-presets"
              aria-label="Snooze shortcuts"
              aria-invalid={!!snoozePresetsError}
              aria-describedby={snoozePresetsError ? "snooze-error" : "snooze-preview"}
              value={draft.snoozePresets}
              onChange={(event) => update("snoozePresets", event.target.value)}
              placeholder="30m, Lunch=2h, evening@18:00, tomorrow@09:00, next-week@09:00"
              rows={2}
              spellCheck={false}
              className="mt-2 min-h-10 max-h-40 w-full resize-y [field-sizing:content] rounded-md border border-border bg-background px-2.5 py-2 font-mono text-xs leading-5 text-foreground outline-none focus-visible:ring-1 focus-visible:ring-ring aria-[invalid=true]:border-destructive"
            />
            {snoozePresetsError ? null : (
              <ul id="snooze-preview" aria-label="Snooze menu preview" className="mt-1 flex flex-wrap gap-1">
                {snoozePreview.map((label, index) => (
                  <li
                    key={`${index}-${label}`}
                    className="rounded border border-border bg-muted/50 px-1.5 py-0.5 text-2xs text-muted-foreground"
                  >
                    {label}
                  </li>
                ))}
              </ul>
            )}
          </>
        }
      />
    </SettingsSection>
  );
}
