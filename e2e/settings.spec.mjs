import { expect } from "@playwright/test";
import { test, fixture, rpc, shelf, link, reset, open } from "./helpers.mjs";

test("sidebar settings change snooze shortcuts and persist after reload", async ({ page, request }) => {
  await reset(request);
  await open(page);
  await page.getByRole("button", { name: /^Settings \(/ }).click();
  await page.getByRole("link", { name: "BB Sidebar", exact: true }).click();
  const shortcuts = page.getByRole("textbox", { name: "Snooze shortcuts", exact: true });
  await expect(shortcuts).toHaveValue(fixture.defaultSettings.snoozePresets);
  await shortcuts.fill("E2E break=45m, 2h");
  await expect.poll(async () => (await rpc(request, "getSidebarSettings")).snoozePresets).toBe("E2E break=45m, 2h");
  await page.getByRole("button", { name: "Home", exact: true }).click();
  await expect(shelf(page, "Active")).toBeVisible();
  const thread = fixture.threads[0];
  const row = shelf(page, "Active")
    .getByRole("listitem")
    .filter({ has: page.getByRole("link", { name: thread.title, exact: true }) });
  for (let pass = 0; pass < 2; pass++) {
    await link(page, thread.title).hover();
    await row.getByRole("combobox", { name: "Snooze thread" }).click();
    await expect(page.getByRole("option", { name: "E2E break", exact: true })).toBeVisible();
    await expect(page.getByRole("option", { name: "2 hours", exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    if (pass === 0) {
      await page.reload();
      await expect(shelf(page, "Active")).toBeVisible();
    }
  }
  expect((await rpc(request, "getSidebarSettings")).snoozePresets).toBe("E2E break=45m, 2h");
});

test("What's new opens after an update and keeps the full history in settings", async ({ page, request }) => {
  await reset(request);
  await page.addInitScript(() => {
    // v0.3.24 saved the default sort but had no release marker.
    localStorage.setItem("bb-sidebar:active-sort:v1", "manual");
  });
  await open(page, { width: 280 });
  const sidebar = page.locator("[data-bb-sidebar-root]");
  const notice = sidebar.getByRole("button", { name: /^What’s new v/ });
  const reader = page.getByRole("dialog", { name: /^What’s new in BB Sidebar/ });
  await expect(notice).toBeVisible();
  await page.reload();
  await expect(notice).toBeVisible();
  await notice.focus();
  await page.keyboard.press("Enter");
  await expect(reader).toBeInViewport({ ratio: 0.99 });
  const bounds = await sidebar.boundingBox();
  const panel = await reader.boundingBox();
  expect(panel.x).toBeGreaterThanOrEqual(bounds.x);
  expect(panel.x + panel.width).toBeLessThanOrEqual(bounds.x + bounds.width);
  expect(panel.width).toBeGreaterThan(bounds.width - 32);
  const notes = await reader.getByRole("listitem").allTextContents();
  expect(notes.length).toBeGreaterThan(0);
  const grouped = (await reader.getByRole("list").count()) > 1;
  await expect(reader.getByRole("link", { name: grouped ? "GitHub releases" : "GitHub release" })).toHaveAttribute(
    "href",
    grouped
      ? "https://github.com/yusuf8834/bb-sidebar/releases"
      : /^https:\/\/github\.com\/yusuf8834\/bb-sidebar\/releases\/tag\/v\d+\.\d+\.\d+$/,
  );
  await page.keyboard.press("Escape");
  await expect(sidebar.getByRole("button", { name: /^Project scope:/ })).toBeFocused();
  await page.reload();
  await expect(shelf(page, "Active")).toBeVisible();
  await expect(notice).toHaveCount(0);

  await page.getByRole("button", { name: /^Settings \(/ }).click();
  await page.getByRole("link", { name: "BB Sidebar", exact: true }).click();
  await page.locator("#settings-this-device").getByRole("button", { name: "What’s new" }).click();
  await expect(reader.getByRole("list")).toHaveCount(10);
  const history = reader.getByRole("listitem");
  expect((await history.allTextContents()).slice(0, notes.length)).toEqual(notes);
  await history.last().scrollIntoViewIfNeeded();
  await expect(history.last()).toBeInViewport();
  await expect(reader.getByRole("button", { name: "Done" })).toBeInViewport();
  await reader.getByRole("button", { name: "Done" }).click();
  await expect(reader).toHaveCount(0);
});

test("skipped releases share one scrollable notice in a short window", async ({ page, request }) => {
  await reset(request);
  await page.setViewportSize({ width: 1100, height: 320 });
  await page.addInitScript(() => {
    const key = "bb-sidebar:whats-new:v1";
    if (!localStorage.getItem(key)) localStorage.setItem(key, "0.3.22");
  });
  await open(page, { width: 280 });
  const notice = page.getByRole("button", { name: /^What’s new v/ });
  const label = await notice.getAttribute("aria-label");
  await notice.click();
  const reader = page.getByRole("dialog", { name: /^What’s new in BB Sidebar/ });
  await expect(reader).toBeInViewport({ ratio: 0.99 });
  const lists = reader.getByRole("list");
  expect(await lists.count()).toBeGreaterThan(1);
  const items = reader.getByRole("listitem");
  expect(label).toContain(`${await items.count()} changes`);
  await expect(items.last()).not.toBeInViewport();
  await items.last().scrollIntoViewIfNeeded();
  await expect(items.last()).toBeInViewport();
  await expect(reader.getByRole("button", { name: "Done" })).toBeInViewport();
  await reader.getByRole("button", { name: "Dismiss until the next release" }).click();
  await page.reload();
  await expect(shelf(page, "Active")).toBeVisible();
  await expect(notice).toHaveCount(0);
});

for (const source of ["notice", "reader"]) {
  test(`What's new stays dismissed across windows and reloads after × on the ${source}`, async ({
    page,
    request,
    context,
  }) => {
    await reset(request);
    await open(page);
    const notice = (tab) => tab.locator("[data-bb-sidebar-root]").getByRole("button", { name: /^What’s new v/ });
    await expect(notice(page)).toHaveCount(0);
    const key = "bb-sidebar:whats-new:v1";
    const current = await page.evaluate((key) => localStorage.getItem(key), key);
    expect(current).toMatch(/^\d+\.\d+\.\d+$/);
    await page.evaluate((key) => localStorage.setItem(key, "0.3.9"), key);
    await page.reload();
    const second = await context.newPage();
    await open(second);
    await expect(notice(second)).toBeVisible();
    const dialog = page.getByRole("dialog", { name: /^What’s new in BB Sidebar/ });
    if (source === "reader") {
      await notice(page).click();
      await expect(dialog).toBeVisible();
    }
    const surface = source === "reader" ? dialog : page.locator("[data-bb-sidebar-root]");
    await surface.getByRole("button", { name: "Dismiss until the next release" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(notice(page)).toHaveCount(0);
    await expect(notice(second)).toHaveCount(0);
    await second.close();
    await page.reload();
    await expect(shelf(page, "Active")).toBeVisible();
    await expect(notice(page)).toHaveCount(0);
    expect(await page.evaluate((key) => localStorage.getItem(key), key)).toBe(current);
  });
}

test("compact options save despite invalid shortcuts and survive a reload", async ({ page, request }) => {
  await reset(request);
  await open(page);
  await page.getByRole("button", { name: /^Settings \(/ }).click();
  await page.getByRole("link", { name: "BB Sidebar", exact: true }).click();
  const shortcuts = page.getByRole("textbox", { name: "Snooze shortcuts" });
  await shortcuts.fill("invalid");
  await expect(shortcuts).toHaveAttribute("aria-invalid", "true");
  const appearance = page.getByRole("region", { name: "Appearance" });
  const pinned = appearance.getByRole("switch", { name: "Keep pinned threads full" });
  await expect(pinned).toHaveCount(0);
  await appearance.getByRole("combobox", { name: "Thread display" }).click();
  await page.getByRole("option", { name: "Compact all threads", exact: true }).click();
  await pinned.click();
  await expect.poll(async () => (await rpc(request, "getSidebarSettings")).keepPinnedThreadsFull).toBe(true);
  await expect(shortcuts).toHaveValue("invalid");
  await page.reload();
  await expect(pinned).toBeChecked();
  await expect(shortcuts).toHaveValue(fixture.defaultSettings.snoozePresets);
});
