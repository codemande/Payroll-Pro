import { test, expect, signIn, signOut, nav, ACCOUNTS, PASSWORD } from "../support/fixtures.js";
import { hotp, stepAt } from "../../server/src/utils/totp.js";

// What an authenticator app does: turn the secret into the 6-digit code for a 30-second step.
const codeFor = (secret, stepOffset = 0) => hotp(secret.replace(/\s/g, ""), stepAt() + stepOffset);

// Turns two-factor on for the signed-in user (the same clicks a person makes) and returns the secret and one backup code.
const turnOnTwoFactor = async (page) => {
  // let the sign-in finish first: leaving the page while the login request is still running can drop the session
  await expect(page.getByRole("heading", { name: "Dashboard", level: 1 })).toBeVisible();
  await page.goto("/security");
  await expect(page.getByText("Two-factor sign-in", { exact: false }).first()).toBeVisible();
  await page.getByRole("button", { name: "Set up two-factor" }).click();
  await page.getByLabel("Current password").fill(PASSWORD);
  await page.getByRole("button", { name: "Continue" }).click();

  const secret = (await page.getByTestId("manual-key").textContent()).trim() // inside a closed "enter the key by hand" section, so read the text, not the visible text;
  await page.getByLabel("6-digit code").fill(codeFor(secret));
  await page.getByRole("button", { name: "Turn on two-factor" }).click();

  await expect(page.getByText("Two-factor sign-in is on")).toBeVisible();
  const backupCodes = await page.getByTestId("backup-codes").locator("code").allInnerTexts();
  expect(backupCodes.length).toBeGreaterThanOrEqual(8);
  await page.getByLabel("I have saved these codes").check();
  await page.getByRole("button", { name: "Done" }).click();
  return { secret, backupCodes };
};

test.describe("two-factor sign-in", () => {
  test("turn it on, then signing in needs the authenticator code", async ({ page }) => {
    await signIn(page, ACCOUNTS.hr2);
    await expect(page.getByRole("heading", { name: "Dashboard", level: 1 })).toBeVisible();
    const { secret } = await turnOnTwoFactor(page);
    await expect(page.getByText("unused backup code")).toBeVisible();
    await signOut(page);

    // Step 1: the password alone no longer opens the app
    await signIn(page, ACCOUNTS.hr2);
    await expect(page.getByRole("heading", { name: "Two-factor verification" })).toBeVisible();
    await expect(page).toHaveURL(/\/login$/);

    // A wrong code is refused
    await page.getByLabel("Verification code").fill("000000");
    await page.getByRole("button", { name: "Verify and sign in" }).click();
    await expect(page.getByRole("alert")).toContainText("That code is not correct");
    await expect(page).toHaveURL(/\/login$/);

    // Step 2: the right code (the next 30-second step: the one used to turn it on cannot be used twice)
    await page.getByLabel("Verification code").fill(codeFor(secret, 1));
    await page.getByRole("button", { name: "Verify and sign in" }).click();
    await expect(page.getByRole("heading", { name: "Dashboard", level: 1 })).toBeVisible();
    await expect(page.locator(".sidebar-user-email")).toHaveText(ACCOUNTS.hr2.email);
  });

  test("a backup code signs in once and then stops working", async ({ page }) => {
    await signIn(page, ACCOUNTS.hr2);
    const { backupCodes } = await turnOnTwoFactor(page);
    await signOut(page);

    await signIn(page, ACCOUNTS.hr2);
    await page.getByRole("button", { name: "Use a backup code instead" }).click();
    await page.getByLabel("Backup code").fill(backupCodes[0]);
    await page.getByRole("button", { name: "Verify and sign in" }).click();
    await expect(page.getByRole("heading", { name: "Dashboard", level: 1 })).toBeVisible();
    await signOut(page);

    await signIn(page, ACCOUNTS.hr2);
    await page.getByRole("button", { name: "Use a backup code instead" }).click();
    await page.getByLabel("Backup code").fill(backupCodes[0]);
    await page.getByRole("button", { name: "Verify and sign in" }).click();
    await expect(page.getByRole("alert")).toContainText("not correct");
    await expect(page.getByRole("heading", { name: "Dashboard", level: 1 })).toHaveCount(0);
  });

  test("the administrator's Users page marks the account as using 2FA", async ({ page }) => {
    await signIn(page, ACCOUNTS.hr2);
    await turnOnTwoFactor(page);
    await signOut(page);

    await signIn(page, ACCOUNTS.admin);
    await nav(page).getByRole("link", { name: "Users", exact: true }).click();
    await expect(page.getByRole("row", { name: new RegExp(ACCOUNTS.hr2.email) })).toContainText("2FA");
    await expect(page.getByRole("row", { name: new RegExp(ACCOUNTS.hr.email) })).not.toContainText("2FA");
  });
});
