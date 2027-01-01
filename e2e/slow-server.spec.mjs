import { expect } from "@playwright/test";
import { test, fixture, link, menu, open, reset } from "./helpers.mjs";

// The sidebar often runs against a server on another, slower machine. None of
// these moves may wait for the thread's machine before the screen moves on.
const HOLD_MS = 2000;

/** Holds the sidebar's calls to `method`, and tells when the first one was let go. */
async function hold(page, method, answer = (route) => route.continue()) {
  const held = { released: false };
  await page.route(`**/plugins/bb-sidebar/rpc/${method}`, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, HOLD_MS));
    held.released = true;
    await answer(route);
  });
  return held;
}

for (const [action, message] of [
  ["Settle", "Thread settled"],
  ["Park thread", "Thread parked"],
]) {
  test(`${action} leaves the open thread and offers Undo while its machine is still cleaning up`, async ({
    page,
    request,
  }) => {
    await reset(request);
    await open(page);
    const thread = fixture.threads[1];
    await link(page, thread.title).click();
    await expect(page).toHaveURL(new RegExp(thread.id));
    const cleanUp = await hold(page, "getReclaimResult", (route) =>
      route.fulfill({
        json: { ok: true, result: { reclaim: { closedTerminals: 0, keptTerminals: 2, stoppedRuntime: true } } },
      }),
    );
    await (await menu(page, thread.title)).getByRole("menuitem", { name: action, exact: true }).click();
    const toast = page.locator("[data-sonner-toast].bb-sidebar-toast").filter({ hasText: message });
    await expect(toast.getByRole("button", { name: "Undo", exact: true })).toBeVisible();
    await expect(page).not.toHaveURL(new RegExp(thread.id));
    expect(cleanUp.released, "the screen moved on before the clean-up was done").toBe(false);
    // The reminder joins the toast that is already up instead of adding one.
    await expect(toast).toContainText("2 terminals left running");
    await expect(toast).toHaveCount(1);
    await toast.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(link(page, thread.title)).toBeVisible();
  });
}

test("the message closes after the usual time when the clean-up had nothing to report", async ({ page, request }) => {
  await reset(request);
  await open(page);
  await hold(page, "getReclaimResult", (route) =>
    route.fulfill({
      json: { ok: true, result: { reclaim: { closedTerminals: 0, keptTerminals: 0, stoppedRuntime: false } } },
    }),
  );
  await (await menu(page, fixture.threads[1].title))
    .getByRole("menuitem", { name: "Park thread", exact: true })
    .click();
  const toast = page.locator("[data-sonner-toast].bb-sidebar-toast").filter({ hasText: "Thread parked" });
  await expect(toast).toBeVisible();
  // A hovered message stays open.
  await page.mouse.move(0, 0);
  await page.waitForTimeout(HOLD_MS + 1000);
  await expect(toast).toHaveCount(1);
  // Four seconds from the clean-up, well before the ten a reminder gets.
  await expect(toast).toHaveCount(0, { timeout: 5000 });
});
