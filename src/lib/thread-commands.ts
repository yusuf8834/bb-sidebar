import type { PluginAppCommands } from "@get-bb/plugin-sdk/app";
import {
  type ConfiguredSnoozePreset,
  DEFAULT_SNOOZE_PRESET_CONFIG,
  parseConfiguredSnoozePresets,
  resolveConfiguredSnoozePreset,
} from "../lifecycle";
import { BROWSER_EVENTS } from "./browser-events";
import { toast } from "./toast";

export type ThreadCommandRequest = { threadId: string } & (
  | { kind: "snooze"; snoozedUntil: number }
  | { kind: "unsnooze" | "pick-snooze" | "settle" | "unsettle" | "park" | "resume" }
);

type CalendarDay = Extract<ConfiguredSnoozePreset, { calendar: unknown }>["calendar"];
const CALENDAR_TITLES: Record<CalendarDay, string> = {
  evening: "until this evening",
  tomorrow: "until tomorrow morning",
  "next-week": "until next week",
};

/** A stable command id and a title from the preset's time, not its label. */
function paletteCommand(preset: ConfiguredSnoozePreset) {
  if ("calendar" in preset) {
    return { id: `snooze-${preset.calendar}`, title: CALENDAR_TITLES[preset.calendar], preset };
  }
  const minutes = preset.durationMs / 60_000;
  const [amount, unit] = minutes % 60 === 0 ? [minutes / 60, "hour"] : [minutes, "minute"];
  return { id: `snooze-${amount}${unit[0]}`, title: `for ${amount} ${unit}${amount === 1 ? "" : "s"}`, preset };
}

// Palette rows are registered once at load, before settings arrive, so they
// follow the default presets rather than the user's configured ones.
const SNOOZE_COMMANDS = parseConfiguredSnoozePresets(DEFAULT_SNOOZE_PRESET_CONFIG).map(paletteCommand);

// The commands that need only the thread. bb stores a user's shortcut under the
// command id, so renaming an id drops it.
const ACTION_COMMANDS = [
  { id: "snooze-pick", kind: "pick-snooze", title: "Snooze this thread until a date and time…" },
  { id: "unsnooze", kind: "unsnooze", title: "Unsnooze this thread" },
  { id: "settle", kind: "settle", title: "Settle this thread" },
  { id: "unsettle", kind: "unsettle", title: "Un-settle this thread" },
  { id: "park", kind: "park", title: "Park this thread" },
  { id: "resume", kind: "resume", title: "Resume this thread" },
] as const;

/** Hand the request to the mounted inbox, which owns the shelf actions. */
function requestCommand(request: ThreadCommandRequest) {
  const event = new CustomEvent(BROWSER_EVENTS.threadCommand, { detail: request, cancelable: true });
  if (window.dispatchEvent(event)) toast.error("Open the BB Sidebar to run this command");
}

export function registerThreadCommands(commands: PluginAppCommands) {
  for (const { id, title, preset } of SNOOZE_COMMANDS) {
    commands.register({
      id,
      title: `BB Sidebar: Snooze this thread ${title}`,
      isAvailable: ({ threadId }) => threadId !== null && resolveConfiguredSnoozePreset(preset) !== null,
      run: ({ threadId }) => {
        const snoozedUntil = resolveConfiguredSnoozePreset(preset);
        if (threadId !== null && snoozedUntil !== null) requestCommand({ kind: "snooze", threadId, snoozedUntil });
      },
    });
  }
  for (const { id, kind, title } of ACTION_COMMANDS) {
    commands.register({
      id,
      title: `BB Sidebar: ${title}`,
      isAvailable: ({ threadId }) => threadId !== null,
      run: ({ threadId }) => {
        if (threadId !== null) requestCommand({ kind, threadId });
      },
    });
  }
}
