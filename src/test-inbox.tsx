import { afterEach, beforeEach, vi } from "vitest";
import { fireEvent, screen, within } from "@testing-library/react";
import { loadPluginApp } from "@get-bb/plugin-sdk/testing/app";
import type { useSdk } from "@get-bb/plugin-sdk/app";
import { makeThreadResponse } from "@get-bb/plugin-sdk/testing";
import { renderSlot, type TestSlotOptions } from "./test-slot";
import type { PluginSidebarThread, PluginSidebarThreadsState } from "@get-bb/plugin-sdk";
import { deferred, sidebarThread } from "./test-fixtures";
import { STORAGE_KEYS } from "./lib/storage-keys";
import type { SidebarProvider } from "./ProviderGlyph";

export { toastMocks } from "./test-toasts";

export function stubIntersectionObservers() {
  const observers = new Map<Element, TestIntersectionObserver>();
  const instances: TestIntersectionObserver[] = [];
  class TestIntersectionObserver {
    private elements = new Set<Element>();

    constructor(readonly callback: (entries: Array<{ target: Element; isIntersecting: boolean }>) => void) {
      instances.push(this);
    }

    observe(element: Element) {
      this.elements.add(element);
      observers.set(element, this);
    }

    unobserve(element: Element) {
      this.elements.delete(element);
      if (observers.get(element) === this) observers.delete(element);
    }

    disconnect = vi.fn(() => {
      for (const element of this.elements) this.unobserve(element);
    });
  }
  vi.stubGlobal("IntersectionObserver", TestIntersectionObserver);
  return {
    observers,
    instances,
    notify(element: Element, isIntersecting: boolean) {
      const observer = observers.get(element);
      if (!observer) throw new Error("The row has no active IntersectionObserver");
      observer.callback([{ target: element, isIntersecting }]);
    },
  };
}

Object.defineProperty(Element.prototype, "scrollIntoView", {
  configurable: true,
  value: vi.fn(),
});
Object.defineProperty(Document.prototype, "elementFromPoint", {
  configurable: true,
  value: vi.fn(),
});

/**
 * Presses `row` and drags it `toY` pixels down onto `target`, the element
 * under the pointer. Release with `drop()`.
 */
export function startDrag(row: Element, target: Element, toY = 30) {
  vi.mocked(document.elementFromPoint).mockReturnValue(target);
  fireEvent.pointerDown(row, { button: 0, clientX: 20, clientY: 0, pointerId: 1 });
  fireEvent.pointerMove(window, { buttons: 1, clientX: 20, clientY: toY, pointerId: 1 });
  return { drop: () => fireEvent.pointerUp(window, { clientX: 20, clientY: toY, pointerId: 1 }) };
}

// Load through the harness so the plugin's `@get-bb/plugin-sdk/app` import binds
// to the test runtime; importing the component directly would bind it to an
// empty runtime first.
import type { RowContextMenu as RowContextMenuType } from "./RowContextMenu";
export let app: Awaited<ReturnType<typeof loadPluginApp>>;
export let inbox: (typeof app.threadLists)[number];
export let sidebarSettings: (typeof app.settingsSections)[number];
let RowContextMenu: typeof RowContextMenuType;

export async function loadInboxApp({ cachedLifecycle = true } = {}) {
  // Most UI tests interact with a ready list on the first paint. Tests for the
  // initial read start without this saved answer.
  if (cachedLifecycle) beforeEach(() => localStorage.setItem(STORAGE_KEYS.lifecycle.key, "[]"));
  afterEach(resetInboxMocks);
  if (app) return;
  app = await loadPluginApp(() => import("../app"));
  ({ RowContextMenu } = await import("./RowContextMenu"));
  inbox = app.threadLists[0]!;
  sidebarSettings = app.settingsSections[0]!;
}
export function PolicyMenu({
  selected,
  actions = {},
}: {
  selected: PluginSidebarThread;
  actions?: Omit<Parameters<typeof RowContextMenu>[0], "thread" | "children">;
}) {
  return (
    <RowContextMenu thread={selected} {...actions}>
      <button>Policy row</button>
    </RowContextMenu>
  );
}

/** A settle that found no runtime loaded and no terminals to report. */
export const SETTLED_NOTHING = {
  closedTerminals: 0,
  keptTerminals: 0,
  stoppedRuntime: false,
};

export { DEFAULT_SIDEBAR_SETTINGS as defaultSidebarSettings } from "./sidebar-settings-values";

let nextPinnedKey = 0;

export function thread(overrides: Partial<PluginSidebarThread> = {}): PluginSidebarThread {
  return sidebarThread({
    // Confirmed pins carry keys in canonical BB; explicit null models a provisional pin.
    ...(overrides.isPinned ? { pinnedAt: 100, pinSortKey: `U${String(nextPinnedKey++).padStart(6, "0")}U` } : {}),
    ...overrides,
    href: overrides.href ?? `/projects/${overrides.projectId ?? "proj_1"}/threads/${overrides.id ?? "thr_1"}`,
  });
}

