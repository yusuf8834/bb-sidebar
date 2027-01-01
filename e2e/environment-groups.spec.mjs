import { mkdirSync } from "node:fs";
import { expect } from "@playwright/test";
import { seededTest as test } from "./seeds.mjs";
import { fixture, cli, rpc, reset, open, shelf } from "./helpers.mjs";

for (const [name, theme, width] of [
  ["dark", "dark", 320],
  ["light", "light", 320],
  ["narrow", "dark", 280],
]) {
  test(`environment groups in the actual sidebar: ${name}`, async ({ page, request, worktrees }) => {
    await reset(request);
    const [atlas, birch, cedar, delta] = fixture.threads;
    await cli(["thread", "pin", atlas.id]);
    await rpc(request, "park", { threadId: birch.id });
    await rpc(request, "snooze", { threadId: cedar.id, snoozedUntil: Date.now() + 86_400_000 });
    await rpc(request, "settle", { threadId: delta.id });
    await rpc(request, "reorderInbox", { inboxThreadIds: worktrees.map(({ id }) => id) });
    await open(page, { theme, width });
    await page.getByRole("button", { name: "Sort active threads: Manual order" }).click();
    await expect(page.getByRole("checkbox", { name: "Group by worktree" })).toHaveCount(0);
    await page
      .getByRole("dialog", { name: "Sort active threads" })
      .getByRole("checkbox", { name: "Group by project", exact: true })
      .click();
    const toggle = page.getByRole("checkbox", { name: "Group by worktree" });
    await expect(toggle).not.toBeChecked();
    await toggle.focus();
    await page.keyboard.press("Space");
    await expect(toggle).toBeChecked();
    const search = page.getByRole("region", { name: "feature/search worktree", exact: true });
    await expect(search.getByRole("link")).toHaveCount(2);
    await expect(page.getByRole("region", { name: "fix/menus worktree", exact: true }).getByRole("link")).toHaveCount(
      2,
    );
    await expect(shelf(page, "Pinned").getByRole("region")).toHaveCount(0);
    mkdirSync("e2e-artifacts", { recursive: true });
    const sidebar = page.locator("[data-bb-sidebar-root]");
    await page.addStyleTag({ path: "e2e/snapshot.css" });
    await page.mouse.move(1000, 750);
    const bounds = await sidebar.boundingBox();
    expect(Math.round(bounds.width)).toBe(width);
    const picker = await page.getByRole("dialog", { name: "Sort active threads" }).boundingBox();
    expect(picker.x).toBeGreaterThanOrEqual(bounds.x);
    expect(picker.x + picker.width).toBeLessThanOrEqual(bounds.x + bounds.width);
    await sidebar.screenshot({ path: `e2e-artifacts/environment-picker-${name}.png`, animations: "disabled" });
    await page.keyboard.press("Escape");
    await expect(toggle).toHaveCount(0);
    await sidebar.screenshot({ path: `e2e-artifacts/environment-groups-${name}.png`, animations: "disabled" });
    await page.getByRole("button", { name: "feature/search (2)", exact: true }).click();
    await expect(search.getByRole("link")).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole("button", { name: "feature/search (2)", exact: true })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    await page.getByRole("button", { name: "feature/search (2)", exact: true }).click();
    await page.getByRole("button", { name: "Sort active threads: Manual order, grouped by project" }).click();
    await expect(toggle).toBeChecked();
    await page
      .getByRole("dialog", { name: "Sort active threads" })
      .getByText("Group by worktree", { exact: true })
      .click();
    await page.keyboard.press("Escape");
    await expect(search).toHaveCount(0);
    await expect(shelf(page, "Active").getByRole("link")).toHaveCount(4);
  });
}

test("a child drops out of its tree anywhere in grouped Active", async ({ page, request, worktrees }) => {
  await reset(request);
  // The fixture deletes in order, and bb refuses to delete a parent before its child.
  const [child, parent, other, last] = worktrees;
  const parentOf = async () => (await cli(["thread", "get", child.id])).thread.parentThreadId;
  await rpc(request, "setThreadParent", { threadId: child.id, parentThreadId: parent.id });
  await rpc(request, "reorderInbox", { inboxThreadIds: [parent.id, other.id, last.id] });
  await page.setViewportSize({ width: 1280, height: 1200 });
  await open(page);
  await page.getByRole("button", { name: "Sort active threads: Manual order" }).click();
  for (const name of ["Group by project", "Group by worktree"])
    await page.getByRole("checkbox", { name, exact: true }).click();
  await page.keyboard.press("Escape");
  const active = shelf(page, "Active");
  const chip = active.getByRole("button", { name: /^1 child thread/ });
  await expect(chip).toBeVisible();
  if ((await chip.getAttribute("aria-expanded")) === "false") await chip.click();
  const source = active.locator(`[data-child-thread-id="${child.id}"]`);
  const top = active.locator('[data-unparent-shelf="active"]');
  const row = (id) =>
    active.locator("[data-parent-card]").filter({ has: page.locator(`[data-sidebar-thread-id="${id}"]`) });
  const worktree = page.getByRole("button", { name: "fix/menus (2)", exact: true });
  const over = async (target, part = 0.5) => {
    const box = await target.boundingBox();
    // Two steps give the drag a direction inside the target row.
    await page.mouse.move(box.x + box.width / 2, box.y + box.height * part - 1);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height * part);
  };
  const armed = (yes) => (yes ? expect(top) : expect(top).not).toHaveAttribute("data-nest-drop-target", "true");

  // Its own parent is not a way out.
  await source.hover();
  await page.mouse.down();
  await over(worktree);
  await armed(true);
  await over(row(parent.id));
  await armed(false);
  await page.mouse.up();
  await expect(source).toBeVisible();
  expect(await parentOf()).toBe(parent.id);

  await source.hover();
  await page.mouse.down();
  await over(active.locator('[data-reorder-key^="project:"]').first());
  await armed(true);
  await over(worktree);
  await armed(true);
  await over(row(other.id), 0.25);
  await armed(false);
  await expect(row(other.id)).toHaveAttribute("data-nest-drop-target", "true");
  await over(row(other.id), 0.8);
  await armed(true);
  mkdirSync("e2e-artifacts", { recursive: true });
  await page.locator("[data-bb-sidebar-root]").screenshot({ path: "e2e-artifacts/grouped-unparent.png" });
  await page.mouse.up();
  await expect.poll(parentOf).toBeNull();
  const search = page.getByRole("region", { name: "feature/search worktree", exact: true });
  // With no saved position it joins the top of its own worktree.
  await expect
    .poll(() =>
      search
        .locator("[data-sidebar-thread-id]")
        .evaluateAll((links) => links.map((link) => link.dataset.sidebarThreadId)),
    )
    .toEqual([child.id, parent.id]);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(parentOf).toBe(parent.id);
  await expect(source).toBeVisible();
});
