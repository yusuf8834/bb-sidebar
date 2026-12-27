import { expect } from "@playwright/test";
import { test, fixture, cli, link, expand, open, reset, rpc } from "./helpers.mjs";

test("a compact row swaps its provider icon for Settle on hover", async ({ page, request }, testInfo) => {
  await reset(request);
  const [pinned, active] = fixture.threads;
  await cli(["thread", "pin", pinned.id]);
  await rpc(request, "updateSidebarSettings", { threadDisplay: "compact-all", settleAnimation: "sweep" });
  await open(page, { theme: "dark" });
  await expand(page, "Pinned");
  await page.emulateMedia({ reducedMotion: "no-preference" });

  for (const [thread, shelf] of [
    [pinned, "Pinned"],
    [active, "Active"],
  ]) {
    const row = link(page, thread.title, shelf);
    const card = row.locator("..");
    const icon = card.locator("[data-settle-swap] > span").first();
    const button = card.getByRole("button", { name: "Settle thread" });
    const title = card.getByText(thread.title, { exact: true });
    await page.mouse.move(1000, 750);
    await expect(icon).toHaveCSS("opacity", "1");
    await expect(button.locator("..")).toHaveCSS("opacity", "0");
    const boxes = () => Promise.all([card, icon, title].map((part) => part.boundingBox()));
    const atRest = await boxes();
    await row.hover({ position: { x: 40, y: 10 } });
    await expect(icon).toHaveCSS("opacity", "0");
    await expect(button.locator("..")).toHaveCSS("opacity", "1");
    // Settle is centered on the icon it replaces, and nothing else moves.
    expect(await boxes()).toEqual(atRest);
    const [settle, slot] = [await button.boundingBox(), atRest[1]];
    expect(Math.abs(settle.x + settle.width / 2 - slot.x - slot.width / 2)).toBeLessThanOrEqual(0.5);
    await testInfo.attach(`${shelf} hover`, { body: await card.screenshot(), contentType: "image/png" });
    if (shelf === "Pinned") {
      const unpin = await card.getByRole("button", { name: /^Unpin/ }).boundingBox();
      expect(unpin.x + unpin.width).toBeLessThanOrEqual(settle.x);
    }
  }

  // The sweep plays on a copy with no hover: its check shows and the icon does not.
  await page.locator("[data-bb-sidebar-root]").evaluate((root) => {
    new MutationObserver((_, observer) => {
      const button = root.querySelector("[data-settling='sweep'] .bb-sidebar-settle");
      if (!button) return;
      observer.disconnect();
      const action = button.parentElement;
      // Skip the fades so the values are the ones the rules settle on.
      for (const part of [action, action.previousElementSibling]) part.style.transition = "none";
      window.sweepOpacity = [action, action.previousElementSibling].map((part) => getComputedStyle(part).opacity);
    }).observe(root, { childList: true, subtree: true });
  });
  await link(page, active.title).locator("..").getByRole("button", { name: "Settle thread" }).click();
  await expect.poll(() => page.evaluate(() => window.sweepOpacity)).toEqual(["1", "0"]);
  await expect(link(page, active.title)).toHaveCount(0);
  await expand(page, "Settled");
  await expect(link(page, active.title, "Settled")).toBeVisible();
});
