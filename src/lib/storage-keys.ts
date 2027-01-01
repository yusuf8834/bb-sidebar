// Lower priorities are evicted first. Existing keys and versions are durable.
export const STORAGE_KEYS = {
  // Runtime start stamps for duration labels.
  workingSince: { key: "bb-sidebar:working-since:v1", evictionPriority: 10 },
  dismissedLimits: { key: "bb-sidebar:dismissed-limits:v1", evictionPriority: 45 },
  // Last RPC inbox order.
  inboxOrder: { key: "bb-sidebar:inbox-order-cache:v1", evictionPriority: 20 },
  // Last RPC lifecycle rows.
  lifecycle: { key: "bb-sidebar:lifecycle-cache:v1", evictionPriority: 30 },
  // Expanded child parent IDs.
  childExpansion: { key: "bb-sidebar:child-expansion:v1", evictionPriority: 40 },
  // Collapsed project IDs.
  projectCollapse: { key: "bb-sidebar:project-collapse:v1", evictionPriority: 50 },
  // Selected projects in this window's session storage; empty means all.
  projectScope: { key: "bb-sidebar:project-scope:v1", evictionPriority: 85 },
  // Selected machines in this window's session storage; empty means all.
  machineScope: { key: "bb-sidebar:machine-scope:v1", evictionPriority: 84 },
  recentFilters: { key: "bb-sidebar:last-filter:v1", evictionPriority: 83 },
  pinnedFilters: { key: "bb-sidebar:pinned-filters:v1", evictionPriority: 87 },
  // Project shortcuts saved on this device, in pin order.
  pinnedProjects: { key: "bb-sidebar:pinned-projects:v1", evictionPriority: 90 },
  // Machine shortcuts saved on this device, in pin order.
  pinnedMachines: { key: "bb-sidebar:pinned-machines:v1", evictionPriority: 89 },
  // Project slots in the Active shelf's project view, on this device.
  projectOrder: { key: "bb-sidebar:project-order:v1", evictionPriority: 88 },
  environmentCollapse: { key: "bb-sidebar:environment-collapse:v1", evictionPriority: 55 },
  environmentGrouping: { key: "bb-sidebar:environment-grouping:v1", evictionPriority: 71 },
  // Whether a project with one Active thread still gets a header.
  singleThreadProjectGrouping: { key: "bb-sidebar:single-thread-project-grouping:v1", evictionPriority: 72 },
  // Shelf disclosure booleans.
  shelfExpansion: { key: "bb-sidebar:shelf-expansion:v1", evictionPriority: 60 },
  // Evict after both upgrade signals (shelfExpansion and activeSort) to avoid replaying a dismissal.
  whatsNew: { key: "bb-sidebar:whats-new:v1", evictionPriority: 71 },
  randomSettleNotice: { key: "bb-sidebar:random-settle-notice:v1", evictionPriority: 73 },
  settleWithReducedMotion: { key: "bb-sidebar:settle-with-reduced-motion:v1", evictionPriority: 76 },
  // Active shelf sort mode and project grouping.
  activeSort: { key: "bb-sidebar:active-sort:v1", evictionPriority: 70 },
  // Last RPC sidebar settings.
  settings: { key: "bb-sidebar:settings-cache:v1", evictionPriority: 80 },
  // Read-only legacy project grouping migration.
  activeGrouping: { key: "bb-sidebar:active-grouping:v1", evictionPriority: 65 },
  // Machine selected for port links on this device.
  portLinkHost: { key: "bb-sidebar:port-link-host:v1", evictionPriority: 75 },
} as const;

export const PLUGIN_STORAGE_KEYS = Object.values(STORAGE_KEYS)
  .sort((a, b) => a.evictionPriority - b.evictionPriority)
  .map(({ key }) => key);
