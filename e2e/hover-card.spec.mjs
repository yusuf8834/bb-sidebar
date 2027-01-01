import { expect } from "@playwright/test";
import { seededTest as test } from "./seeds.mjs";
import { link, menu, open, reset, rpc, shelf } from "./helpers.mjs";

const hoverCard = (page) => page.getByRole("dialog", { name: "Thread details", exact: true });

// Chromium has no native browser view, so stand in for bb desktop's: it
// starts at the sidebar's edge and paints above everything.
async function addBrowserPane(page, row) {
  const anchor = await row.boundingBox();
  const edge = anchor.x + anchor.width + 8;
  await page.evaluate((left) => {
    const pane = document.createElement("div");
    pane.dataset.appBrowser = "";
    pane.style.cssText = `position:fixed;inset:0 0 0 ${left}px;z-index:2147483647;background:#f3f1ec`;
    document.body.append(pane);
  }, edge);
  return edge;
}

async function expectInsideSidebar(page, row, edge, side) {
  const card = hoverCard(page);
  await expect(card).toHaveAttribute("data-side", side);
  const [box, anchor] = [await card.boundingBox(), await row.boundingBox()];
  expect(box.x).toBeGreaterThanOrEqual(anchor.x - 1);
  expect(box.x + box.width).toBeLessThanOrEqual(edge);
  expect(box.width).toBeGreaterThanOrEqual(180);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(page.viewportSize().height);
  if (side === "bottom") expect(box.y).toBeGreaterThanOrEqual(anchor.y + anchor.height);
  else expect(box.y + box.height).toBeLessThanOrEqual(anchor.y);
  await test.info().attach(`card ${side}`, { body: await page.screenshot(), contentType: "image/png" });
  return box;
}

test("a hover card moves into the sidebar beside a desktop browser tab", async ({ page, request }) => {
  await reset(request);
  await open(page);
  const row = link(page, "Birch implementation");
  const card = hoverCard(page);
  await row.hover();
  await expect(card).toHaveAttribute("data-side", "right");
  await page.mouse.move(900, 700);
  await expect(card).toHaveCount(0);

  const edge = await addBrowserPane(page, row);
  await row.hover();
  const box = await expectInsideSidebar(page, row, edge, "bottom");

  // The card hides the rows below it, so nothing under it may react.
  const url = page.url();
  await page.mouse.move(box.x + box.width - 20, box.y + 20, { steps: 5 });
  await page.waitForTimeout(600);
  await expect(card).toContainText("Birch implementation");
  await page.mouse.down();
  await page.mouse.up();
  await expect(card).toHaveCount(0);
  expect(page.url()).toBe(url);
  await expect(link(page, "Cedar review")).toBeVisible();
  await expect(link(page, "Delta follow-up")).toBeVisible();
});

test("hover cards fit child and compact rows in a narrow sidebar", async ({ page, request, family }) => {
  await reset(request);
  await page.setViewportSize({ width: 1100, height: 600 });
  await open(page, { width: 280 });
  const { parent, children } = family;
  for (const child of children) {
    await (await menu(page, child.title)).getByRole("menuitem", { name: "Parent", exact: true }).hover();
    await page.getByRole("menuitemradio", { name: parent.title, exact: true }).click();
    await expect(link(page, child.title)).toHaveCount(0);
  }
  const row = link(page, parent.title);
  const edge = await addBrowserPane(page, row);
  await row.hover({ position: { x: 20, y: 10 } });
  const card = hoverCard(page);
  await expectInsideSidebar(page, row, edge, "bottom");
  const toggle = card.getByRole("button", { name: /subthread/i });
  await toggle.hover();
  await page.waitForTimeout(600);
  await toggle.click();
  await expect(card.getByRole("list", { name: "Subthreads" }).getByRole("link")).toHaveCount(2);
  await expectInsideSidebar(page, row, edge, "bottom");
  await page.mouse.move(900, 590);
  await page.keyboard.press("Escape");
  await expect(card).toHaveCount(0);

  await shelf(page, "Active")
    .getByRole("button", { name: /^2 child threads/ })
    .click();
  const child = shelf(page, "Active").getByRole("link", { name: new RegExp(children[0].title) });
  await child.hover();
  await expectInsideSidebar(page, child, edge, "bottom");
  await page.mouse.move(900, 590);
  await expect(card).toHaveCount(0);

  await rpc(request, "updateSidebarSettings", { threadDisplay: "compact-all" });
  const last = link(page, "Delta follow-up");
  await expect.poll(async () => (await last.boundingBox()).height).toBeLessThan(45);
  await last.hover();
  await expectInsideSidebar(page, last, edge, "bottom");
  await page.mouse.move(900, 50);
  await expect(card).toHaveCount(0);
  const { y, height } = await last.boundingBox();
  await page.setViewportSize({ width: 1100, height: Math.ceil(y + height + 60) });
  await last.hover();
  await expectInsideSidebar(page, last, edge, "top");
});
