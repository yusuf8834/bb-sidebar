import { MAX_AUTO_SETTLE_AFTER_DAYS, MIN_AUTO_SETTLE_AFTER_DAYS } from "./auto-settle";
import { MAX_AUTO_ARCHIVE_AFTER_DAYS, MIN_AUTO_ARCHIVE_AFTER_DAYS } from "./auto-archive";
import { InlineNumber, SettingsSection, SwitchRow, type SettingsDraftSectionProps } from "./settings-ui";

export function AutomationSettings({
  draft,
  update,
  status,
  autoSettleDaysValid,
  autoArchiveDaysValid,
}: SettingsDraftSectionProps & {
  autoSettleDaysValid: boolean;
  autoArchiveDaysValid: boolean;
}) {
  const archiveDays = `${draft.autoArchiveAfterDays} ${draft.autoArchiveAfterDays === 1 ? "day" : "days"}`;
  return (
    <SettingsSection title="Automation" status={status} dividers={false}>
      <SwitchRow
        title="Settle quiet threads"
        checked={draft.autoSettleInactive}
        onChange={(checked) => update("autoSettleInactive", checked)}
      >
        {draft.autoSettleInactive ? (
          <InlineNumber
            label="Days before auto-settle"
            title="Settle after"
            suffix="days without activity"
            value={draft.autoSettleAfterDays}
            min={MIN_AUTO_SETTLE_AFTER_DAYS}
            max={MAX_AUTO_SETTLE_AFTER_DAYS}
            valid={autoSettleDaysValid}
            errorId="auto-settle-days-error"
            onChange={(value) => update("autoSettleAfterDays", value)}
          />
        ) : null}
      </SwitchRow>
      <SwitchRow
        title="Settle finished pull requests"
        description="Settle if the PR was merged or closed after the last activity. Without GitHub PR Status, threads with workspaces never settle automatically."
        checked={draft.autoSettleOnMerge}
        onChange={(checked) => update("autoSettleOnMerge", checked)}
      />
      <SwitchRow
        title="Archive settled threads"
        description={`Archive a thread and its children after all have been settled for ${autoArchiveDaysValid ? archiveDays : "the waiting period"}. bb may remove workspaces. Uncommitted changes, pins, ongoing work and Bots prevent archiving.`}
        checked={draft.autoArchiveSettled}
        onChange={(checked) => update("autoArchiveSettled", checked)}
      >
        {draft.autoArchiveSettled ? (
          <>
            <InlineNumber
              label="Days before auto-archive"
              title="Archive after"
              suffix="days on Settled"
              value={draft.autoArchiveAfterDays}
              min={MIN_AUTO_ARCHIVE_AFTER_DAYS}
              max={MAX_AUTO_ARCHIVE_AFTER_DAYS}
              valid={autoArchiveDaysValid}
              errorId="auto-archive-days-error"
              onChange={(value) => update("autoArchiveAfterDays", value)}
            />
            <SwitchRow
              title="Include threads already settled"
              description={
                autoArchiveDaysValid
                  ? `Count time already settled. Threads past ${archiveDays} may be archived at the next check. When off, the wait starts when you enable archiving.`
                  : "Count time on Settled before archiving was enabled."
              }
              checked={draft.autoArchiveIncludeSettled}
              onChange={(checked) => update("autoArchiveIncludeSettled", checked)}
            />
          </>
        ) : null}
      </SwitchRow>
    </SettingsSection>
  );
}
