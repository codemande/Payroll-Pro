import { test, expect, signIn, signOut, nav, API, ACCOUNTS } from "../support/fixtures.js";
import { ID } from "../harness/seed.mjs";

test.describe("users: invite, temporary password, first sign-in", () => {
  test("an administrator invites an HR user, who must choose their own password before anything else", async ({ page }) => {
    await signIn(page, ACCOUNTS.admin);
    await nav(page).getByRole("link", { name: "Users", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Users", level: 1 })).toBeVisible();

    await page.getByRole("button", { name: "Invite user" }).first().click();
    const invite = page.getByRole("dialog");
    await invite.getByLabel("Full name").fill("Nia New");
    await invite.getByLabel("Email (they sign in with this)").fill("nia.new@e2e.test");
    await invite.getByLabel("Role").click();
    await page.getByRole("option", { name: /^HR/ }).click();
    await invite.getByRole("button", { name: /Invite|Create/ }).last().click();

    // The temporary password is shown exactly once
    await expect(page.getByRole("heading", { name: "User invited" })).toBeVisible();
    const temp = (await page.getByTestId("temporary-password").textContent()).trim();
    expect(temp.length).toBeGreaterThanOrEqual(8);
    await page.getByRole("button", { name: "I have saved it" }).click();
    await expect(page.getByRole("row", { name: /nia\.new@e2e\.test/ })).toContainText("Invited");
    await signOut(page);

    // First sign-in with the temporary password: only the account page opens
    await signIn(page, "nia.new@e2e.test", temp);
    await expect(page).toHaveURL(/\/account$/);
    await expect(page.locator(".sidebar-nav").getByRole("link")).toHaveCount(0);
    await page.goto("/employees");
    await expect(page).toHaveURL(/\/account$/);

    await page.getByLabel("Current password", { exact: true }).fill(temp);
    await page.getByLabel("New password", { exact: true }).fill("My-own-pass-2");
    await page.getByLabel("Confirm new password").fill("My-own-pass-2");
    await page.getByRole("button", { name: "Save and continue" }).click();
    await expect(page.getByText("Password changed")).toBeVisible();

    // Now the app opens, with the HR menu
    await page.goto("/employees");
    await expect(page.getByRole("heading", { name: "Employees", level: 1 })).toBeVisible();
    await expect(page.locator(".sidebar-role")).toHaveText("HR");
    await signOut(page);

    // The temporary password no longer works; the new one does
    await signIn(page, "nia.new@e2e.test", temp);
    await expect(page.getByRole("alert")).toContainText("Invalid credentials");
    await signIn(page, "nia.new@e2e.test", "My-own-pass-2");
    await expect(page.getByRole("heading", { name: "Dashboard", level: 1 })).toBeVisible();
  });

  test("a deactivated user cannot sign in", async ({ page }) => {
    await signIn(page, ACCOUNTS.admin);
    await nav(page).getByRole("link", { name: "Users", exact: true }).click();
    const row = page.getByRole("row", { name: new RegExp(ACCOUNTS.hr.email) });
    await row.getByRole("button", { name: /Deactivate/ }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: /Deactivate/ }).click();
    await expect(page.getByRole("row", { name: new RegExp(ACCOUNTS.hr.email) })).toContainText("Deactivated");
    await signOut(page);

    await signIn(page, ACCOUNTS.hr);
    await expect(page.getByRole("alert")).toContainText("deactivated");
  });

  test("an administrator cannot change their own role or switch themselves off", async ({ page }) => {
    await signIn(page, ACCOUNTS.admin);
    await nav(page).getByRole("link", { name: "Users", exact: true }).click();

    const own = page.getByRole("row").filter({ has: page.getByText("You", { exact: true }) });
    await expect(own).toContainText("Not for yourself");
    await expect(own.getByRole("button")).toHaveCount(0);

    // The server says no as well, not just the screen
    const res = await page.request.put(`${API}/api/users/${ID.admin}`, { data: { role: "hr" } });
    expect(res.status()).toBe(409);
    expect((await res.json()).code).toBe("SELF_CHANGE");
  });
});
