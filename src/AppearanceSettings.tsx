import { THREAD_DISPLAYS, SETTLE_CHOICES, type ThreadDisplay, type SettleChoice } from "./sidebar-settings-values";
import {
  ChoiceDropdownSetting,
  CompactProjectNames,
  SettingRow,
  SettingsSection,
  SettingsSelect,
  SwitchRow,
  type SettingsDraftSectionProps,
} from "./settings-ui";

const displays: Record<ThreadDisplay, { title: string; description: string }> = {
  full: { title: "Full cards", description: "Show each thread on three lines." },
  "compact-working": {
    title: "Compact working threads",
    description: "Use compact cards while the thread or a child agent is working.",
  },
  "compact-all": {
    title: "Compact all threads",
    description: "Keep status, unread indicators and child counts visible on compact cards.",
  },
};

const animationLabels: Record<SettleChoice, string> = {
  sweep: "Green sweep",
  ink: "Ink check",
  tube: "Pneumatic tube",
  stamp: "Rubber stamp",
  crane: "Origami crane",
  crew: "Wrecking crew",
  "event-horizon": "Event horizon",
  paperwork: "Heavenly paperwork",
  random: "Random",
  none: "None",
};

export function AppearanceSettings({
  draft,
  update,
  status,
  settleWithReducedMotion,
  onSettleMotionChange,
}: SettingsDraftSectionProps & {
  settleWithReducedMotion: boolean;
  onSettleMotionChange: (value: boolean) => void;
}) {
  return (
    <SettingsSection title="Appearance" status={status} dividers={false}>
      <ChoiceDropdownSetting
        label="Thread display"
        value={draft.threadDisplay}
        options={THREAD_DISPLAYS.map((key) => ({ key, ...displays[key] }))}
        onChange={(value) => update("threadDisplay", value)}
      >
        {draft.threadDisplay !== "compact-all" ? (
          <SwitchRow
            title="Compact pinned threads"
            description="Always use compact cards. Children that need attention show only in the count badge."
            checked={draft.compactPinnedThreads}
            onChange={(checked) => update("compactPinnedThreads", checked)}
          />
        ) : null}
        {draft.threadDisplay !== "full" || draft.compactPinnedThreads ? (
          <CompactProjectNames draft={draft} update={update} />
        ) : null}
        <SwitchRow
          title="Use two lines in narrow windows"
          description="On compact cards, show the title above the project and actions."
          checked={draft.useTwoLinesOnPhones}
          onChange={(checked) => update("useTwoLinesOnPhones", checked)}
        />
        {draft.threadDisplay === "compact-all" ? (
          <>
            <SwitchRow
              title="Keep pinned threads full"
              checked={draft.keepPinnedThreadsFull}
              onChange={(checked) => update("keepPinnedThreadsFull", checked)}
            />
            <SwitchRow
              title="Keep woken threads full"
              description="Until you open the thread or dismiss its Woke marker."
              checked={draft.keepWokeThreadsFull}
              onChange={(checked) => update("keepWokeThreadsFull", checked)}
            />
          </>
        ) : null}
      </ChoiceDropdownSetting>
      <SettingRow
        title="Settle animation"
        description={
          draft.settleAnimation === "random" ? "Picks one of eight effects each time you settle a thread." : undefined
        }
        control={
          <SettingsSelect
            label="Settle animation"
            value={draft.settleAnimation}
            options={SETTLE_CHOICES.map((key) => ({ key, title: animationLabels[key] }))}
            onChange={(value) => update("settleAnimation", value)}
          />
        }
      >
        {draft.settleAnimation !== "none" ? (
          <SwitchRow
            title="Play Settle animations with Reduce Motion"
            badge="This device"
            checked={settleWithReducedMotion}
            onChange={onSettleMotionChange}
          />
        ) : null}
      </SettingRow>
    </SettingsSection>
  );
}
