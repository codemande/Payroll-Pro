import { test, expect, signIn, nav, API, ACCOUNTS, period, monthLong } from "../support/fixtures.js";

// Starting salaries: 3000 + 4000 + 2500 + 5000 = 14,500 gross. Everyone pays 10% tax, so net pay is 90%.
const THIS = period();
const NET = { "Ada Okafor": "$2,700.00", "Ben Carter": "$3,600.00", "Chidi Eze": "$2,250.00", "Dana Lopez": "$4,500.00" };

const openRuns = async (page, who = ACCOUNTS.admin) => {
  await signIn(page, who);
  await nav(page).getByRole("link", { name: "Payroll Runs", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Payroll Runs", level: 1 })).toBeVisible();
};

const runPayroll = async (page) => {
  await page.getByRole("button", { name: "Run payroll" }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: "Run payroll" }).click();
  await expect(page.getByRole("heading", { name: `Payroll for ${monthLong(THIS)}`, level: 1 })).toBeVisible();
};

test.describe("payroll runs", () => {
  test("running payroll for a month saves a draft with one correct payslip line per employee", async ({ page }) => {
    await openRuns(page);
    await expect(page.getByText("No payroll runs yet")).toBeVisible();

    await runPayroll(page);
    await expect(page.getByText(`Draft payroll run for ${monthLong(THIS)} created`)).toBeVisible();
    await expect(page.getByText("Draft", { exact: true }).first()).toBeVisible();
    await expect(page.getByRole("button", { name: /Lock payroll/ })).toBeVisible();

    for (const [name, net] of Object.entries(NET)) {
      await expect(page.getByRole("row", { name: new RegExp(name) })).toContainText(net);
    }
    // Net pay of everyone: 13,050.00
    await expect(page.locator(".run-stats")).toContainText("$13,050.00");
  });

  test("the same month cannot be run twice", async ({ page }) => {
    await openRuns(page);
    await runPayroll(page);
    await nav(page).getByRole("link", { name: "Payroll Runs", exact: true }).click();

    await page.getByRole("button", { name: "Run payroll" }).first().click();
    const dialog = page.getByRole("dialog");
    // The dialog suggests the next free month, so ask for the taken one by typing it
    await dialog.getByLabel("Month").fill(THIS);
    await expect(dialog.getByRole("alert")).toContainText("already exists");
    await expect(dialog.getByRole("button", { name: "Run payroll" })).toBeDisabled();
  });

  test("a draft can be deleted and run again", async ({ page }) => {
    await openRuns(page);
    await runPayroll(page);

    await page.getByRole("button", { name: /Delete/ }).first().click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete draft" }).click();
    await expect(page.getByText("Draft payroll run deleted")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Payroll Runs", level: 1 })).toBeVisible();
    await expect(page.getByText("No payroll runs yet")).toBeVisible();

    await runPayroll(page); // the month is free again
    await expect(page.getByText(`Draft payroll run for ${monthLong(THIS)} created`)).toBeVisible();
  });

  test("locking is permanent: the run shows as locked, its buttons go, and the server refuses changes", async ({ page }) => {
    await openRuns(page);
    await runPayroll(page);
    const runId = page.url().split("/").pop();

    await page.getByRole("button", { name: /Lock payroll/ }).click();
    const confirm = page.getByRole("alertdialog");
    await expect(confirm).toContainText(`Lock payroll for ${monthLong(THIS)}?`);
    await expect(confirm).toContainText("This is permanent");
    await confirm.getByRole("button", { name: "Lock permanently" }).click();

    await expect(page.getByText(`Payroll for ${monthLong(THIS)} is locked`)).toBeVisible();
    const banner = page.locator(".run-banner-locked");
    await expect(banner).toContainText("Locked");
    await expect(banner).toContainText("These figures are permanent");
    await expect(banner).toContainText(ACCOUNTS.admin.email);
    await expect(page.getByRole("button", { name: /Lock payroll/ })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Recalculate/ })).toHaveCount(0);

    // Figures are frozen, and the API agrees: no recalculating, no deleting
    const recalc = await page.request.post(`${API}/api/payroll/runs/${runId}/recalculate`);
    expect(recalc.status()).toBeGreaterThanOrEqual(400);
    const del = await page.request.delete(`${API}/api/payroll/runs/${runId}`);
    expect(del.status()).toBeGreaterThanOrEqual(400);
    const still = await (await page.request.get(`${API}/api/payroll/runs/${runId}`)).json();
    expect(still.status).toBe("locked");
    expect(still.lines).toHaveLength(4);
  });

  test("a payslip PDF can be downloaded from the locked run", async ({ page }) => {
    await openRuns(page);
    await runPayroll(page);
    await page.getByRole("button", { name: /Lock payroll/ }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Lock permanently" }).click();
    await expect(page.locator(".run-banner-locked")).toBeVisible();

    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Download payslip for Ben Carter" }).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/\.pdf$/i);
  });

  test("a locked run appears in the list with its status and opens with the locked banner", async ({ page, db }) => {
    await db.lockRun(period(1));
    await openRuns(page);

    const row = page.getByRole("row", { name: new RegExp(monthLong(period(1))) });
    await expect(row).toContainText("Locked");
    await row.getByRole("link").first().click();
    await expect(page.getByRole("heading", { name: `Payroll for ${monthLong(period(1))}`, level: 1 })).toBeVisible();
    await expect(page.locator(".run-banner-locked")).toBeVisible();
  });

  test("a payroll run is recorded in the audit log", async ({ page }) => {
    await openRuns(page);
    await runPayroll(page);
    await page.getByRole("button", { name: /Lock payroll/ }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Lock permanently" }).click();
    await expect(page.locator(".run-banner-locked")).toBeVisible();

    await nav(page).getByRole("link", { name: "Audit Log", exact: true }).click();
    await expect(page.getByText(`Locked the payroll run for ${monthLong(THIS)}`)).toBeVisible();
  });
});
