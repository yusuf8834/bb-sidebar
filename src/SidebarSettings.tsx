import { useCallback, useEffect, useRef, useState } from "react";
import { useRealtime, useRpc } from "@get-bb/plugin-sdk/app";
import { errorDetail, toast } from "./lib/toast";
import type { bbSidebarRpcContract } from "./contract";
import { SIDEBAR_SETTINGS_CHANNEL } from "./realtime-channels";
import {
  cachedSidebarSettings,
  cacheSidebarSettings,
  DEFAULT_SIDEBAR_SETTINGS,
  type SidebarSettingsValues,
} from "./sidebar-settings";
import { AppearanceSettings } from "./AppearanceSettings";
import { ProjectAppearanceSection } from "./ProjectAppearanceSection";
import { AutomationSettings } from "./AutomationSettings";
import { ShelfSettings } from "./ShelfSettings";
import { SettingsList, SettingsListMessage } from "./components/SettingsList";
import { useSettleMotionOverride } from "./lib/settle/motion";
import { ChildThreadSettings } from "./ChildThreadSettings";
import { DeviceSettings } from "./DeviceSettings";
import { configuredSnoozePresetError, parseConfiguredSnoozePresets } from "./lifecycle";
import { isValidInactiveAfterHours } from "./inactive";
import { isValidAutoSettleAfterDays } from "./auto-settle";
import { isValidAutoArchiveAfterDays } from "./auto-archive";
import type { SaveStatus } from "./settings-ui";

/** Long enough to finish typing a shortcut, short enough to feel instant. */
const SAVE_DELAY_MS = 500;
/** How long "Saved" stays beside a section before it fades. */
const SAVED_VISIBLE_MS = 2_000;

/** The section each setting lives in, so its save feedback shows there. */
const SECTION_BY_SETTING: Record<keyof SidebarSettingsValues, string> = {
  inactiveThreadsEnabled: "Shelves",
  inactiveAfterHours: "Shelves",
  keepUnreadThreadsActive: "Shelves",
  settleAnimation: "Appearance",
  snoozePresets: "Shelves",
  autoSettleInactive: "Automation",
  autoSettleAfterDays: "Automation",
  autoSettleOnMerge: "Automation",
  autoArchiveSettled: "Automation",
  autoArchiveAfterDays: "Automation",
  autoArchiveIncludeSettled: "Automation",
  showRunningChildrenWhenCollapsed: "Child threads",
  showSideChatsAsChildren: "Child threads",
  childSortField: "Child threads",
  childSortDirection: "Child threads",
  childIconStyle: "Child threads",
  threadDisplay: "Appearance",
  compactProjectIconOnly: "Appearance",
  useTwoLinesOnPhones: "Appearance",
  compactPinnedThreads: "Appearance",
  keepPinnedThreadsFull: "Appearance",
  keepWokeThreadsFull: "Appearance",
  compactWorkingThreads: "Appearance",
  workingShelf: "Shelves",
  dockShelves: "Shelves",
  projectColorsEnabled: "Projects",
  projectColorDisplay: "Projects",
};

// Keep a rule and its dependent edits together. Enabling it with a stale
// threshold could settle or archive threads before the user corrects it.
function savableFields(draft: SidebarSettingsValues, dirty: Map<keyof SidebarSettingsValues, number>) {
  const fields = new Map(dirty);
  if (configuredSnoozePresetError(draft.snoozePresets)) fields.delete("snoozePresets");
  if (draft.inactiveThreadsEnabled && !isValidInactiveAfterHours(draft.inactiveAfterHours)) {
    fields.delete("inactiveThreadsEnabled");
    fields.delete("inactiveAfterHours");
    fields.delete("keepUnreadThreadsActive");
  }
  if (draft.autoSettleInactive && !isValidAutoSettleAfterDays(draft.autoSettleAfterDays)) {
    fields.delete("autoSettleInactive");
    fields.delete("autoSettleAfterDays");
  }
  if (draft.autoArchiveSettled && !isValidAutoArchiveAfterDays(draft.autoArchiveAfterDays)) {
    fields.delete("autoArchiveSettled");
    fields.delete("autoArchiveAfterDays");
    fields.delete("autoArchiveIncludeSettled");
  }
  return fields;
}

