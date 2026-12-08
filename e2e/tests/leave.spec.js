import { test, expect, signIn, signOut, nav, ACCOUNTS, futureWeekday } from "../support/fixtures.js";

// An employee asks for a day off in the portal, an administrator approves it, the employee sees the answer.
test.describe("leave: request and approval", () => {
  test("a request made in the employee portal is approved by an administrator", async ({ page }) => {
    const day = futureWeekday(14);

    // 1. The employee asks for one day of annual leave
    await signIn(page, ACCOUNTS.employee);
    await expect(page).toHaveURL(/\/portal$/);
    await page.getByRole("link", { name: "My leave", exact: true }).click();
    await expect(page.getByRole("heading", { name: "My leave", level: 1 })).toBeVisible();
    await page.getByRole("button", { name: "Request leave" }).first().click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Leave type").click();
    await page.getByRole("option", { name: "Annual leave" }).click();
    await dialog.getByLabel("Start date").fill(day);
    await dialog.getByLabel("End date").fill(day);
    await dialog.getByLabel("Reason (optional)").fill("Family event");
    await dialog.getByRole("button", { name: "Send request" }).click();

    await expect(page.getByText("Leave request sent")).toBeVisible();
    const mine = page.getByRole("row", { name: /Family event|Annual leave/ }).first();
    await expect(mine).toContainText("Pending");
    await signOut(page);

    // 2. The administrator sees it in the queue and approves it
    await signIn(page, ACCOUNTS.admin);
    await nav(page).getByRole("link", { name: "Leave", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Leave", level: 1 })).toBeVisible();
    const queued = page.getByRole("row", { name: /Ada Okafor/ });
    await expect(queued).toContainText("Pending");
    await expect(queued).toContainText("Annual leave");
    await page.getByRole("button", { name: "Approve leave for Ada" }).click();
    await expect(page.getByText("Approved: Ada Okafor")).toBeVisible();
    await expect(page.getByRole("row", { name: /Ada Okafor/ })).toContainText("Approved");
    await signOut(page);

    // 3. The employee sees the decision
    await signIn(page, ACCOUNTS.employee);
    await page.getByRole("link", { name: "My leave", exact: true }).click();
    await expect(page.getByRole("row", { name: /Annual leave/ }).first()).toContainText("Approved");
  });

  test("a rejected request shows as rejected to the employee", async ({ page }) => {
    const day = futureWeekday(21);

    await signIn(page, ACCOUNTS.employee);
    await page.getByRole("link", { name: "My leave", exact: true }).click();
    await page.getByRole("button", { name: "Request leave" }).first().click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Leave type").click();
    await page.getByRole("option", { name: "Annual leave" }).click();
    await dialog.getByLabel("Start date").fill(day);
    await dialog.getByLabel("End date").fill(day);
    await dialog.getByRole("button", { name: "Send request" }).click();
    await expect(page.getByText("Leave request sent")).toBeVisible();
    await signOut(page);

    await signIn(page, ACCOUNTS.hr);
    await nav(page).getByRole("link", { name: "Leave", exact: true }).click();
    await page.getByRole("button", { name: "Reject leave for Ada" }).click();
    await page.getByRole("dialog").getByLabel("Note (optional)").fill("Busy week");
    await page.getByRole("dialog").getByRole("button", { name: "Reject request" }).click();
    await expect(page.getByText("Request rejected")).toBeVisible();
    await signOut(page);

    await signIn(page, ACCOUNTS.employee);
    await page.getByRole("link", { name: "My leave", exact: true }).click();
    await expect(page.getByRole("row", { name: /Annual leave/ }).first()).toContainText("Rejected");
  });

  test("an administrator can record leave that is already agreed, and weekends are refused", async ({ page }) => {
    await signIn(page, ACCOUNTS.admin);
    await nav(page).getByRole("link", { name: "Leave", exact: true }).click();
    await page.getByRole("button", { name: "Add leave request" }).first().click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Employee").click();
    await page.getByRole("option", { name: /Ben Carter/ }).click();
    await dialog.getByLabel("Leave type").click();
    await page.getByRole("option", { name: "Annual leave" }).click();

    // A Saturday has no working days in it
    const sat = new Date(); sat.setUTCDate(sat.getUTCDate() + ((6 - sat.getUTCDay() + 7) % 7 || 7) + 14);
    const satText = sat.toISOString().slice(0, 10);
    await dialog.getByLabel("Start date").fill(satText);
    await dialog.getByLabel("End date").fill(satText);
    await dialog.getByRole("button", { name: "Add request" }).click();
    await expect(page.locator("[data-sonner-toast][data-type=error]")).toBeVisible();

    const day = futureWeekday(28);
    await dialog.getByLabel("Start date").fill(day);
    await dialog.getByLabel("End date").fill(day);
    await dialog.getByLabel("Already agreed: record it as approved").check();
    await dialog.getByRole("button", { name: "Add request" }).click();
    await expect(page.getByText("Leave recorded and approved")).toBeVisible();
    await expect(page.getByRole("row", { name: /Ben Carter/ })).toContainText("Approved");
  });
});
