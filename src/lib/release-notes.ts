import type { IconName } from "../components/Icon";

interface Release {
  version: string;
  changes: { icon: IconName; title: string; description: string }[];
}

// Prepend new announcements here and keep the ten most recent. See AGENTS.md.
export const releaseHistory: Release[] = [
  {
    version: "0.3.30",
    changes: [
      {
        icon: "Check",
        title: "Settle from a compact row",
        description:
          "Hover over a one-line thread and the Settle button takes the place of its provider icon. Touch screens show both.",
      },
      {
        icon: "CircleQuestion",
        title: "Cleaner rows in dark mode",
        description: "Child threads that need you no longer have a curved amber edge. The amber background stays.",
      },
    ],
  },
  {
    version: "0.3.29",
    changes: [
      {
        icon: "ArrowUpDown",
        title: "Sort within projects",
        description:
          "Keep project headings with any sort order. Choose Last status change to bring recent runs to the top without moving threads when you read or rename them.",
      },
      {
        icon: "Terminal",
        title: "Shelf actions in the command palette",
        description:
          "Search for BB Sidebar to park, snooze or settle the open thread, or bring it back. You can also set keyboard shortcuts.",
      },
      {
        icon: "FolderGit",
        title: "Reuse project colors",
        description: "In the Color setting, click a swatch to reuse a color you’ve saved for another project.",
      },
    ],
  },
  {
    version: "0.3.28",
    changes: [
      {
        icon: "ArrowUpDown",
        title: "Drag to organize threads",
        description:
          "Drag a thread onto another to make it a child, or move past the midpoint to reorder in a manually sorted list. Pull a child back into Active or Pinned to preview where it will land.",
      },
      {
        icon: "Meditation",
        title: "Smoother Settle animations",
        description: "Shorter animations now play a little slower, making them easier to follow.",
      },
    ],
  },
  {
    version: "0.3.27",
    changes: [
      {
        icon: "ListTodo",
        title: "Reorganized sidebar settings",
        description: "Snooze shortcuts are now under Shelves. Automatic settling and archiving are under Automation.",
      },
      {
        icon: "Meditation",
        title: "Settle animations with Reduce Motion",
        description: "In Appearance, you can turn on Settle animations for this device while keeping Reduce Motion on.",
      },
      {
        icon: "Check",
        title: "More reliable autosave",
        description: "Your other changes still save if a snooze shortcut or time limit is invalid.",
      },
    ],
  },
  {
    version: "0.3.26",
    changes: [
      {
        icon: "CircleQuestion",
        title: "Questions and failures stay visible",
        description:
          "Questions, unread errors and failed sends keep a thread in Active, even when a child thread needs attention.",
      },
      {
        icon: "Clock",
        title: "Restored threads stay in view",
        description: "Wake, resume or un-settle a thread and it stays out of Inactive until you open it.",
      },
      {
        icon: "ArrowTurnBackward",
        title: "Safer Undo",
        description: "If you park a thread and then snooze it, the earlier Undo won’t cancel the snooze.",
      },
      {
        icon: "Meditation",
        title: "Eight Settle animations",
        description: "Random is the default. Choose a favorite in Settings → BB Sidebar → Appearance.",
      },
      {
        icon: "FolderGit",
        title: "Remove projects in bb",
        description: "To remove a project, right-click a thread and choose Project → Project settings.",
      },
    ],
  },
  {
    version: "0.3.25",
    changes: [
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
    ],
  },
  {
    version: "0.3.24",
    changes: [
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
    ],
  },
  {
    version: "0.3.23",
    changes: [
      {
        icon: "Computer",
        title: "Filter by machine",
        description: "Use the project picker to filter threads by machine or pin a machine for quick access.",
      },
      {
        icon: "Plus",
        title: "Start a thread in a project",
        description: "Right-click a project or thread and choose New thread to start in the same project.",
      },
      {
        icon: "MailOpen",
        title: "Clear unread badges on Settle",
        description: "Settling a thread marks it and its subthreads read. Undo restores their unread state.",
      },
    ],
  },
  {
    version: "0.3.22",
    changes: [
      {
        icon: "Mail",
        title: "Keep unread threads in Active",
        description: "Unread threads stay in Active by default. Change this under Shelves → Inactive shelf.",
      },
    ],
  },
  {
    version: "0.3.21",
    changes: [
      {
        icon: "GitBranch",
        title: "Settle local work",
        description: "Quiet threads can now settle automatically in Git workspaces without a remote.",
      },
    ],
  },
];

export const releaseVersion = releaseHistory[0].version;
