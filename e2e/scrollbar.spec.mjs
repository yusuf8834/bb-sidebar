import { expect } from "@playwright/test";
import { seededTest as test } from "./seeds.mjs";
import { fixture, open, reset, rpc } from "./helpers.mjs";

// Headless Chromium normally hides native scrollbars. Keep a real thumb
// available for pointer input without changing the other browser tests.
test.use({
  launchOptions: {
    args: ["--use-mock-keychain", "--disable-features=OverlayScrollbar"],
    ignoreDefaultArgs: ["--hide-scrollbars"],
  },
  viewport: { width: 1100, height: 320 },
});

test("expanded children keep wheel, scrollbar and focus scrolling inside the thread list", async ({
  page,
  request,
  family,
}) => {
  await reset(request);
  const { parent, children } = family;
  for (const child of children) {
    await rpc(request, "setThreadParent", { threadId: child.id, parentThreadId: parent.id });
  }
  // Put the expanded children below the fold, where their hidden labels
  // used to extend the scroll range of bb's outer sidebar (#98).
  await rpc(request, "reorderInbox", { inboxThreadIds: [...fixture.threads.map((t) => t.id), parent.id] });
  await page.addInitScript(
    (id) => localStorage.setItem("bb-sidebar:child-expansion:v1", JSON.stringify([id])),
    parent.id,
  );
  await open(page);
  const list = page.locator("[data-list-motion-scroller]");
  const pane = page.locator('[data-sidebar="content"]').filter({ has: list });
  const rows = list.locator("[data-child-thread-id]");
  await expect(rows).toHaveCount(children.length);
  await expect(rows.last()).not.toBeInViewport();
  expect(await pane.evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0);

  const scrollTop = () => list.evaluate((el) => el.scrollTop);
  const box = await list.boundingBox();
  const gutter = await list.evaluate((el) => el.offsetWidth - el.clientWidth);
  expect(gutter).toBeGreaterThan(0);
  const x = box.x + box.width - gutter / 2;
  await page.mouse.move(x, box.y + 20);
  await page.mouse.down();
  await page.mouse.move(x, box.y + 65, { steps: 8 });
  await page.mouse.up();
  await expect.poll(scrollTop).toBeGreaterThan(0);

  await page.mouse.move(box.x + 60, box.y + 80);
  await page.mouse.wheel(0, -400);
  await expect.poll(scrollTop).toBe(0);
  await rows.last().focus();
  await expect(rows.last()).toBeInViewport();
  expect(await scrollTop()).toBeGreaterThan(0);
  expect(await pane.evaluate((el) => el.scrollTop)).toBe(0);
});
