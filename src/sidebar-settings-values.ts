import { DEFAULT_INACTIVE_AFTER_HOURS } from "./inactive";
import { DEFAULT_SNOOZE_PRESET_CONFIG } from "./lifecycle";
import { DEFAULT_AUTO_ARCHIVE_AFTER_DAYS } from "./auto-archive";

export const CHILD_THREAD_SORT_FIELDS = ["created", "activity"] as const;
export type ChildThreadSortField = (typeof CHILD_THREAD_SORT_FIELDS)[number];
export const CHILD_THREAD_SORT_DIRECTIONS = ["ascending", "descending"] as const;
export type ChildThreadSortDirection = (typeof CHILD_THREAD_SORT_DIRECTIONS)[number];

export const CHILD_THREAD_ICON_STYLES = ["disc", "provider"] as const;
export type ChildThreadIconStyle = (typeof CHILD_THREAD_ICON_STYLES)[number];

export const SETTLE_ANIMATIONS = [
  "sweep",
  "ink",
  "tube",
  "stamp",
  "crane",
  "crew",
  "event-horizon",
  "paperwork",
] as const;
export type SettleEffect = (typeof SETTLE_ANIMATIONS)[number];
export const SETTLE_CHOICES = [...SETTLE_ANIMATIONS, "random", "none"] as const;
export type SettleChoice = (typeof SETTLE_CHOICES)[number];

export function settleChoiceOf(value: unknown): SettleChoice {
  return oneOf(SETTLE_CHOICES, value, DEFAULT_SIDEBAR_SETTINGS.settleAnimation);
}

export const THREAD_DISPLAYS = ["full", "compact-working", "compact-all"] as const;
export type ThreadDisplay = (typeof THREAD_DISPLAYS)[number];

export const PROJECT_COLOR_DISPLAYS = ["all", "full", "grouped", "none"] as const;
export type ProjectColorDisplay = (typeof PROJECT_COLOR_DISPLAYS)[number];

export interface ChildThreadSort {
  field: ChildThreadSortField;
  direction: ChildThreadSortDirection;
}

export interface SidebarSettingsValues {
  settleAnimation: SettleChoice;
  snoozePresets: string;
  inactiveThreadsEnabled: boolean;
  inactiveAfterHours: number;
  /** Keep unread threads in Active even after the inactivity threshold elapses. */
  keepUnreadThreadsActive: boolean;
  showRunningChildrenWhenCollapsed: boolean;
  /** Show bb side chats under the thread they came from; off leaves them out. */
  showSideChatsAsChildren: boolean;
  autoSettleInactive: boolean;
  autoSettleAfterDays: number;
  autoSettleOnMerge: boolean;
  /** Archive threads in bb after they have been on the Settled shelf this many days. Off by default. */
  autoArchiveSettled: boolean;
  autoArchiveAfterDays: number;
  /** Count time settled before the rule was turned on. Off: every wait starts at turn-on at the earliest. */
  autoArchiveIncludeSettled: boolean;
  childSortField: ChildThreadSortField;
  childSortDirection: ChildThreadSortDirection;
  childIconStyle: ChildThreadIconStyle;
  /** How Pinned, Active, and Inactive threads are drawn. */
  threadDisplay: ThreadDisplay;
  /** Show only project icons on compact Active, Pinned, and Working cards. */
  compactProjectIconOnly: boolean;
  useTwoLinesOnPhones: boolean;
  /** With Full cards or Compact working threads: show pinned threads as compact cards. */
  compactPinnedThreads: boolean;
  /** With Compact all threads: keep pinned threads as full cards. */
  keepPinnedThreadsFull: boolean;
  /** With Compact all threads: keep threads that just woke as full cards. */
  keepWokeThreadsFull: boolean;
  /**
   * Legacy switch that threadDisplay replaced. Kept in step with it so an
   * older plugin version still reads the user's choice.
   */
  compactWorkingThreads: boolean;
  /** Move threads with live work to their own shelf. */
  workingShelf: boolean;
  /** Keep the shelves below Active docked to the bottom. */
  dockShelves: boolean;
  projectColorsEnabled: boolean;
  /** Where project stripes appear; enabled project names are always colored. */
  projectColorDisplay: ProjectColorDisplay;
}

export const DEFAULT_SIDEBAR_SETTINGS: SidebarSettingsValues = {
  settleAnimation: "random",
  snoozePresets: DEFAULT_SNOOZE_PRESET_CONFIG,
  inactiveThreadsEnabled: false,
  inactiveAfterHours: DEFAULT_INACTIVE_AFTER_HOURS,
  keepUnreadThreadsActive: true,
  showRunningChildrenWhenCollapsed: true,
  showSideChatsAsChildren: true,
  autoSettleInactive: false,
  autoSettleAfterDays: 3,
  autoSettleOnMerge: false,
  autoArchiveSettled: false,
  autoArchiveAfterDays: DEFAULT_AUTO_ARCHIVE_AFTER_DAYS,
  autoArchiveIncludeSettled: false,
  childSortField: "created",
  childSortDirection: "descending",
  childIconStyle: "provider",
  threadDisplay: "full",
  compactProjectIconOnly: false,
  useTwoLinesOnPhones: false,
  compactPinnedThreads: false,
  keepPinnedThreadsFull: false,
  keepWokeThreadsFull: false,
  compactWorkingThreads: false,
  workingShelf: false,
  dockShelves: true,
  projectColorsEnabled: true,
  projectColorDisplay: "none",
};

export function childThreadSortOf(settings: SidebarSettingsValues | null): ChildThreadSort {
  return {
    field: settings?.childSortField ?? DEFAULT_SIDEBAR_SETTINGS.childSortField,
    direction: settings?.childSortDirection ?? DEFAULT_SIDEBAR_SETTINGS.childSortDirection,
  };
}

type ChildThreadSettings = Pick<SidebarSettingsValues, "childSortField" | "childSortDirection" | "childIconStyle">;

function oneOf<const T extends string>(allowed: readonly T[], value: unknown, fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback;
}

/**
 * The thread display from an untrusted record. Settings saved before the
 * choice existed carry only the old switch, which still decides it.
 */
export function threadDisplayOf(value: { threadDisplay?: unknown; compactWorkingThreads?: unknown }): ThreadDisplay {
  if (THREAD_DISPLAYS.includes(value.threadDisplay as ThreadDisplay)) return value.threadDisplay as ThreadDisplay;
  return value.compactWorkingThreads === true ? "compact-working" : "full";
}

export function projectColorDisplayOf(value: unknown): ProjectColorDisplay {
  return oneOf(PROJECT_COLOR_DISPLAYS, value, DEFAULT_SIDEBAR_SETTINGS.projectColorDisplay);
}

/**
 * The child-thread settings from an untrusted record, such as a database row
 * or a cache written by an older version. Missing or unknown values fall back
 * to the defaults.
 */
export function childThreadSettingsOf(
  value: {
    [Key in keyof ChildThreadSettings]?: unknown;
  },
): ChildThreadSettings {
  return {
    childSortField: oneOf(CHILD_THREAD_SORT_FIELDS, value.childSortField, DEFAULT_SIDEBAR_SETTINGS.childSortField),
    childSortDirection: oneOf(
      CHILD_THREAD_SORT_DIRECTIONS,
      value.childSortDirection,
      DEFAULT_SIDEBAR_SETTINGS.childSortDirection,
    ),
    childIconStyle: oneOf(CHILD_THREAD_ICON_STYLES, value.childIconStyle, DEFAULT_SIDEBAR_SETTINGS.childIconStyle),
  };
}
