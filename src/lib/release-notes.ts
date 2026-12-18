import type { IconName } from "../components/Icon";

// For a release worth announcing, replace the list and set the matching GitHub
// tag version. Leave both alone for maintenance releases.
export const releaseVersion = "0.3.25";

export const releaseChanges: { icon: IconName; title: string; description: string }[] = [
  {
    icon: "Pin",
    title: "Keep your pins",
    description: "Park or snooze a pinned thread. It returns to its spot in Pinned when it wakes or you resume it.",
  },
  {
    icon: "Check",
    title: "Cancel Archive safely",
    description: "If you cancel Archive or it fails, the thread and its children keep their agent sessions.",
  },
  {
    icon: "Clock",
    title: "Scheduled Continue",
    description: "Pinned threads wait in Snoozed and return to their spot at send time or if you cancel.",
  },
  {
    icon: "Megaphone",
    title: "Reopen these notes",
    description: "Find What’s new anytime in Settings → BB Sidebar → This device.",
  },
];