/**
 * The plugin's settings page. Every change saves on its own, as bb's own
 * settings do; a value that fails validation shows why and is not sent.
 */
export function SidebarSettings() {
  const rpc = useRpc<typeof bbSidebarRpcContract>();
  const settleMotion = useSettleMotionOverride();
  const loadRequestSeq = useRef(0);
  const initialSettings = cachedSidebarSettings(rpc);
  const [saved, setSaved] = useState<SidebarSettingsValues>(initialSettings ?? DEFAULT_SIDEBAR_SETTINGS);
  const [draft, setDraft] = useState<SidebarSettingsValues>(initialSettings ?? DEFAULT_SIDEBAR_SETTINGS);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const savingRef = useRef(false);
  const mounted = useRef(true);
  const dirtyFields = useRef(new Map<keyof SidebarSettingsValues, number>());
  const editVersion = useRef(0);
  const refreshAfterSave = useRef(false);
  const mergeUnedited = (incoming: SidebarSettingsValues) => {
    const local = Object.fromEntries([...dirtyFields.current.keys()].map((key) => [key, draftRef.current[key]]));
    return { ...incoming, ...local };
  };
  const [loading, setLoading] = useState(initialSettings === null);
  const [saveFeedback, setSaveFeedback] = useState<{
    section: string;
    status: SaveStatus;
  } | null>(null);
  const statusFor = (section: string) => (saveFeedback?.section === section ? saveFeedback.status : undefined);

  useEffect(() => {
    if (saveFeedback?.status !== "saved") return;
    const timer = setTimeout(
      () => setSaveFeedback((current) => (current === saveFeedback ? null : current)),
      SAVED_VISIBLE_MS,
    );
    return () => clearTimeout(timer);
  }, [saveFeedback]);

  const load = useCallback(async () => {
    if (savingRef.current) {
      refreshAfterSave.current = true;
      return;
    }
    const seq = ++loadRequestSeq.current;
    try {
      const result = await rpc.call("getSidebarSettings", {});
      if (seq !== loadRequestSeq.current) return;
      const cached = cacheSidebarSettings(rpc, result);
      draftRef.current = mergeUnedited(cached);
      setSaved(cached);
      setDraft(draftRef.current);
    } catch (error) {
      if (seq !== loadRequestSeq.current) return;
      toast.error("Could not load sidebar settings", { description: errorDetail(error) });
    } finally {
      if (seq === loadRequestSeq.current) setLoading(false);
    }
  }, [rpc]);

  useEffect(() => {
    void load();
  }, [load]);
  useRealtime(SIDEBAR_SETTINGS_CHANNEL, () => {
    void load();
  });

  const inactiveHoursValid = isValidInactiveAfterHours(draft.inactiveAfterHours);
  const autoSettleDaysValid = isValidAutoSettleAfterDays(draft.autoSettleAfterDays);
  const autoArchiveDaysValid = isValidAutoArchiveAfterDays(draft.autoArchiveAfterDays);
  const snoozePresetsError = configuredSnoozePresetError(draft.snoozePresets);
  const snoozePreview = snoozePresetsError
    ? []
    : parseConfiguredSnoozePresets(draft.snoozePresets).map((preset) => preset.label);
  const update = <Key extends keyof SidebarSettingsValues>(key: Key, value: SidebarSettingsValues[Key]) => {
    // Keep the last edit last, so feedback follows the newest field actually sent.
    dirtyFields.current.delete(key);
    dirtyFields.current.set(key, ++editVersion.current);
    setDraft((current) => {
      const next = { ...current, [key]: value };
      draftRef.current = next;
      return next;
    });
  };

  const save = async () => {
    if (savingRef.current) return;
    savingRef.current = true;
    try {
      // Mounted edits keep the ordinary debounce after each reply. Once the
      // page unmounts, drain queued edits here: its effects can no longer save them.
      // Patch only dirty fields so other clients' edits survive.
      while (dirtyFields.current.size) {
        const sentVersions = savableFields(draftRef.current, dirtyFields.current);
        const lastKey = [...sentVersions.keys()].at(-1);
        if (!lastKey) break;
        const sent = { ...draftRef.current };
        const section =
          lastKey === "compactProjectIconOnly" && sent.threadDisplay === "full" && !sent.compactPinnedThreads
            ? "Shelves"
            : SECTION_BY_SETTING[lastKey];
        if (!isValidInactiveAfterHours(sent.inactiveAfterHours))
          sent.inactiveAfterHours = DEFAULT_SIDEBAR_SETTINGS.inactiveAfterHours;
        if (!isValidAutoSettleAfterDays(sent.autoSettleAfterDays))
          sent.autoSettleAfterDays = DEFAULT_SIDEBAR_SETTINGS.autoSettleAfterDays;
        if (!isValidAutoArchiveAfterDays(sent.autoArchiveAfterDays))
          sent.autoArchiveAfterDays = DEFAULT_SIDEBAR_SETTINGS.autoArchiveAfterDays;
        const patch = Object.fromEntries([...sentVersions.keys()].map((key) => [key, sent[key]]));
        loadRequestSeq.current += 1;
        if (mounted.current) setSaveFeedback({ section, status: "saving" });
        try {
          const result = await rpc.call("updateSidebarSettings", patch);
          const cached = cacheSidebarSettings(rpc, result);
          for (const [key, version] of sentVersions) {
            if (dirtyFields.current.get(key) === version) dirtyFields.current.delete(key);
          }
          draftRef.current = mergeUnedited(cached);
          if (mounted.current) {
            setSaved(cached);
            setDraft(draftRef.current);
            setSaveFeedback({ section, status: "saved" });
            break;
          }
        } catch (error) {
          if (mounted.current) setSaveFeedback({ section, status: "error" });
          toast.error("Could not save sidebar settings", { description: errorDetail(error) });
          break;
        }
      }
    } finally {
      savingRef.current = false;
      if (refreshAfterSave.current && mounted.current) {
        refreshAfterSave.current = false;
        void load();
      }
    }
  };
  const saveRef = useRef(save);
  saveRef.current = save;
  const pendingSave = !loading && savableFields(draft, dirtyFields.current).size > 0;
  const pendingSaveRef = useRef(pendingSave);
  pendingSaveRef.current = pendingSave;

  useEffect(() => {
    if (!pendingSave) return;
    const timer = setTimeout(() => void saveRef.current(), SAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [draft, saved, pendingSave]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      loadRequestSeq.current += 1;
      if (pendingSaveRef.current) void saveRef.current();
    };
  }, []);

  if (loading) {
    return (
      <SettingsList>
        <SettingsListMessage>Loading settings…</SettingsListMessage>
      </SettingsList>
    );
  }

  return (
    <div className="max-w-3xl space-y-6 pb-4">
      <AppearanceSettings
        draft={draft}
        update={update}
        status={statusFor("Appearance")}
        settleWithReducedMotion={settleMotion.enabled}
        onSettleMotionChange={(value) => {
          const saved = settleMotion.save(value);
          setSaveFeedback({ section: "Appearance", status: saved ? "saved" : "error" });
        }}
      />
      <ShelfSettings
        draft={draft}
        update={update}
        status={statusFor("Shelves")}
        inactiveHoursValid={inactiveHoursValid}
        snoozePresetsError={snoozePresetsError}
        snoozePreview={snoozePreview}
      />
      <AutomationSettings
        draft={draft}
        update={update}
        status={statusFor("Automation")}
        autoSettleDaysValid={autoSettleDaysValid}
        autoArchiveDaysValid={autoArchiveDaysValid}
      />
      <ChildThreadSettings draft={draft} update={update} status={statusFor("Child threads")} />
      <ProjectAppearanceSection draft={draft} update={update} status={statusFor("Projects")} />
      <DeviceSettings
        status={statusFor("This device")}
        onSaved={() => setSaveFeedback({ section: "This device", status: "saved" })}
      />
    </div>
  );
}
