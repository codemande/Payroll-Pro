import { test, expect, signIn, signOut, API, ACCOUNTS, period, monthLong } from "../support/fixtures.js";

test.describe("employee portal", () => {
  test("an employee lands in the portal and sees only the portal menu", async ({ page }) => {
    await signIn(page, ACCOUNTS.employee);

    await expect(page).toHaveURL(/\/portal$/);
    const menu = page.locator(".sidebar-nav");
    for (const name of ["Overview", "My payslips", "My leave", "My attendance", "My profile"]) {
      await expect(menu.getByRole("link", { name, exact: true })).toBeVisible();
    }
    for (const name of ["Employees", "Payroll Runs", "Users", "Tax Rules", "Audit Log"]) {
      await expect(menu.getByRole("link", { name, exact: true })).toHaveCount(0);
    }
  });

  test("an employee cannot open the administrator pages, and the server refuses the data", async ({ page }) => {
    await signIn(page, ACCOUNTS.employee);
    await expect(page).toHaveURL(/\/portal$/);

    for (const path of ["/", "/employees", "/payroll-runs", "/users"]) {
      await page.goto(path);
      await expect(page).toHaveURL(/\/portal$/);
    }
    for (const path of ["/api/employees", "/api/payroll/runs", "/api/users", "/api/audit-log"]) {
      expect((await page.request.get(`${API}${path}`)).status(), path).toBe(403);
    }
  });

  test("the employee sees only their own payslips, and only from locked months", async ({ page, db }) => {
    await db.lockRun(period(2));
    await db.lockRun(period(1));
    await db.lockRun(period(0), { lock: false }); // a draft: not final, so not visible to employees

    await signIn(page, ACCOUNTS.employee);
    await page.getByRole("link", { name: "My payslips", exact: true }).click();
    await expect(page.getByRole("heading", { name: "My payslips", level: 1 })).toBeVisible();

    const rows = page.locator("tbody tr");
    await expect(rows).toHaveCount(2);
    await expect(page.getByRole("row", { name: new RegExp(monthLong(period(1))) })).toBeVisible();
    await expect(page.getByRole("row", { name: new RegExp(monthLong(period(2))) })).toBeVisible();
    await expect(page.getByRole("row", { name: new RegExp(monthLong(period(0))) })).toHaveCount(0);
    // Ada Okafor earns 3,000 with 10% tax. Nobody else's pay (4,000, 2,500, 5,000) is anywhere on the page.
    for (const row of await rows.all()) {
      await expect(row).toContainText("$3,000.00");
      await expect(row).toContainText("$2,700.00");
    }
    for (const other of ["$4,000.00", "$2,500.00", "$5,000.00", "$3,600.00", "$13,050.00"]) {
      await expect(page.getByText(other)).toHaveCount(0);
    }

    // The API behind the page returns the same two payslips, all hers
    const { payslips: mine } = await (await page.request.get(`${API}/api/me/payslips`)).json();
    expect(mine.map((p) => p.period).sort()).toEqual([period(2), period(1)].sort());
    expect(mine.every((p) => p.net === 2700)).toBe(true);
  });

  test("a payslip can be downloaded, and a month without a locked run is not found", async ({ page, db }) => {
    await db.lockRun(period(1));
    await signIn(page, ACCOUNTS.employee);
    await page.getByRole("link", { name: "My payslips", exact: true }).click();

    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: `Download payslip for ${monthLong(period(1))}` }).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/\.pdf$/i);

    expect((await page.request.get(`${API}/api/me/payslips/${period(5)}`)).status()).toBe(404);
  });

  test("with no locked payroll yet the page says so", async ({ page }) => {
    await signIn(page, ACCOUNTS.employee);
    await page.getByRole("link", { name: "My payslips", exact: true }).click();
    await expect(page.getByText("No payslips yet")).toBeVisible();
  });

  test("the profile page shows only the employee's own record", async ({ page }) => {
    await signIn(page, ACCOUNTS.employee);
    await page.getByRole("link", { name: "My profile", exact: true }).click();
    await expect(page.getByRole("heading", { name: "My profile", level: 1 })).toBeVisible();
    await expect(page.getByText("Ada Okafor").first()).toBeVisible();
    await expect(page.getByText("EMP-1001")).toBeVisible();
    await expect(page.getByText("Ben Carter")).toHaveCount(0);
  });

  test("signing out of the portal returns to the sign-in page", async ({ page }) => {
    await signIn(page, ACCOUNTS.employee);
    await expect(page).toHaveURL(/\/portal$/);
    await signOut(page);
    await page.goto("/portal/payslips");
    await expect(page).toHaveURL(/\/login$/);
  });
});
