import { expect } from "@playwright/test";
import { test, fixture, rpc, link, menu, open, reset, expand } from "./helpers.mjs";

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