function provider(id: string, displayName: string, logoUrl: string | null): SidebarProvider {
  return {
    id,
    pluginId: `provider-${id}`,
    displayName,
    available: true,
    completedTurnDisplay: "collapse",
    maintenance: {
      health: true,
      usage: false,
      installation: true,
    },
    logoUrl,
    capabilities: {
      modelCatalogScope: "workspace",
      permissionModes: ["full"],
      supportsFork: true,
      supportsNativeUserQuestion: false,
      supportsServiceTier: false,
      supportsSessionRewind: true,
      supportsThreadArchive: false,
      supportsThreadRename: false,
    },
    composerActions: [],
  };
}

export const defaultProviders = [
  provider("codex", "Codex", "/api/v1/system/providers/codex/logo"),
  provider("claude-code", "Claude Code", "/api/v1/system/providers/claude-code/logo"),
];

export const listProps = {
  // Required from SDK 0.6.202 (bb 0.50.2 nightlies); a getter, so importing this module needs no DOM.
  get experimental_scrollElement(): HTMLElement {
    return document.body;
  },
  activeThreadId: null,
  activeProjectId: null,
  isCompactViewport: false,
  onNavigate: () => {},
  searchQuery: "",
  Original: () => null,
};

/** Top-level row links. Child rows are links too, but bb's shortcuts skip them. */
export function rowLinks(scope: HTMLElement = document.body) {
  return within(scope)
    .getAllByRole("link")
    .filter((link) => link.hasAttribute("data-sidebar-thread-shortcut-target"));
}

type InboxOptions = Omit<TestSlotOptions, "sidebarThreads" | "threads" | "projects"> & {
  threads: PluginSidebarThreadsState["threads"];
  projects?: PluginSidebarThreadsState["projects"];
};

/** Ready thread list with an empty lifecycle store. Leave SDK providers untouched unless supplied. */
export function renderReadyInbox({
  threads,
  projects = [{ id: "proj_1", name: "bb", isPersonal: false, href: "", settingsHref: "" }],
  rpc,
  ...options
}: InboxOptions) {
  return renderSlot(inbox, listProps, {
    ...options,
    sidebarThreads: { status: "ready", threads, projects },
    rpc: { listLifecycle: () => ({ rows: [] }), ...rpc },
  });
}

/** The common list view with Codex and Claude Code available. */
export function render(threads: PluginSidebarThread[], projects?: InboxOptions["projects"]) {
  return renderReadyInbox({ threads, projects, providers: { status: "ready", providers: defaultProviders } });
}

/**
 * The card's trailing slot and the two spans it stacks: the status, and the
 * park actions that replace it on a hover device. On touch both stay put, so
 * the tests need each span separately.
 */
export function statusSlotParts(row: HTMLElement, statusText: string) {
  const status = within(row).getByText(statusText);
  const statusWrapper = status.parentElement!;
  const slot = statusWrapper.parentElement!;
  return {
    status,
    statusWrapper,
    slot,
    actions: slot.lastElementChild as HTMLElement,
  };
}

/**
 * Controls nested inside other controls. A `<button>` inside an `<a>` is
 * invalid interactive nesting and breaks keyboard behaviour, so every row that
 * mixes a navigation target with its own buttons must report none.
 */
export function nestedInteractiveControls(root: HTMLElement): string[] {
  return Array.from(root.querySelectorAll("a a, a button, button a, button button")).map(
    (element) => element.outerHTML,
  );
}

export { deferred };

type PinnedOrderResponse = Awaited<ReturnType<ReturnType<typeof useSdk>["threads"]["reorderPinned"]>>;

/**
 * bb's reply to `threads.reorderPinned`: the pinned threads in their new
 * order. The sidebar reads only `id` and `pinnedAt` from these list rows.
 */
export function pinnedOrderResponse(ids: readonly string[]): PinnedOrderResponse {
  return ids.map((id, index) => makeThreadResponse({ id, pinnedAt: index + 1 })) as unknown as PinnedOrderResponse;
}

/** What the inbox asked bb's `threads.reorderPinned` to do, in call order. */
export function pinnedReorders(rendered: { sdkCalls: ReadonlyArray<{ method: string; args: readonly unknown[] }> }) {
  return rendered.sdkCalls.filter((call) => call.method === "threads.reorderPinned").map((call) => call.args[0]);
}

function resetInboxMocks() {
  nextPinnedKey = 0;
  vi.mocked(document.elementFromPoint).mockReset();
}

type ParkingAction = "settle" | "snooze" | "park";
export const parkingActions: readonly ParkingAction[] = ["settle", "snooze", "park"];

export async function parkFromCard(row: HTMLElement, action: ParkingAction) {
  if (action === "settle") {
    fireEvent.click(within(row).getByRole("button", { name: "Settle thread" }));
  } else {
    fireEvent.keyDown(within(row).getByRole("combobox", { name: "Snooze thread" }), { key: "Enter" });
    fireEvent.click(
      await screen.findByRole("option", {
        name: action === "park" ? "Park thread" : "1 hour",
      }),
    );
  }
}

export async function parkFromMenu(row: HTMLElement, action: ParkingAction) {
  fireEvent.contextMenu(row);
  const menu = await screen.findByRole("menu", { name: "Thread actions" });
  if (action === "snooze") {
    fireEvent.click(within(menu).getByText("Snooze"));
    fireEvent.click(await screen.findByRole("menuitem", { name: "1 hour" }));
  } else {
    fireEvent.click(within(menu).getByText(action === "park" ? "Park thread" : "Settle"));
  }
}
