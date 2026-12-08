import { test, expect, signIn, signOut, nav, ACCOUNTS } from "../support/fixtures.js";

test.describe("signing in and out", () => {
  test("an administrator signs in, sees the dashboard and signs out again", async ({ page }) => {
    await signIn(page, ACCOUNTS.admin);

    await expect(page).toHaveURL("/");
    await expect(page.getByRole("heading", { name: "Dashboard", level: 1 })).toBeVisible();
    await expect(page.locator(".sidebar-user-email")).toHaveText(ACCOUNTS.admin.email);
    await expect(page.locator(".sidebar-role")).toHaveText("Administrator");
    await expect(nav(page).getByRole("link", { name: "Users" })).toBeVisible();

    await signOut(page);
    await expect(page).toHaveURL(/\/login$/);
  });

  test("a wrong password shows an error and does not sign anyone in", async ({ page }) => {
    await signIn(page, ACCOUNTS.admin, "definitely-not-the-password");

    await expect(page.getByRole("alert")).toContainText("Invalid credentials");
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole("heading", { name: "Sign in to your account" })).toBeVisible();
  });

  test("an unknown email gets the same error (no hint whether an account exists)", async ({ page }) => {
    await signIn(page, "nobody@e2e.test");
    await expect(page.getByRole("alert")).toContainText("Invalid credentials");
  });

  test("pages that need a login send visitors to the sign-in page", async ({ page }) => {
    for (const path of ["/employees", "/payroll-runs", "/users", "/portal"]) {
      await page.goto(path);
      await expect(page).toHaveURL(/\/login$/);
    }
  });

  test("the session survives a reload, and signing out ends it", async ({ page }) => {
    await signIn(page, ACCOUNTS.admin);
    await expect(page.getByRole("heading", { name: "Dashboard", level: 1 })).toBeVisible();

    await page.reload();
    await expect(page.getByRole("heading", { name: "Dashboard", level: 1 })).toBeVisible();

    await signOut(page);
    await page.goto("/employees");
    await expect(page).toHaveURL(/\/login$/);
  });

  test("a signed-in user who opens the sign-in page is sent to the app", async ({ page }) => {
    await signIn(page, ACCOUNTS.admin);
    await expect(page.getByRole("heading", { name: "Dashboard", level: 1 })).toBeVisible();
    await page.goto("/login");
    await expect(page).toHaveURL("/");
  });
});
