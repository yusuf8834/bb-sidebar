import { expect } from "@playwright/test";
import { test, fixture, link, open, reset, rpc } from "./helpers.mjs";

for (const animation of ["sweep", "crew"]) {
  test(`Settle keeps the gap until the card exits, then the next row slides up (${animation})`, async ({
    page,
    request,
  }) => {
    await reset(request);
    await rpc(request, "updateSidebarSettings", { settleAnimation: animation });
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await open(page);
    const row = link(page, fixture.threads[1].title);
    const next = link(page, fixture.threads[2].title);
    await row.hover();
    const button = row.locator("..").getByRole("button", { name: "Settle thread" });
    await expect(button).toBeVisible();
    // Measure real rows on animation frames. Waiting for a fixed delay here can
    // miss the entire effect on a loaded browser.
    const destination = await row.evaluate((node) => node.closest("[data-parent-card]").getBoundingClientRect().top);
    const record = await next.evaluateHandle((node) => {
      const top = () => node.closest("[data-parent-card]").getBoundingClientRect().top;
      const initial = top();
      const frames = [];
      const capture = new Promise((resolve) => {
        let start;
        let end = performance.now() + 6000;
        const sample = (now) => {
          const moving = document.querySelector("[data-settle-overlay]");
          if (moving || frames.length) {
            start ??= now;
            frames.push({ overlay: !!moving, elapsed: now - start, dy: initial - top() });
          }
          if (frames.length && !moving) end = Math.min(end, now + 350);
          if (now >= end) resolve(frames);
          else requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
      });
      return { initial, capture };
    });
    await button.click();
    await expect(page.getByText("Thread settled", { exact: true })).toBeVisible();
    const { initial, frames } = await record.evaluate(async ({ initial, capture }) => ({
      initial,
      frames: await capture,
    }));
    const distance = initial - destination;
    const during = frames.filter((f) => f.overlay);
    expect(during.length).toBeGreaterThan(1);
    expect(Math.abs(during[0].dy)).toBeLessThan(1);
    if (animation === "sweep") {
      expect(during.every((f) => Math.abs(f.dy) < 1)).toBe(true);
    } else {
      // The crew keeps working after the card is gone. Never hold a blank
      // space for the rest of the scene.
      expect(during.filter((f) => f.elapsed < 1200).every((f) => Math.abs(f.dy) < 1)).toBe(true);
      expect(Math.abs(during.at(-1).dy - distance)).toBeLessThan(1);
    }
    expect(frames.some((f) => f.dy > 1 && f.dy < distance - 1)).toBe(true);
    expect(Math.abs(frames.at(-1).dy - distance)).toBeLessThan(1);
  });
}

for (const outcome of ["succeeds", "fails"]) {
  test(`the sweep answers the click while a slow settle ${outcome}`, async ({ page, request }, testInfo) => {
    await reset(request);
    await rpc(request, "updateSidebarSettings", { settleAnimation: "sweep" });
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await open(page);
    // Longer than the sweep, so the row has to wait for the answer.
    await page.route("**/plugins/bb-sidebar/rpc/settle", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      if (outcome === "succeeds") await route.continue();
      else await route.abort();
    });
    const { title } = fixture.threads[1];
    const row = link(page, title);
    await row.hover();
    const button = row.locator("..").getByRole("button", { name: "Settle thread" });
    const record = await row.evaluateHandle((node) => {
      const item = node.closest("li");
      const next = item.nextElementSibling;
      const top = next.getBoundingClientRect().top;
      const frames = [];
      let start;
      item.addEventListener("click", () => (start = performance.now()), { capture: true, once: true });
      const sample = () => {
        const now = performance.now();
        if (start !== undefined) {
          frames.push({
            at: now - start,
            overlay: !!document.querySelector("[data-settle-overlay]"),
            cardShown: item.isConnected && getComputedStyle(item).visibility === "visible",
            nextMoved: Math.abs(next.getBoundingClientRect().top - top) > 1,
          });
        }
        if (start === undefined || now - start < 2600) requestAnimationFrame(sample);
        else window.settleFrames = frames;
      };
      requestAnimationFrame(sample);
    });
    await button.click();
    await page.waitForFunction(() => window.settleFrames);
    const frames = await page.evaluate(() => window.settleFrames);
    await record.dispose();
    const shown = frames.find((f) => f.overlay)?.at ?? Number.POSITIVE_INFINITY;
    const waiting = frames.filter((f) => f.at > shown && f.at < 1450);
    testInfo.annotations.push({ type: "click to sweep", description: `${shown.toFixed(0)} ms` });
    console.log(`slow settle ${outcome}: click to sweep ${shown.toFixed(0)} ms, ${frames.length} frames`);
    expect(shown).toBeLessThan(500);
    // The sweep is over before the answer. The card must not come back meanwhile.
    expect(waiting.some((f) => !f.overlay)).toBe(true);
    expect(waiting.some((f) => f.cardShown || f.nextMoved)).toBe(false);
    if (outcome === "succeeds") {
      await expect(row).toHaveCount(0);
      expect(frames.at(-1).nextMoved).toBe(true);
    } else {
      await expect(page.getByText("Could not settle thread", { exact: true })).toBeVisible();
      await expect(row).toBeVisible();
      await expect(button).toBeFocused();
      expect(frames.at(-1)).toMatchObject({ overlay: false, cardShown: true, nextMoved: false });
    }
  });
}
