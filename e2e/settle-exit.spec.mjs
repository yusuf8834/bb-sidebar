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
