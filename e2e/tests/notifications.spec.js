import { test, expect, signIn as rawSignIn, signOut, nav, ACCOUNTS, period, monthLong, futureWeekday } from "../support/fixtures.js";
import { expectAccessible } from "../support/a11y.js";

// Notifications (the bell) and payslip emails. The e2e server uses the fake mail sender: emails are recorded and never sent.
// signIn only clicks the button: wait until the app has really loaded before moving on, or a following page.goto can cancel the login
const signIn = async (page, who) => {
  await rawSignIn(page, who);
  await expect(page.getByRole("button", { name: "Sign Out" })).toBeVisible();
};
const MONTH = monthLong(period(1));
const bell = (page) => page.getByRole("link", { name: /^Notifications, / }).filter({ visible: true });

test.describe("the notification bell", () => {
  test("an administrator locks a run: HR and the employee get a notification, the bell counts and clears", async ({ page, db }) => {
    await db.lockRun(period(1)); // locked by the admin account
    await signIn(page, ACCOUNTS.hr);
    await expect(bell(page)).toHaveAccessibleName("Notifications, 1 unread");

    await bell(page).click();
    await expect(page.getByRole("heading", { name: "Notifications", level: 1 })).toBeVisible();
    await expect(page).toHaveTitle("Notifications | PayrollPro");
    const item = page.getByRole("listitem").filter({ hasText: `Payroll for ${MONTH} was locked` });
    await expect(item).toBeVisible();
    await item.getByRole("button", { name: /Mark read/ }).click();
    await expect(bell(page)).toHaveAccessibleName("Notifications, none unread");
    await expectAccessible(page);

    // The employee has their own bell and page
    await page.getByRole("button", { name: "Sign Out" }).click();
    await signIn(page, ACCOUNTS.employee);
    await expect(bell(page)).toHaveAccessibleName("Notifications, 1 unread");
    await bell(page).click();
    await expect(page).toHaveURL(/\/portal\/notifications/);
    await expect(page.locator(".notification-title", { hasText: `Your payslip for ${MONTH} is ready` })).toBeVisible();
    await page.getByRole("button", { name: "Mark all as read" }).click();
    await expect(bell(page)).toHaveAccessibleName("Notifications, none unread");
    await expectAccessible(page);
  });

  test("a leave request notifies HR and the decision notifies the employee", async ({ page }) => {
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
    await expect(bell(page)).toHaveAccessibleName("Notifications, 1 unread");
    await bell(page).click();
    await expect(page.locator(".notification-title", { hasText: "New leave request from Ada Okafor" })).toBeVisible();
    await nav(page).getByRole("link", { name: "Leave", exact: true }).click();
    await page.getByRole("button", { name: "Reject leave for Ada" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Reject request" }).click();
    await expect(page.getByText("Request rejected")).toBeVisible();
    await signOut(page);

    await signIn(page, ACCOUNTS.employee);
    await expect(bell(page)).toHaveAccessibleName("Notifications, 1 unread");
    await bell(page).click();
    await expect(page.locator(".notification-title", { hasText: "Your leave request was not approved" })).toBeVisible();
  });

  test("email preferences can be switched off and stay off", async ({ page }) => {
    await signIn(page, ACCOUNTS.employee);
    await page.goto("/portal/notifications");
    const box = page.getByLabel(/Email me my payslip each month/);
    await expect(box).toBeChecked();
    await box.uncheck();
    await expect(box).not.toBeChecked();
    await page.reload();
    await expect(page.getByLabel(/Email me my payslip each month/)).not.toBeChecked();
  });

  test("the read-only demo viewer sees the bell but cannot change anything", async ({ page }) => {
    await page.goto("/login");
    await page.getByRole("button", { name: /demo/i }).first().click();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.goto("/notifications");
    await expect(page.getByRole("heading", { name: "Notifications", level: 1 })).toBeVisible();
    await expect(page.getByRole("button", { name: "Mark all as read" })).toHaveCount(0);
    await expect(page.getByLabel(/Email me about new notifications/)).toBeDisabled();
  });
});

const futureDay = (days) => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  while ([0, 6].includes(d.getUTCDay())) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

test.describe("emailing payslips", () => {
  test("an administrator emails the payslips of a locked run and sees every status", async ({ page, db }) => {
    const run = await db.lockRun(period(1));
    await signIn(page, ACCOUNTS.admin);
    await page.goto(`/payroll-runs/${run.id}`);
    const card = page.locator(".email-panel");
    await expect(card.getByRole("heading", { name: "Email payslips" })).toBeVisible();
    await expect(card).toContainText("Demo mode: emails are recorded here but never sent.");
    await expect(card.locator("tbody tr")).toHaveCount(4);

    await card.getByRole("button", { name: "Email 4 payslips" }).click();
    await expect(page.getByText("Queued 4 payslip emails")).toBeVisible();
    await expect(card.getByText("Sent", { exact: true })).toHaveCount(4, { timeout: 15_000 });
    await expect(card.getByRole("button", { name: "Email payslips", exact: true })).toBeDisabled();
    await expectAccessible(page);

    // The fake sender keeps a copy of each email
    await card.getByRole("button", { name: /View email to Ada Okafor/ }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("ada.okafor@e2e.test");
    await expect(dialog).toContainText(`Your payslip for ${MONTH}`);
    await expect(dialog).toContainText(".pdf");
    await page.keyboard.press("Escape");

    // The send is in the audit log
    await page.goto("/audit-log");
    await expect(page.getByText(/Queued 4 payslip emails/).first()).toBeVisible();
  });

  test("a failing address is shown, then fixed and sent again", async ({ page, db }) => {
    await db.setEmployeeEmail("EMP-1002", "ben@fail.example");
    const run = await db.lockRun(period(1));
    await signIn(page, ACCOUNTS.admin);
    await page.goto(`/payroll-runs/${run.id}`);
    const card = page.locator(".email-panel");
    await card.getByRole("button", { name: "Email 4 payslips" }).click();
    await expect(card.getByText("Sent", { exact: true })).toHaveCount(3, { timeout: 15_000 });
    const row = card.getByRole("row", { name: /Ben Carter/ });
    await expect(row.getByText("Failed")).toBeVisible();
    await expect(row).toContainText("told to fail");

    // After fixing the address, the same button sends the one that failed (and only that one)
    await db.setEmployeeEmail("EMP-1002", "ben.carter@e2e.test");
    await page.reload();
    await page.locator(".email-panel").getByRole("button", { name: "Email 1 payslip" }).click();
    await expect(card.getByText("Sent", { exact: true })).toHaveCount(4, { timeout: 15_000 });
  });

  test("a temporary failure is retried by itself and the log shows the extra attempt", async ({ page, db }) => {
    await db.setEmployeeEmail("EMP-1003", `chidi+${Date.now()}@flaky.example`);
    const run = await db.lockRun(period(1));
    await signIn(page, ACCOUNTS.admin);
    await page.goto(`/payroll-runs/${run.id}`);
    const card = page.locator(".email-panel");
    await card.getByRole("button", { name: "Email 4 payslips" }).click();
    await expect(card.getByText("Sent", { exact: true })).toHaveCount(4, { timeout: 20_000 });
    await expect(card.getByRole("row", { name: /Chidi Eze/ })).toContainText("2 attempts");
  });

  test("an employee who switched payslip emails off is skipped", async ({ page, db }) => {
    await signIn(page, ACCOUNTS.employee);
    await page.goto("/portal/notifications");
    await page.getByLabel(/Email me my payslip each month/).uncheck();
    await expect(page.getByLabel(/Email me my payslip each month/)).not.toBeChecked();
    await page.getByRole("button", { name: "Sign Out" }).click();

    const run = await db.lockRun(period(1));
    await signIn(page, ACCOUNTS.admin);
    await page.goto(`/payroll-runs/${run.id}`);
    const card = page.locator(".email-panel");
    await expect(card.getByRole("row", { name: /Ada Okafor/ })).toContainText("Opted out");
    await expect(card.getByRole("button", { name: "Email 3 payslips" })).toBeVisible();
  });

  test("HR can send, a viewer cannot, and a draft run has no email panel", async ({ page, db }) => {
    const draft = await db.lockRun(period(2), { lock: false });
    const run = await db.lockRun(period(1));
    await signIn(page, ACCOUNTS.hr);
    await page.goto(`/payroll-runs/${draft.id}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.locator(".email-panel")).toHaveCount(0);
    await page.goto(`/payroll-runs/${run.id}`);
    await expect(page.getByRole("button", { name: "Email 4 payslips" })).toBeVisible();
    await page.getByRole("button", { name: "Sign Out" }).click();

    await page.goto("/login");
    await page.getByRole("button", { name: /demo/i }).first().click();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page.goto(`/payroll-runs/${run.id}`);
    await expect(page.locator(".email-panel")).toBeVisible();
    await expect(page.getByRole("button", { name: /^Email \d+ payslips?$/ })).toHaveCount(0);
  });
});
