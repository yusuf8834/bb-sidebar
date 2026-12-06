import { mkdirSync } from "node:fs";
import { expect } from "@playwright/test";
import { test, fixture, cli, shelf, link, reset, open } from "./helpers.mjs";

// Review screenshots for the topic filter and Topic sort; e2e-artifacts is ignored by git.
const ARTIFACTS = "e2e-artifacts/topics";

async function snap(page, name) {
  mkdirSync(ARTIFACTS, { recursive: true });
  await page.mouse.move(1000, 750);
  const box = await page.locator("[data-bb-sidebar-root]").boundingBox();
  await page.screenshot({
    path: `${ARTIFACTS}/${name}.png`,
    animations: "disabled",
    clip: { x: 0, y: 0, width: box.x + box.width, height: 520 },
  });
}

async function withTopics(run) {
  const [atlas, birch, cedar, delta] = fixture.threads;
  const created = [];
  try {
    for (const name of ["Billing", "Search"]) {
      const result = await cli(["thread", "section", "create", name]);
      created.push(result.section?.id ?? result.id);
    }
    const [billing, search] = created;
    await cli(["thread", "update", atlas.id, "--section", billing]);
    await cli(["thread", "update", birch.id, "--section", billing]);
    await cli(["thread", "update", cedar.id, "--section", search]);
    await cli(["thread", "unread", atlas.id]);
    await run({ atlas, birch, cedar, delta });
  } finally {
    for (const thread of fixture.threads) await cli(["thread", "update", thread.id, "--clear-section"]);
    for (const id of created) await cli(["thread", "section", "delete", id, "--yes"]);
  }
}

test("topic filter narrows every shelf to the picked topics", async ({ page, request }) => {
  await reset(request);
  await withTopics(async ({ atlas, birch, cedar, delta }) => {
    await open(page);
    const trigger = page.getByRole("button", { name: "Topic scope: All topics" });
    await expect(trigger).toBeVisible();
    await snap(page, "filter-closed");
    await trigger.click();
    const grid = page.getByRole("grid", { name: "Topics" });
    await expect(grid.getByRole("row")).toHaveText([/All topics/, /Billing/, /Search/, /No topic/]);
    await snap(page, "filter-open");
    await grid.getByRole("row", { name: "Billing" }).click();
    await page.getByRole("button", { name: "Done" }).click();
    await expect(page.getByRole("button", { name: "Topic scope: Billing" })).toBeVisible();
    await expect(grid).toBeHidden();
    await expect(link(page, atlas.title)).toBeVisible();
    await expect(link(page, birch.title)).toBeVisible();
    await expect(link(page, cedar.title)).toHaveCount(0);
    await expect(link(page, delta.title)).toHaveCount(0);
    await snap(page, "filter-billing");
    await page.reload();
    await expect(page.getByRole("button", { name: "Topic scope: Billing" })).toBeVisible();
    await page.getByRole("button", { name: "Reset topic filter" }).click();
    await expect(link(page, cedar.title)).toBeVisible();
  });
});

test("Topic sort groups Active under topic headers and folds quiet topics", async ({ page, request }) => {
  await reset(request);
  await withTopics(async ({ atlas, birch, cedar }) => {
    await open(page);
    await page.getByRole("button", { name: /^Sort active threads:/ }).click();
    const picker = page.getByRole("dialog", { name: "Sort active threads" });
    await picker.getByText("Topic", { exact: true }).click();
    await expect(picker).toBeHidden();
    const active = shelf(page, "Active");
    const billing = active.getByRole("region", { name: "Billing topic" });
    await expect(billing.getByRole("link", { name: new RegExp(`${atlas.title}$`) })).toBeVisible();
    await expect(billing.getByRole("link", { name: new RegExp(`${birch.title}$`) })).toHaveCount(0);
    const search = active.getByRole("region", { name: "Search topic" });
    await expect(search.getByRole("button", { name: "Search (1)" })).toHaveAttribute("aria-expanded", "false");
    await expect(search.getByRole("link", { name: new RegExp(`${cedar.title}$`) })).toHaveCount(0);
    await snap(page, "topic-sort");
    await billing.getByRole("button", { name: "1 quiet" }).click();
    await expect(billing.getByRole("link", { name: new RegExp(`${birch.title}$`) })).toBeVisible();
  });
});
