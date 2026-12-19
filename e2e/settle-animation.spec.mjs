import { expect } from "@playwright/test";
import { test, fixture, rpc, link, menu, open, reset, expand } from "./helpers.mjs";

test("Random explains how to change animations once, with a close button separate from Undo", async ({
  page,
  request,
}) => {
  await reset(request);
  expect(fixture.defaultSettings.settleAnimation).toBe("random");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await open(page);
  const settle = async (title) =>
    (await menu(page, title)).getByRole("menuitem", { name: "Settle", exact: true }).click();
  const toast = page.locator("[data-sonner-toast]").filter({ hasText: "Thread settled" });
  const hint = "Settings → BB Sidebar → Thread behavior";
  await settle(fixture.threads[0].title);
  await expect(toast).toContainText(hint);
  await expect(toast.getByRole("button", { name: "Undo", exact: true })).toBeVisible();
  await toast.getByRole("button", { name: /dismiss notification|close toast/i }).click();
  await expect(toast).toHaveCount(0);
  await page.reload();
  await expand(page, "Settled");
  await expect(link(page, fixture.threads[0].title, "Settled")).toBeVisible();
  const second = fixture.threads[1].title;
  await settle(second);
  await expect(toast).toBeVisible();
  await expect(toast).not.toContainText(hint);
  await toast.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(link(page, second)).toBeVisible();
});

for (const animation of ["tube", "stamp", "crane", "crew", "event-horizon", "paperwork"]) {
  test(`settle animation plays through row removal and clears itself: ${animation}`, async ({ page, request }) => {
    await reset(request);
    const compact = animation === "crane";
    await rpc(request, "updateSidebarSettings", {
      settleAnimation: animation,
      threadDisplay: compact ? "compact-all" : "full",
    });
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await open(page, { width: compact ? 280 : 320, theme: "dark" });
    const { title } = fixture.threads[1];
    await (await menu(page, title)).getByRole("menuitem", { name: "Settle", exact: true }).click();
    const scene = page.locator(`canvas[data-settle-scene="${animation}"]`);
    await expect(scene).toBeVisible();
    expect(await scene.evaluate((node) => getComputedStyle(node).pointerEvents)).toBe("none");
    await expect(link(page, title)).toHaveCount(0);
    await expect(scene).toHaveCount(0);
    await expand(page, "Settled");
    await expect(link(page, title, "Settled")).toBeVisible();
  });
}

test("settle animation skips the scene under reduced motion and dismisses it on interaction", async ({
  page,
  request,
}) => {
  await reset(request);
  await rpc(request, "updateSidebarSettings", { settleAnimation: "paperwork" });
  await open(page);
  const scene = page.locator("canvas[data-settle-scene]");
  for (const [index, reducedMotion] of ["reduce", "no-preference"].entries()) {
    await page.emulateMedia({ reducedMotion });
    const { title } = fixture.threads[index];
    const row = link(page, title);
    await row.hover();
    await row.locator("..").getByRole("button", { name: "Settle thread" }).click();
    await expect(row).toHaveCount(0);
    if (reducedMotion === "no-preference") {
      await expect(scene).toBeVisible();
      await page.locator("[data-bb-sidebar-root]").dispatchEvent("wheel");
    }
    await expect(scene).toHaveCount(0);
  }
});

for (const effect of ["ink", "sweep", "paperwork"]) {
  test(`Settle can opt into ${effect} with reduced motion without enabling hover motion`, async ({ page, request }) => {
    await reset(request);
    await rpc(request, "updateSidebarSettings", { settleAnimation: effect });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await open(page);
    await page.getByRole("button", { name: /^Settings \(/ }).click();
    await page.getByRole("link", { name: "BB Sidebar", exact: true }).click();
    const toggle = page.getByRole("switch", { name: "Play Settle animations with Reduce Motion" });
    await expect(toggle).not.toBeChecked();
    await toggle.click();
    await expect(toggle).toBeChecked();
    await page.getByRole("button", { name: "Home", exact: true }).click();
    const row = link(page, fixture.threads[1].title);
    await expect(row).toBeVisible();
    await page.reload();
    await row.hover();
    const button = row.locator("..").getByRole("button", { name: "Settle thread" });
    await button.hover();
    await expect(button.locator(".bb-sidebar-settle-star").first()).toHaveCSS("animation-name", "none");
    await expect(button.locator(".bb-sidebar-settle-check")).toHaveCSS("transform", "none");

    // Ink lasts just 180 ms. Capture the actual CSS animation even on a slow runner.
    await page.locator("[data-bb-sidebar-root]").evaluate((root) => {
      window.settleAnimations = [];
      root.addEventListener("animationstart", (event) => window.settleAnimations.push(event.animationName));
    });
    await button.click();
    if (effect === "ink" || effect === "sweep") {
      const name = effect === "ink" ? "bb-sidebar-ink" : "bb-sidebar-settle-pop";
      await expect.poll(() => page.evaluate(() => window.settleAnimations)).toContain(name);
    } else {
      await expect(page.locator(`canvas[data-settle-scene="${effect}"]`)).toBeVisible();
    }
  });
}

async function openPaperwork(page, request) {
  await reset(request);
  await rpc(request, "updateSidebarSettings", { settleAnimation: "paperwork" });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await open(page);
  const row = link(page, fixture.threads[1].title);
  await row.hover();
  return {
    row,
    settle: row.locator("..").getByRole("button", { name: "Settle thread" }),
    scene: page.locator("canvas[data-settle-scene]"),
  };
}

test("settle animation absorbs a dismissal click and leaves the next click usable", async ({ page, request }) => {
  const { settle, scene } = await openPaperwork(page, request);
  await settle.click();
  await expect(scene).toBeVisible();
  const covered = link(page, fixture.threads[0].title);
  const box = await covered.boundingBox();
  // Use coordinates so Playwright cannot wait out the overlay before clicking.
  const previous = page.url();
  const click = () => page.mouse.click(box.x + 60, box.y + box.height / 2);
  await click();
  expect(await scene.count()).toBe(0);
  await expect(page).toHaveURL(previous);
  await expect(covered).not.toHaveAttribute("aria-current", "page");
  await click();
  await expect(covered).toHaveAttribute("aria-current", "page");
});

test("settle animation stops when the toast restores the thread", async ({ page, request }) => {
  const { settle, scene, row } = await openPaperwork(page, request);
  await settle.click();
  await expect(scene).toBeVisible();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  expect(await scene.count()).toBe(0);
  await expect(row).toBeVisible();
});

test("settle animation waits for success and a failed settle can be retried immediately", async ({ page, request }) => {
  const { settle, scene, row } = await openPaperwork(page, request);
  await page.route("**/rpc/settle", (route) => route.abort("failed"), { times: 1 });
  await settle.click();
  await expect(page.getByText("Could not settle thread", { exact: true })).toBeVisible();
  expect(await scene.count()).toBe(0);
  await expect(row).toBeVisible();
  await settle.click();
  await expect(scene).toBeVisible();
  await expect(row).toHaveCount(0);
});
