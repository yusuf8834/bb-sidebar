import { THREAD_DISPLAYS, SETTLE_CHOICES, type ThreadDisplay, type SettleChoice } from "./sidebar-settings-values";
import {
  ChoiceDropdownSetting,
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
    description: "Use one line while the thread or a child agent is working.",
  },
  "compact-all": {
    title: "Compact all threads",
    description: "Keep status, unread indicators and child counts on one line.",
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
        badge="Experimental"
        value={draft.threadDisplay}
        options={THREAD_DISPLAYS.map((key) => ({ key, ...displays[key] }))}
        onChange={(value) => update("threadDisplay", value)}
      >
        {draft.threadDisplay !== "full" || draft.workingShelf ? (
          <>
            <SwitchRow
              title="Hide project names in compact cards"
              description="Hover over a project icon to see its name."
              checked={draft.compactProjectIconOnly}
              onChange={(checked) => update("compactProjectIconOnly", checked)}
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
        <SwitchRow
          title="Play Settle animations with Reduce Motion"
          badge="This device"
          checked={settleWithReducedMotion}
          onChange={onSettleMotionChange}
        />
      </SettingRow>
    </SettingsSection>
  );
}
