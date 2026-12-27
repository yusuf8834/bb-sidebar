import { expect } from "@playwright/test";
import { seed, seededTest as test } from "./seeds.mjs";
import { cli, fixture, open, reset, rpc, shelf } from "./helpers.mjs";

test.use({ reducedMotion: "no-preference" });

test("a collapsed project pulses a blue dot until its hidden turn stops", async ({ page, request }) => {
  await reset(request);
  await open(page);
  await page.getByRole("button", { name: "Sort active threads: Manual order" }).click();
  await page.getByRole("dialog").getByRole("checkbox", { name: "Group by project", exact: true }).click();
  await page.keyboard.press("Escape");
  const group = shelf(page, "Active").getByRole("region", { name: "Sidebar smoke project" });
  const heading = group.getByRole("button", { name: /^Sidebar smoke \(/ });
  const dot = heading.locator('[data-group-alert="working"]');
  const thread = await seed("Hidden running turn", {
    whileRunning: async () => {
      const working = group.getByText("Working", { exact: true });
      await expect(working).toBeVisible();
      const blue = await working.evaluate((el) => getComputedStyle(el).color);
      await heading.click();
      await expect(heading).toHaveAccessibleName(/, 1 working$/);
      await expect(dot).toBeVisible();
      await expect(dot).toHaveCSS("background-color", blue);
      await expect(dot).toHaveCSS("opacity", "0.5");
      await expect(dot).toHaveCSS("opacity", "1");
      await page.emulateMedia({ reducedMotion: "reduce" });
      await expect(dot).toHaveCSS("animation-name", "none");
      await expect(dot).toBeVisible();
    },
  });
  try {
    await expect(heading).toHaveAttribute("aria-expanded", "false");
    await expect(dot).toHaveCount(0);
  } finally {
    await cli(["thread", "delete", thread.id, "--yes"]);
  }
});

test("folding a project keeps its heading still and the next project clear of its rows", async ({
  page,
  request,
  secondProject,
}) => {
  await reset(request);
  await rpc(request, "reorderInbox", {
    inboxThreadIds: [...fixture.threads, secondProject.thread].map(({ id }) => id),
  });
  await open(page);
  await page.getByRole("button", { name: "Sort active threads: Manual order" }).click();
  await page.getByRole("dialog").getByRole("checkbox", { name: "Group by project", exact: true }).click();
  await page.keyboard.press("Escape");
  const groups = shelf(page, "Active").getByRole("region", { name: / project$/ });
  await expect(groups).toHaveCount(2);
  const heading = groups.first().getByRole("button", { expanded: true });
  await heading.hover();
  // Measure the rendered positions after each commit, including the intervening animation frames.
  for (const expanded of [false, true, false, true]) {
    const sample = await groups.first().evaluate(async (group, expanded) => {
      const next = group.closest("li").nextElementSibling;
      const button = group.querySelector("button[aria-expanded]");
      const label = button.querySelector(".truncate");
      const before = label.getBoundingClientRect().top;
      let drift = 0;
      let overlap = 0;
      button.click();
      const start = performance.now();
      while (performance.now() - start < 300) {
        await new Promise(requestAnimationFrame);
        if (button.getAttribute("aria-expanded") !== String(expanded)) continue;
        drift = Math.max(drift, Math.abs(label.getBoundingClientRect().top - before));
        overlap = Math.max(overlap, group.getBoundingClientRect().bottom - next.getBoundingClientRect().top);
      }
      return { drift, overlap, expanded: button.getAttribute("aria-expanded") };
    }, expanded);
    expect(sample).toEqual({ drift: 0, overlap: 0, expanded: String(expanded) });
  }
});
