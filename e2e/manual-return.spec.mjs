import { expect } from "@playwright/test";
import { test, fixture, rpc, shelf, link, menu, expand, reset, open } from "./helpers.mjs";

for (const method of ["Park", "Snooze"]) {
  test(`Undo of ${method} keeps an unopened return in Active across reload`, async ({ page, request }) => {
    const { id: threadId, title } = fixture.threads[0];
    const token = async () =>
      (await rpc(request, "listLifecycle")).rows.find((row) => row.threadId === threadId)?.returnToken;
    await reset(request);
    await page.clock.setFixedTime(Date.now() + 8 * 3_600_000);
    await rpc(request, "park", { threadId });
    await rpc(request, "resume", { threadId });
    const original = await token();
    expect(original).toBeTruthy();
    await rpc(request, "updateSidebarSettings", {
      inactiveThreadsEnabled: true,
      inactiveAfterHours: 6,
      keepUnreadThreadsActive: false,
    });
    await open(page);
    await expect(shelf(page, "Inactive")).toBeVisible();
    if (method === "Park") {
      await (await menu(page, title)).getByRole("menuitem", { name: "Park thread", exact: true }).click();
    } else {
      await link(page, title).hover();
      await shelf(page, "Active").getByRole("combobox", { name: "Snooze thread" }).click();
      await page.getByRole("option", { name: "1 hour", exact: true }).click();
    }
    await expect(shelf(page, method === "Park" ? "Parked" : "Snoozed")).toBeVisible();
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(link(page, title)).toBeVisible();
    const restored = await token();
    expect(restored).toBeTruthy();
    expect(restored).not.toBe(original);
    await page.reload();
    await expect(shelf(page, "Inactive")).toBeVisible();
    await expect(link(page, title)).toBeVisible();
    expect(await token()).toBe(restored);
    await link(page, title).click();
    await expect(page).toHaveURL(new RegExp(threadId));
    await expect.poll(token).toBeUndefined();
  });
}

for (const [method, from, action] of [
  ["park", "Parked", "Resume"],
  ["snooze", "Snoozed", "Wake now"],
  ["settle", "Settled", "Un-settle"],
]) {
  test(`${action} keeps an old thread in Active across reload until opened`, async ({ page, request }) => {
    const { id: threadId, title } = fixture.threads[0];
    const row = async () => (await rpc(request, "listLifecycle")).rows.find((item) => item.threadId === threadId);
    await reset(request);
    // Make the seeds old enough for Inactive without waiting or changing bb's data.
    await page.clock.setFixedTime(Date.now() + 8 * 3_600_000);
    await rpc(request, "updateSidebarSettings", { inactiveThreadsEnabled: false });
    await rpc(request, method, { threadId, ...(method === "snooze" && { snoozedUntil: Date.now() + 24 * 3_600_000 }) });
    await open(page);
    await rpc(request, "updateSidebarSettings", {
      inactiveThreadsEnabled: true,
      inactiveAfterHours: 6,
      keepUnreadThreadsActive: false,
    });
    await expect(shelf(page, "Inactive")).toBeVisible();
    await expand(page, from);
    await (await menu(page, title, from)).getByRole("menuitem", { name: action, exact: true }).click();
    await expect(link(page, title)).toBeVisible();
    await expect(shelf(page, "Active").getByRole("button", { name: "Dismiss Woke marker" })).toHaveCount(0);
    const token = (await row()).returnToken;
    expect(token).toBeTruthy();
    await page.reload();
    await expect(shelf(page, "Inactive")).toBeVisible();
    await expect(link(page, title)).toBeVisible();
    expect((await row()).returnToken).toBe(token);
    await link(page, title).click();
    await expect(page).toHaveURL(new RegExp(threadId));
    await expect.poll(async () => (await row())?.returnToken).toBeUndefined();
  });
}
