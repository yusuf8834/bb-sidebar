// @vitest-environment jsdom
import { useState } from "react";
import { afterEach, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ActiveSortPicker } from "./ActiveSortPicker";
import type { ActiveView } from "./inbox-layout";

afterEach(cleanup);

function Picker() {
  const [view, setView] = useState<ActiveView>({ mode: "manual", groupByProject: false });
  const [groupEnvironments, setGroupEnvironments] = useState(false);
  const [groupSingleThreadProjects, setGroupSingleThreadProjects] = useState(true);
  return (
    <ActiveSortPicker
      view={view}
      onViewChange={setView}
      groupEnvironments={groupEnvironments}
      onGroupEnvironmentsChange={setGroupEnvironments}
      groupSingleThreadProjects={groupSingleThreadProjects}
      onGroupSingleThreadProjectsChange={setGroupSingleThreadProjects}
    />
  );
}

function openPicker() {
  render(<Picker />);
  fireEvent.keyDown(screen.getByRole("button", { name: "Sort active threads: Manual order" }), { key: "Enter" });
}

it.each(["Manual order", "Recent activity", "Last status change", "Waiting longest", "Date created"])(
  "closes after a pointer click on %s",
  (name) => {
    openPicker();
    fireEvent.click(screen.getByRole("radio", { name }), { detail: 1 });
    expect(screen.queryByRole("dialog", { name: "Sort active threads" })).toBeNull();
    expect(screen.getByRole("button", { name: `Sort active threads: ${name}` })).toBeDefined();
  },
);

it("selects without dismissing on a keyboard-generated click", () => {
  openPicker();
  fireEvent.click(screen.getByRole("radio", { name: "Recent activity" }), { detail: 0 });
  expect(screen.getByRole("dialog", { name: "Sort active threads" })).toBeDefined();
  expect((screen.getByRole("radio", { name: "Recent activity" }) as HTMLInputElement).checked).toBe(true);
  expect(screen.getByRole("button", { name: "Sort active threads: Recent activity" })).toBeDefined();
});

it("closes when Enter commits the selected radio", () => {
  openPicker();
  fireEvent.keyDown(screen.getByRole("radio", { name: "Manual order" }), { key: "Enter" });
  expect(screen.queryByRole("dialog", { name: "Sort active threads" })).toBeNull();
});

it("keeps grouping controls open and preserves the selected sort while switching layouts", () => {
  openPicker();
  const project = screen.getByRole("checkbox", { name: "Group by project", checked: false });
  expect(project.querySelector('[data-icon="Check"]')).toBeNull();
  const status = screen.getByRole("radio", { name: "Last status change" });
  fireEvent.click(status, { detail: 0 });
  expect(screen.getByRole("radiogroup", { name: "Sort threads" })).toBeDefined();
  fireEvent.click(project);
  expect(project.querySelector('[data-icon="Check"]')).not.toBeNull();
  expect(screen.getByRole("radiogroup", { name: "Sort within projects" })).toBeDefined();
  expect(screen.getByRole("radio", { name: "Last status change", checked: true })).toBe(status);
  fireEvent.click(screen.getByRole("checkbox", { name: "Group by worktree", checked: false }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Group single-thread projects", checked: true }));
  fireEvent.click(project);
  expect(project.querySelector('[data-icon="Check"]')).toBeNull();
  expect(screen.getAllByRole("checkbox")).toHaveLength(1);
  fireEvent.click(project);
  expect(screen.getByRole("checkbox", { name: "Group by worktree", checked: true })).toBeDefined();
  expect(screen.getByRole("checkbox", { name: "Group single-thread projects", checked: false })).toBeDefined();
});
