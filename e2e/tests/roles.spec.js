import { test, expect, signIn, nav, API, ACCOUNTS, period, monthLong } from "../support/fixtures.js";

const link = (page, name) => nav(page).getByRole("link", { name, exact: true });

test.describe("HR: day-to-day work, but not the administrator's powers", () => {
  test("the menu leaves out the audit log and users, and tax rules are view-only", async ({ page }) => {
    await signIn(page, ACCOUNTS.hr);
    await expect(page.getByRole("heading", { name: "Dashboard", level: 1 })).toBeVisible();
    await expect(page.locator(".sidebar-role")).toHaveText("HR");

    for (const name of ["Employees", "Positions", "Deductions", "Tax Rules", "Leave", "Attendance", "Payroll Runs"]) {
      await expect(link(page, name)).toBeVisible();
    }
    await expect(link(page, "Audit Log")).toHaveCount(0);
    await expect(link(page, "Users")).toHaveCount(0);

    await link(page, "Tax Rules").click();
    await expect(page.getByRole("heading", { name: "Tax Rules", level: 1 })).toBeVisible();
    await expect(page.getByText("View only: only administrators can change tax rules")).toBeVisible();
    await expect(page.getByRole("button", { name: "Add rule set" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Start from an example" })).toHaveCount(0);
  });

  test("typing the address of the audit log or the users page shows 'not available to your role'", async ({ page }) => {
    await signIn(page, ACCOUNTS.hr);
    await expect(page.getByRole("heading", { name: "Dashboard", level: 1 })).toBeVisible();

    for (const path of ["/audit-log", "/users"]) {
      await page.goto(path);
      await expect(page.getByText("This page is not available to your role")).toBeVisible();
    }
  });

  test("HR can run payroll but cannot lock it, in the screen or through the API", async ({ page }) => {
    await signIn(page, ACCOUNTS.hr);
    await link(page, "Payroll Runs").click();
    await page.getByRole("button", { name: "Run payroll" }).first().click();
    await page.getByRole("dialog").getByRole("button", { name: "Run payroll" }).click();

    await expect(page.getByRole("heading", { name: `Payroll for ${monthLong(period())}`, level: 1 })).toBeVisible();
    await expect(page.getByRole("button", { name: /Recalculate/ })).toBeVisible();
    await expect(page.getByRole("button", { name: /Lock payroll/ })).toHaveCount(0);

    // The button being hidden is only a courtesy: the server refuses too
    const runId = page.url().split("/").pop();
    const attempt = await page.request.post(`${API}/api/payroll/runs/${runId}/lock`);
    expect(attempt.status()).toBe(403);
    expect((await attempt.json()).code).toBe("ADMIN_REQUIRED");
  });

  test("the server refuses HR on tax rules, the audit log and users", async ({ page }) => {
    await signIn(page, ACCOUNTS.hr);
    await expect(page.getByRole("heading", { name: "Dashboard", level: 1 })).toBeVisible();

    expect((await page.request.get(`${API}/api/audit-log`)).status()).toBe(403);
    expect((await page.request.get(`${API}/api/users`)).status()).toBe(403);
    const rule = await page.request.post(`${API}/api/tax-rules`, { data: { name: "Sneaky rule" } });
    expect(rule.status()).toBe(403);
  });
});

test.describe("the read-only demo (viewer)", () => {
  test("'Try the demo' signs in without a password and shows the read-only banner", async ({ page }) => {
    await page.goto("/login");
    await page.getByRole("button", { name: "Try the demo" }).click();

    await expect(page.getByRole("heading", { name: "Dashboard", level: 1 })).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "Demo mode: read-only" })).toBeVisible();
    await expect(page.locator(".sidebar-role")).toHaveText("Viewer");
    // A viewer may read the audit log but has no Users page
    await expect(link(page, "Audit Log")).toBeVisible();
    await expect(link(page, "Users")).toHaveCount(0);
  });

  test("every control that changes something is gone, and the server refuses writes anyway", async ({ page }) => {
    await page.goto("/login");
    await page.getByRole("button", { name: "Try the demo" }).click();
    await link(page, "Employees").click();

    await expect(page.getByRole("heading", { name: "Employees", level: 1 })).toBeVisible();
    await expect(page.getByText("Ada Okafor")).toBeVisible();
    await expect(page.getByRole("button", { name: "Add Employee" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Edit employee" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Delete employee" })).toHaveCount(0);

    const write = await page.request.post(`${API}/api/positions`, { data: { title: "Intruder" } });
    expect(write.status()).toBe(403);
    expect((await write.json()).code).toBe("DEMO_READ_ONLY");

    await link(page, "Payroll Runs").click();
    await expect(page.getByRole("button", { name: "Run payroll" })).toHaveCount(0);
  });

  test("the demo can look at the audit log", async ({ page }) => {
    await page.goto("/login");
    await page.getByRole("button", { name: "Try the demo" }).click();
    await link(page, "Audit Log").click();
    await expect(page.getByRole("heading", { name: "Audit Log", level: 1 })).toBeVisible();
  });
});
