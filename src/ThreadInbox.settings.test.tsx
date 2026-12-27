import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderSlot } from "./test-slot";
import { cacheSidebarSettings } from "./sidebar-settings";
import {
  renderReadyInbox,
  sidebarSettings,
  defaultSidebarSettings,
  thread,
  deferred,
  loadInboxApp,
} from "./test-inbox";

await loadInboxApp();

describe("sidebar settings", () => {
  it("keeps project colors off once turned off and ignores the removed archive preview settings", async () => {
    localStorage.setItem("bb-sidebar:shelf-expansion:v1", JSON.stringify({ settled: true, archived: true }));
    let settings = {
      ...defaultSidebarSettings,
      inactiveThreadsEnabled: false,
      projectColorsEnabled: false,
      projectColorDisplay: "all" as const,
      archivedShelfEnabled: true,
    };
    // A user who turned colors off has them cached that way before settings load.
    cacheSidebarSettings({}, settings);
    const rendered = renderReadyInbox({
      threads: [
        thread({ id: "live", title: "Live work" }),
        thread({ id: "done", title: "Settled work" }),
        thread({ id: "old", title: "Old work", isArchived: true, archivedAt: 500 }),
      ],
      rpc: {
        getSidebarSettings: () => settings,
        listLifecycle: () => ({ rows: [{ threadId: "done", settledAt: 200, snoozedUntil: null, snoozedAt: null }] }),
        getProjectColors: () => ({ colors: {} }),
      },
    });
    await screen.findByText("Live work");
    const settledShelf = await screen.findByRole("region", { name: "Settled" });
    await within(settledShelf).findByText("Settled work");
    expect(within(settledShelf).queryByRole("button", { name: "Archive thread" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Archived" })).toBeNull();
    expect(document.querySelector("[data-project-stripe]")).toBeNull();
    expect(rendered.rpcCalls.some((call) => call.method === "getProjectColors")).toBe(false);
    expect(screen.queryByRole("button", { name: "Archive all settled threads" })).toBeNull();
    settings = { ...settings, projectColorsEnabled: true };
    await rendered.experimental_invalidateRpc(["sidebar-settings"]);
    expect(screen.queryByText("Old work")).toBeNull();
    expect(within(settledShelf).queryByRole("button", { name: "Archive thread" })).toBeNull();
    await waitFor(() => expect(document.querySelector("[data-project-stripe]")).not.toBeNull());
    settings = { ...settings, projectColorsEnabled: false };
    await rendered.experimental_invalidateRpc(["sidebar-settings"]);
    await waitFor(() => expect(screen.queryByRole("region", { name: "Archived" })).toBeNull());
    expect(within(settledShelf).queryByRole("button", { name: "Archive thread" })).toBeNull();
    expect(within(settledShelf).getByText("Settled work")).toBeDefined();
    expect(document.querySelector("[data-project-stripe]")).toBeNull();
  });

  it("uses one continuous stripe for a project group and refreshes its custom color", async () => {
    localStorage.setItem("bb-sidebar:active-sort:v1", "project");
    let colors = { proj_1: "#123456" };
    const rendered = renderReadyInbox({
      threads: [thread({ id: "a", title: "First" }), thread({ id: "b", title: "Second" })],
      projects: [{ id: "proj_1", name: "add_on", isPersonal: false, href: "", settingsHref: "" }],
      rpc: {
        getSidebarSettings: () => ({
          ...defaultSidebarSettings,
          projectColorsEnabled: true,
          projectColorDisplay: "all",
          inactiveThreadsEnabled: false,
        }),
        getProjectColors: () => ({ colors }),
      },
    });
    const group = await screen.findByRole("region", { name: "add_on project" });
    await waitFor(() =>
      expect(
        (group.querySelector("[data-project-stripe]") as HTMLElement)?.style.getPropertyValue("--bb-sidebar-project"),
      ).toBe("#123456"),
    );
    expect(group.querySelectorAll("[data-project-stripe]")).toHaveLength(1);
    expect(within(group).getByRole("list").querySelector("[data-project-stripe]")).toBeNull();
    colors = { proj_1: "#fedcba" };
    await rendered.experimental_invalidateRpc(["project-colors"]);
    await waitFor(() =>
      expect(
        (group.querySelector("[data-project-stripe]") as HTMLElement).style.getPropertyValue("--bb-sidebar-project"),
      ).toBe("#fedcba"),
    );
    fireEvent.click(within(group).getByRole("button", { name: "add_on (2)" }));
    expect(group.querySelectorAll("[data-project-stripe]")).toHaveLength(1);
  });

  it("limits stripes by display mode while keeping all project names colored", async () => {
    localStorage.setItem("bb-sidebar:active-sort:v1", "project");
    localStorage.setItem("bb-sidebar:single-thread-project-grouping:v1", "false");
    localStorage.setItem("bb-sidebar:shelf-expansion:v1", JSON.stringify({ settled: true, archived: true }));
    let settings = {
      ...defaultSidebarSettings,
      projectColorsEnabled: true,
      inactiveThreadsEnabled: false,
      threadDisplay: "compact-working" as const,
      compactWorkingThreads: true,
    };
    const rendered = renderReadyInbox({
      threads: [
        thread({ id: "a", projectId: "group", title: "First grouped" }),
        thread({ id: "b", projectId: "group", title: "Second grouped" }),
        thread({ id: "single", projectId: "single", title: "Full card" }),
        thread({
          id: "busy",
          projectId: "busy",
          title: "Compact card",
          indicator: "runtime",
          indicatorLabel: "Working",
        }),
        thread({ id: "settled", projectId: "settled", title: "Settled row" }),
      ],
      projects: ["group", "single", "busy", "settled"].map((id) => ({
        id,
        name: id,
        isPersonal: false,
        href: "",
        settingsHref: "",
      })),
      rpc: {
        getSidebarSettings: () => settings,
        getProjectColors: () => ({ colors: {} }),
        listLifecycle: () => ({
          rows: [{ threadId: "settled", settledAt: 200, snoozedUntil: null, snoozedAt: null }],
        }),
      },
    });
    const group = await screen.findByRole("region", { name: "group project" });
    await screen.findByText("Settled row");
    const assertColor = (element: Element, showStripe: boolean) => {
      expect(element.querySelectorAll("[data-project-stripe]")).toHaveLength(showStripe ? 1 : 0);
      expect(element.querySelector(".bb-sidebar-project-name")).not.toBeNull();
      expect(element.querySelector(".bb-sidebar-project-monogram")).not.toBeNull();
    };
    const row = (title: string) => screen.getByText(title).closest("li")!;
    await waitFor(() => expect(row("Compact card").querySelector(".h-8")).not.toBeNull());
    for (const display of ["all", "full", "grouped", "none"] as const) {
      settings = { ...settings, projectColorDisplay: display };
      await rendered.experimental_invalidateRpc(["sidebar-settings"]);
      await waitFor(() => {
        assertColor(group, display !== "none");
        assertColor(row("Full card"), display === "all" || display === "full");
        assertColor(row("Compact card"), display === "all");
        assertColor(row("Settled row"), display === "all");
      });
      expect(within(group).getByRole("list").querySelector("[data-project-stripe]")).toBeNull();
      fireEvent.click(within(group).getByRole("button", { name: "group (2)" }));
      assertColor(group, display === "all" || display === "grouped");
      fireEvent.click(within(group).getByRole("button", { name: "group (2)" }));
    }
    fireEvent.keyDown(screen.getByRole("button", { name: /Sort active threads/ }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("checkbox", { name: "Group by project" }));
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("region", { name: "group project" })).toBeNull());
    expect(document.querySelector("[data-project-stripe]")).toBeNull();
    for (const title of ["First grouped", "Second grouped", "Full card", "Compact card", "Settled row"]) {
      assertColor(row(title), false);
    }
    settings = { ...settings, projectColorsEnabled: false };
    await rendered.experimental_invalidateRpc(["sidebar-settings"]);
    await waitFor(() => expect(document.querySelector(".bb-sidebar-project-name")).toBeNull());
    expect(document.querySelector("[data-project-stripe]")).toBeNull();
    expect(document.querySelector(".bb-sidebar-project-monogram")).toBeNull();
  });

  it("saves the color switch and lets users choose and reset a project's color", async () => {
    let saved = { ...defaultSidebarSettings, projectColorsEnabled: false, projectColorDisplay: "all" as const };
    let colors: Record<string, string> = {};
    const setProjectColor = vi.fn((input: unknown) => {
      const { projectId, color } = input as { projectId: string; color: string | null };
      if (color === null) delete colors[projectId];
      else colors = { ...colors, [projectId]: color };
      return { ok: true };
    });
    renderSlot(
      sidebarSettings,
      {},
      {
        rpc: {
          getSidebarSettings: () => saved,
          updateSidebarSettings: (input) => {
            saved = { ...saved, ...(input as Partial<typeof saved>) };
            return saved;
          },
          listProjects: () => ({ projects: [{ id: "proj_other", name: "other" }] }),
          listProjectIconSettings: () => ({
            projects: [{ id: "proj_1", name: "add_on", customPath: null, customUploadName: null }],
          }),
          getProjectColors: () => ({ colors }),
          setProjectColor,
          listLifecycle: () => ({ rows: [] }),
        },
      },
    );
    const toggle = await screen.findByRole("switch", { name: "Project colors" });
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    expect(screen.queryByRole("combobox", { name: "Show project stripes in" })).toBeNull();
    expect(screen.queryByRole("switch", { name: "Archived shelf" })).toBeNull();
    vi.useFakeTimers();
    fireEvent.click(toggle);
    const colorDisplay = screen.getByRole("combobox", { name: "Show project stripes in" });
    expect(colorDisplay).toHaveProperty("value", "all");
    fireEvent.keyDown(colorDisplay, { key: "Enter" });
    expect(screen.getAllByRole("option").map((option) => option.getAttribute("aria-label"))).toEqual([
      "Full and collapsed mode",
      "Full mode only",
      "Grouped projects only",
      "No stripes",
    ]);
    fireEvent.click(screen.getByRole("option", { name: "Grouped projects only" }));
    await act(async () => vi.advanceTimersByTimeAsync(500));
    expect(saved).toMatchObject({ projectColorsEnabled: true, projectColorDisplay: "grouped" });
    fireEvent.click(toggle);
    expect(screen.queryByRole("combobox", { name: "Show project stripes in" })).toBeNull();
    await act(async () => vi.advanceTimersByTimeAsync(500));
    expect(saved.projectColorsEnabled).toBe(false);
    vi.useRealTimers();
    fireEvent.click(toggle);
    expect(screen.getByRole("combobox", { name: "Show project stripes in" })).toHaveProperty("value", "grouped");
    const picker = await screen.findByLabelText("Project color");
    fireEvent.change(picker, { target: { value: "#13579b" } });
    fireEvent.click(screen.getByRole("button", { name: "Save color" }));
    await waitFor(() => expect(setProjectColor).toHaveBeenCalledWith({ projectId: "proj_1", color: "#13579b" }));
    const reset = await screen.findByRole("button", { name: "Reset color" });
    await waitFor(() => expect(reset).toHaveProperty("disabled", false));
    colors = { ...colors, proj_other: "#2255ee", proj_removed: "#ff8800" };
    fireEvent.click(reset);
    await waitFor(() => expect(setProjectColor).toHaveBeenCalledWith({ projectId: "proj_1", color: null }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Reset color" })).toBeNull());
    const swatch = await screen.findByRole("button", { name: "Use #2255ee" });
    expect(screen.queryByRole("button", { name: "Use #ff8800" })).toBeNull();
    fireEvent.click(swatch);
    await waitFor(() => expect(setProjectColor).toHaveBeenCalledWith({ projectId: "proj_1", color: "#2255ee" }));
  });

  it("lists device hosts in settings and saves the local port-link choice", async () => {
    renderSlot(
      sidebarSettings,
      {},
      {
        sidebarThreads: {
          status: "ready",
          projects: [],
          threads: [
            thread({ host: { id: "host_local", name: "Local Mac", experimental_icon: "machine:laptop:apple" } }),
          ],
        },
        rpc: { getSidebarSettings: () => defaultSidebarSettings, listProjectIconSettings: () => ({ projects: [] }) },
      },
    );
    const select = await screen.findByLabelText("Open port links on");
    fireEvent.keyDown(select, { key: "Enter" });
    fireEvent.click(screen.getByRole("option", { name: "Local Mac" }));
    expect(localStorage.getItem("bb-sidebar:port-link-host:v1")).toBe("host_local");
    fireEvent.keyDown(select, { key: "Enter" });
    fireEvent.click(screen.getByRole("option", { name: "No machine" }));
    expect(localStorage.getItem("bb-sidebar:port-link-host:v1")).toBe("");
  });
  it("groups related controls and saves changes without a save button", async () => {
    let saved: typeof defaultSidebarSettings | null = null;
    renderSlot(
      sidebarSettings,
      {},
      {
        rpc: {
          getSidebarSettings: () => defaultSidebarSettings,
          updateSidebarSettings: (input) => {
            saved = { ...defaultSidebarSettings, ...(input as Partial<typeof defaultSidebarSettings>) };
            return saved;
          },
          listProjectIconSettings: () => ({
            projects: [
              {
                id: "proj_1",
                name: "Sidebar",
                customPath: null,
                customUploadName: null,
              },
            ],
          }),
        },
      },
    );

    expect((await screen.findAllByRole("heading", { level: 2 })).map((heading) => heading.textContent)).toEqual([
      "Appearance",
      "Shelves",
      "Automation",
      "Child threads",
      "Projects",
      "This device",
    ]);
    expect(screen.queryByRole("navigation", { name: "Settings sections" })).toBeNull();
    const shelves = screen.getByRole("region", { name: "Shelves" });
    expect(screen.queryByText("Experimental")).toBeNull();
    const display = within(screen.getByRole("region", { name: "Appearance" }));
    expect(display.getByRole("switch", { name: "Play Settle animations with Reduce Motion" })).toBeDefined();
    expect(within(shelves).getByLabelText("Snooze shortcuts")).toBeDefined();
    expect(
      within(screen.getByRole("region", { name: "Automation" })).getByRole("switch", {
        name: "Archive settled threads",
      }),
    ).toBeDefined();
    expect(within(shelves).getByRole("switch", { name: "Working shelf" })).toBeDefined();
    expect(within(shelves).queryByRole("switch", { name: "Archived shelf" })).toBeNull();
    const projects = screen.getByRole("region", { name: "Projects" });
    expect(within(projects).getByRole("switch", { name: "Project colors" })).toBeDefined();
    expect(await within(projects).findByLabelText("Project color")).toBeDefined();
    expect(within(projects).getByLabelText("Choose project icon image")).toBeDefined();
    expect(screen.queryByRole("button", { name: "Remove…" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Archiving" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Archive all settled threads" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Save changes" })).toBeNull();
    expect(screen.getByRole("switch", { name: "Inactive shelf" }).querySelector("span")?.className).toContain(
      "data-[state=checked]:translate-x-3",
    );
    // Off by default; its options appear once it is on.
    expect(screen.queryByRole("switch", { name: "Keep unread threads in Active" })).toBeNull();
    fireEvent.click(screen.getByRole("switch", { name: "Inactive shelf" }));
    expect(screen.getByRole("switch", { name: "Keep unread threads in Active" }).getAttribute("aria-checked")).toBe(
      "true",
    );
    expect(screen.getByRole("switch", { name: "Show children that need attention" }).getAttribute("aria-checked")).toBe(
      "true",
    );

    fireEvent.change(screen.getByLabelText("Snooze shortcuts"), {
      target: { value: "1h, Wait refresh=5h, Tonight=evening@20:00, Morning=tomorrow@08:30, Monday=next-week@10:00" },
    });
    fireEvent.click(screen.getByRole("switch", { name: "Show children that need attention" }));
    for (const [label, name] of [
      ["Child threads sort field", "Last activity"],
      ["Child threads sort direction", "Oldest first"],
      ["Child thread icon", "Colour circle"],
    ]) {
      fireEvent.keyDown(screen.getByLabelText(label), { key: "Enter" });
      fireEvent.click(screen.getByRole("option", { name }));
    }
    await waitFor(() =>
      expect(saved).toEqual({
        ...defaultSidebarSettings,
        snoozePresets: "1h, Wait refresh=5h, Tonight=evening@20:00, Morning=tomorrow@08:30, Monday=next-week@10:00",
        inactiveThreadsEnabled: true,
        showRunningChildrenWhenCollapsed: false,
        childSortField: "activity",
        childSortDirection: "ascending",
        childIconStyle: "disc",
      }),
    ); // The section edited last says it saved; the others stay quiet.
    await waitFor(() =>
      expect(within(screen.getByRole("region", { name: "Child threads" })).getByRole("status").textContent).toBe(
        "Saved",
      ),
    );
    expect(within(screen.getByRole("region", { name: "Shelves" })).getByRole("status").textContent).toBe("");
  });

  it("does not save invalid settings and previews valid snooze shortcuts", async () => {
    const settings = { ...defaultSidebarSettings, inactiveThreadsEnabled: true };
    const saves: unknown[] = [];
    renderSlot(
      sidebarSettings,
      {},
      {
        rpc: {
          getSidebarSettings: () => settings,
          updateSidebarSettings: (input) => {
            saves.push(input);
            return { ...settings, ...(input as Partial<typeof defaultSidebarSettings>) };
          },
          listProjectIconSettings: () => ({ projects: [] }),
        },
      },
    );
    const preview = () =>
      within(screen.getByRole("list", { name: "Snooze menu preview" }))
        .getAllByRole("listitem")
        .map((item) => item.textContent);

    const snoozeInput = await screen.findByLabelText("Snooze shortcuts");
    vi.useFakeTimers();
    fireEvent.change(snoozeInput, { target: { value: "later" } });
    expect(snoozeInput.getAttribute("aria-invalid")).toBe("true");
    expect(
      screen.getByText(
        "Use comma-separated durations or calendar times, such as 1h, Wait refresh=5h, evening@18:00, tomorrow@09:00, or next-week@09:00.",
      ),
    ).toBeDefined();

    fireEvent.change(snoozeInput, {
      target: { value: "15m, Lunch=3h" },
    });
    expect(preview()).toEqual(["15 minutes", "Lunch"]);

    fireEvent.change(snoozeInput, { target: { value: "tomorrow@25:00" } });
    expect(snoozeInput.getAttribute("aria-invalid")).toBe("true");
    fireEvent.change(snoozeInput, { target: { value: "Morning=tomorrow@08:30" } });
    expect(preview()).toEqual(["Morning"]);

    const inactiveHours = screen.getByLabelText("Hours before inactive");
    fireEvent.change(inactiveHours, { target: { value: "0" } });
    expect(inactiveHours.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByText("Enter a whole number from 1 to 720.")).toBeDefined();
    // Past the save delay, nothing invalid has been sent.
    await act(async () => vi.advanceTimersByTimeAsync(700));
    expect(saves).toEqual([{ snoozePresets: "Morning=tomorrow@08:30" }]);

    // Turning the rule off hides the values it no longer uses.
    fireEvent.click(screen.getByRole("switch", { name: "Inactive shelf" }));
    expect(screen.queryByLabelText("Hours before inactive")).toBeNull();
    expect(screen.queryByRole("switch", { name: "Keep unread threads in Active" })).toBeNull();
    await act(async () => vi.advanceTimersByTimeAsync(500));
    expect(saves).toHaveLength(2);
    expect(saves[1]).toEqual({
      inactiveThreadsEnabled: false,
      inactiveAfterHours: defaultSidebarSettings.inactiveAfterHours,
    });
  });

  it("uploads a project icon from the file picker", async () => {
    let upload: {
      projectId: string;
      filename: string;
      mimeType: string;
      contentBase64: string;
    } | null = null;
    renderSlot(
      sidebarSettings,
      {},
      {
        rpc: {
          getSidebarSettings: () => defaultSidebarSettings,
          listProjectIconSettings: () => ({
            projects: [
              {
                id: "proj_1",
                name: "Sidebar",
                customPath: null,
                customUploadName: null,
              },
            ],
          }),
          uploadProjectIcon: (input) => {
            upload = input as typeof upload;
            return {
              customPath: null,
              customUploadName: "brand.svg",
            };
          },
        },
      },
    );

    const picker = await screen.findByLabelText("Choose project icon image");
    fireEvent.change(picker, {
      target: {
        files: [new File(["<svg/>"], "brand.svg", { type: "image/svg+xml" })],
      },
    });
    await waitFor(() =>
      expect(upload).toEqual({
        projectId: "proj_1",
        filename: "brand.svg",
        mimeType: "image/svg+xml",
        contentBase64: "PHN2Zy8+",
      }),
    );
    expect(screen.getByText("Uploaded: brand.svg")).toBeDefined();
  });

  it("keeps a settings cache written before the child-thread settings", () => {
    const previous: Record<string, unknown> = {
      ...defaultSidebarSettings,
      inactiveThreadsEnabled: true,
      inactiveAfterHours: 12,
    };
    delete previous.childSortField;
    delete previous.childSortDirection;
    delete previous.childIconStyle;
    delete previous.projectColorDisplay;
    previous.projectColorsEnabled = true;
    window.localStorage.setItem("bb-sidebar:settings-cache:v1", JSON.stringify(previous));
    renderSlot(
      sidebarSettings,
      {},
      {
        rpc: {
          getSidebarSettings: () => new Promise(() => {}),
          listProjectIconSettings: () => ({ projects: [] }),
        },
      },
    );

    expect(screen.queryByText("Loading settings...")).toBeNull();
    expect(screen.getByRole("combobox", { name: "Show project stripes in" })).toHaveProperty("value", "all");
    expect((screen.getByLabelText("Hours before inactive") as HTMLInputElement).value).toBe("12");
    expect((screen.getByLabelText("Child threads sort field") as HTMLButtonElement).value).toBe("created");
    expect((screen.getByLabelText("Child thread icon") as HTMLButtonElement).value).toBe("disc");
  });

  it("preserves unsaved settings when a realtime refresh arrives", async () => {
    let remoteSettings = defaultSidebarSettings;
    const rendered = renderSlot(
      sidebarSettings,
      {},
      {
        rpc: {
          getSidebarSettings: () => remoteSettings,
          listProjectIconSettings: () => ({ projects: [] }),
        },
      },
    );

    const shortcuts = await screen.findByLabelText("Snooze shortcuts");
    fireEvent.change(shortcuts, { target: { value: "Local=45m" } });
    remoteSettings = { ...defaultSidebarSettings, inactiveAfterHours: 12 };

    await rendered.emitRealtime("sidebar-settings", {});

    expect((shortcuts as HTMLInputElement).value).toBe("Local=45m");
  });

  it("ignores an older project-icon load after a newer refresh", async () => {
    const older = deferred<{
      projects: Array<{
        id: string;
        name: string;
        customPath: null;
        customUploadName: null;
      }>;
    }>();
    let loads = 0;
    const rendered = renderSlot(
      sidebarSettings,
      {},
      {
        rpc: {
          getSidebarSettings: () => defaultSidebarSettings,
          listProjectIconSettings: () => {
            loads += 1;
            return loads === 1
              ? older.promise
              : {
                  projects: [
                    {
                      id: "new",
                      name: "Newest project",
                      customPath: null,
                      customUploadName: null,
                    },
                  ],
                };
          },
        },
      },
    );

    await waitFor(() => expect(loads).toBe(1));
    await rendered.emitRealtime("project-icons", {});
    expect(await screen.findByText("Newest project")).toBeDefined();

    older.resolve({
      projects: [
        {
          id: "old",
          name: "Stale project",
          customPath: null,
          customUploadName: null,
        },
      ],
    });
    await Promise.resolve();
    expect(screen.queryByText("Stale project")).toBeNull();
    expect(screen.getByText("Newest project")).toBeDefined();
  });

  it("keeps the appearance picker up to date without offering project removal", async () => {
    let name = "Sidebar";
    const slot = renderSlot(
      sidebarSettings,
      {},
      {
        rpc: {
          getSidebarSettings: () => defaultSidebarSettings,
          getProjectColors: () => ({ colors: {} }),
          listProjectIconSettings: () => ({
            projects: [{ id: "personal", name: "Personal", customPath: null, customUploadName: null }],
          }),
          listProjects: () => ({ projects: [{ id: "proj_1", name }] }),
        },
      },
    );

    const projects = await screen.findByRole("region", { name: "Projects" });
    const picker = await within(projects).findByRole("combobox", { name: "Project" });
    fireEvent.keyDown(picker, { key: "Enter" });
    expect(screen.getByRole("option", { name: "Sidebar" })).toBeDefined();
    fireEvent.click(screen.getByRole("option", { name: "Personal" }));
    name = "Renamed";
    await slot.behavior.experimental_invalidateRpc(["projects"]);
    fireEvent.keyDown(picker, { key: "Enter" });
    expect(await screen.findByRole("option", { name: "Renamed" })).toBeDefined();
    fireEvent.keyDown(screen.getByRole("listbox"), { key: "Escape" });
    expect(picker).toHaveProperty("value", "personal");
    expect(screen.queryByRole("region", { name: "Project management" })).toBeNull();
    expect(screen.queryByRole("combobox", { name: "Project to remove" })).toBeNull();
  });

  it("saves the Keep unread threads in Active toggle under Inactive shelf", async () => {
    const settings = { ...defaultSidebarSettings, inactiveThreadsEnabled: true };
    let saved: typeof defaultSidebarSettings | null = null;
    renderSlot(
      sidebarSettings,
      {},
      {
        rpc: {
          getSidebarSettings: () => settings,
          updateSidebarSettings: (input) => {
            saved = { ...settings, ...(input as Partial<typeof defaultSidebarSettings>) };
            return saved;
          },
          listProjectIconSettings: () => ({ projects: [] }),
        },
      },
    );

    const keepUnread = await screen.findByRole("switch", { name: "Keep unread threads in Active" });
    expect(keepUnread.getAttribute("aria-checked")).toBe("true");
    vi.useFakeTimers();
    fireEvent.click(keepUnread);
    expect(keepUnread.getAttribute("aria-checked")).toBe("false");
    await act(async () => vi.advanceTimersByTimeAsync(500));
    expect(saved).toMatchObject({ keepUnreadThreadsActive: false });
  });
});
