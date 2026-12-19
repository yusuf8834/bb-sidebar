import { ProjectAppearanceSettings } from "./ProjectSettings";
import { PROJECT_COLOR_DISPLAYS, type ProjectColorDisplay } from "./sidebar-settings";
import { ChoiceDropdownSetting, SettingsSection, SwitchRow, type SettingsDraftSectionProps } from "./settings-ui";

const stripes: Record<ProjectColorDisplay, { title: string; description: string }> = {
  all: { title: "Full and collapsed mode", description: "Show stripes on cards and combined project groups." },
  full: { title: "Full mode only", description: "Show stripes on cards and expanded groups." },
  grouped: { title: "Grouped projects only", description: "Show stripes on combined blocks when sorting by project." },
  none: { title: "No stripes", description: "Color project names only." },
};

export function ProjectAppearanceSection({ draft, update, status }: SettingsDraftSectionProps) {
  return (
    <SettingsSection title="Projects" status={status} dividers={false}>
      <SwitchRow
        title="Project colors"
        description="Color project names in every view."
        checked={draft.projectColorsEnabled}
        onChange={(checked) => update("projectColorsEnabled", checked)}
      >
        {draft.projectColorsEnabled ? (
          <ChoiceDropdownSetting
            label="Show project stripes in"
            title="Show stripes in"
            options={PROJECT_COLOR_DISPLAYS.map((key) => ({ key, ...stripes[key] }))}
            value={draft.projectColorDisplay}
            onChange={(value) => update("projectColorDisplay", value)}
          />
        ) : null}
      </SwitchRow>
      <ProjectAppearanceSettings />
    </SettingsSection>
  );
}
