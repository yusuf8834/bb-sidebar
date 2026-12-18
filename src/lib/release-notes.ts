import type { IconName } from "../components/Icon";

// For a release worth announcing, replace the list and set the matching GitHub
// tag version. Leave both alone for maintenance releases.
export const releaseVersion = "0.3.24";

export const releaseChanges: { icon: IconName; title: string; description: string }[] = [
  {
    icon: "Pin",
    title: "Bring back a filter",
    description: "After Reset, open All projects to restore one of your last three filters or pin it for later.",
  },
  {
    icon: "Mention",
    title: "Mention a shelved thread",
    description: "Drag a Settled, Parked or Snoozed thread into the composer. It stays on its shelf.",
  },
  {
    icon: "Clock",
    title: "Find threads after snooze",
    description: "Woken threads stay in Active until you open them or dismiss the Woke marker.",
  },
];
