import {
  CHILD_THREAD_ICON_STYLES,
  CHILD_THREAD_SORT_DIRECTIONS,
  CHILD_THREAD_SORT_FIELDS,
  type ChildThreadIconStyle,
  type ChildThreadSortDirection,
  type ChildThreadSortField,
} from "./sidebar-settings";
import { SettingRow, SettingsSection, SettingsSelect, SwitchRow, type SettingsDraftSectionProps } from "./settings-ui";

const CHILD_SORT_FIELD_LABELS: Record<ChildThreadSortField, string> = {
  created: "Date created",
  activity: "Last activity",
};
const CHILD_ICON_STYLE_LABELS: Record<ChildThreadIconStyle, string> = {
  disc: "Colour circle",
  provider: "Provider icon",
};
const CHILD_SORT_DIRECTION_LABELS: Record<ChildThreadSortDirection, string> = {
  ascending: "Oldest first",
  descending: "Newest first",
};

export function ChildThreadSettings({ draft, update, status }: SettingsDraftSectionProps) {
  return (
    <SettingsSection title="Child threads" status={status}>
      <SwitchRow
        title="Show children that need attention"
        description="Keep children with a status visible while their list is collapsed."
        checked={draft.showRunningChildrenWhenCollapsed}
        onChange={(checked) => update("showRunningChildrenWhenCollapsed", checked)}
      />
      <SwitchRow
        title="Show side chats as children"
        checked={draft.showSideChatsAsChildren}
        onChange={(checked) => update("showSideChatsAsChildren", checked)}
      />
      <SettingRow
        title="Order"
        description="Also used for subthreads in hover cards."
        control={
          <div className="flex flex-wrap items-center justify-end gap-1 max-w-[52cqw]">
            <SettingsSelect
              label="Child threads sort field"
              value={draft.childSortField}
              options={CHILD_THREAD_SORT_FIELDS.map((key) => ({ key, title: CHILD_SORT_FIELD_LABELS[key] }))}
              onChange={(value) => update("childSortField", value)}
            />
            <SettingsSelect
              label="Child threads sort direction"
              value={draft.childSortDirection}
              options={CHILD_THREAD_SORT_DIRECTIONS.map((key) => ({ key, title: CHILD_SORT_DIRECTION_LABELS[key] }))}
              onChange={(value) => update("childSortDirection", value)}
            />
          </div>
        }
      />
      <SettingRow
        title="Icon"
        description="With provider icons, a parent's badge shows each agent once."
        control={
          <SettingsSelect
            label="Child thread icon"
            value={draft.childIconStyle}
            options={CHILD_THREAD_ICON_STYLES.map((key) => ({ key, title: CHILD_ICON_STYLE_LABELS[key] }))}
            onChange={(value) => update("childIconStyle", value)}
          />
        }
      />
    </SettingsSection>
  );
}
