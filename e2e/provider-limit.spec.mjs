import { join } from "node:path";
import { expect } from "@playwright/test";
import { PROVIDER_LIMIT_PROMPT, RETRIED_LIMIT_PROMPT } from "../scripts/e2e/fixture-turn.mjs";
import { test, cli, fixture, link, open, reset, rpc, shelf } from "./helpers.mjs";

/** Threads whose turn really fails on a provider limit, removed after each test. */
const limitTest = test.extend({
  limited: async ({ request }, use) => {
    const ids = [];
    await reset(request);
    await use(async (title, { retried = false, parent } = {}) => {
      const result = await cli([
        ...["thread", "spawn", "--project", fixture.projectId, "--title", title],
        ...["--prompt", retried ? RETRIED_LIMIT_PROMPT : PROVIDER_LIMIT_PROMPT, "--provider", "codex"],
        ...["--model", "gpt-5", "--environment", join(fixture.env.BB_DATA_DIR, "repo")],
        ...(parent ? ["--parent-thread", parent] : []),
      ]);
      const id = result.id ?? result.thread.id;
      ids.push(id);
      await cli(["thread", "wait", id, "--status", "error", "--timeout", "30s"]);
      if (retried) await expect.poll(async () => (await cli(["thread", "queue", "list", id])).length).toBe(1);
      return id;
    });
    for (const id of ids) await cli(["thread", "delete", id, "--yes"]);
  },
});

const AGE = /^(now|\d+m)$/;
const card = (page, title) => link(page, title).locator("xpath=ancestor::li[1]");
const status = (page, title) => card(page, title).locator("[data-limit-control] [role=status]").first();

async function cancelFromRow(page, title, name) {
  await card(page, title).hover();
  await card(page, title).getByRole("button", { name }).click();
  await page.mouse.move(600, 600);
}

limitTest("cancelling bb's retry clears the warning on every device", async ({ page, browser, limited }) => {
  const title = "Limited retry";
  await limited(title, { retried: true });
  await open(page);
  await expect(status(page, title)).toHaveText(/^Retrying at /);
  const label = await status(page, title).elementHandle();
  await label.evaluate((node) => {
    window.limitLabels = [];
    new MutationObserver(() => window.limitLabels.push(node.textContent)).observe(node, {
      childList: true,
      characterData: true,
      subtree: true,
    });
  });
  await cancelFromRow(page, title, /^Cancel bb's retry/);
  await expect(status(page, title)).toHaveText(AGE);
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => window.limitLabels)).not.toContain("Limit reached");
  await expect(card(page, title).getByRole("button", { name: /^Continue at / })).toHaveCount(1);
  // A device that was not open when the retry was cancelled.
  const other = await browser.newContext();
  try {
    const phone = await other.newPage();
    await open(phone);
    await expect(status(phone, title)).toHaveText(AGE);
  } finally {
    await other.close();
  }
  await page.reload();
  await expect(status(page, title)).toHaveText(AGE);
});

limitTest("a retry cancelled while no sidebar is open leaves no warning", async ({ page, limited }) => {
  const title = "Limited elsewhere";
  const id = await limited(title, { retried: true });
  const [{ id: queued }] = await cli(["thread", "queue", "list", id]);
  await cli(["thread", "queue", "delete", id, queued]);
  await open(page);
  await expect(status(page, title)).toHaveText(AGE);
});

limitTest(
  "cancelling Continue clears a limit that was hit again meanwhile; a new one still shows",
  async ({ page, request, limited }) => {
    const title = "Limited twice";
    const id = await limited(title);
    await open(page);
    await expect(status(page, title)).toHaveText("Limit reached");
    await rpc(request, "scheduleLimitContinue", { threadId: id, sendAt: Date.now() + 3 * 3_600_000 });
    await rpc(request, "unsnooze", { threadId: id });
    await expect(status(page, title)).toHaveText(/^Scheduled/);
    const failAgain = async () => {
      const failures = async () => (await cli(["thread", "log", id])).filter((e) => e.type === "provider/error").length;
      const before = await failures();
      await cli(["thread", "tell", id, "Try once more"]);
      await expect.poll(failures).toBe(before + 1);
      await cli(["thread", "wait", id, "--status", "error", "--timeout", "30s"]);
    };
    await failAgain();
    await expect(status(page, title)).toHaveText(/^Scheduled/);
    await cancelFromRow(page, title, /^Cancel scheduled Continue/);
    await expect(status(page, title)).toHaveText(AGE);
    await failAgain();
    await expect(status(page, title)).toHaveText("Limit reached");
  },
);

limitTest(
  "a dismissed limit shows an unsent draft and leaves no alert on its collapsed project",
  async ({ page, limited }) => {
    const title = "Limited draft";
    await limited(title, { retried: true });
    await open(page);
    await page.getByRole("button", { name: "Sort active threads: Manual order" }).click();
    await page.getByRole("dialog").getByRole("checkbox", { name: "Group by project", exact: true }).click();
    await page.keyboard.press("Escape");
    const heading = shelf(page, "Active").getByRole("button", { name: /^Sidebar smoke \(/ });
    await heading.click();
    await expect(heading).toHaveAccessibleName(/, 1 failed$/);
    await heading.click();
    await cancelFromRow(page, title, /^Cancel bb's retry/);
    await expect(status(page, title)).toHaveText(AGE);
    await heading.click();
    await expect(heading).toHaveAttribute("aria-expanded", "false");
    await expect(heading).not.toHaveAccessibleName(/failed/);
    await heading.click();

    // Continue covers the middle of the row while the pointer is on it.
    await link(page, title).click({ position: { x: 20, y: 12 } });
    await page.locator('[contenteditable="true"]').last().click();
    await page.keyboard.type("half a thought");
    await page.mouse.move(600, 600);
    await expect(status(page, title)).toHaveText("Draft");
  },
);
