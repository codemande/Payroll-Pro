import { test, expect, signIn, nav, ACCOUNTS, period } from "../support/fixtures.js";
import { expectAccessible, useTheme } from "../support/a11y.js";

// Accessibility checks, run against the real app in both themes:
//  - axe (the engine Lighthouse uses, with more rules) on every key page, with data on screen
//  - the keyboard journey: skip link, focus after navigating, dialogs trap and return focus
//  - page titles, one h1 and one main landmark per page, reduced motion, visible focus
const EMPLOYEE_ID = "e0000000-0000-4000-8000-000000000001";

const loaded = async (page) => {
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.waitForLoadState("networkidle");
};

for (const theme of ["light", "dark"]) {
  test.describe(`axe scan, ${theme} theme`, () => {
    test.beforeEach(async ({ page }) => useTheme(page, theme));

    test("the sign-in, register and not-found pages", async ({ page }) => {
      for (const path of ["/login", "/register", "/no-such-page"]) {
        await page.goto(path);
        await loaded(page);
        await expectAccessible(page);
      }
    });

    test("the administrator pages", async ({ page, db }) => {
      test.setTimeout(90_000); // 17 pages, each scanned with axe
      const run = await db.lockRun(period(1));
      await signIn(page, ACCOUNTS.admin);
      await loaded(page);
      const paths = ["/", "/employees", `/employees/${EMPLOYEE_ID}`, "/employees/import", "/positions", "/deductions", "/tax-rules", "/leave", "/attendance", "/payroll-runs", `/payroll-runs/${run.id}`, "/audit-log", "/users", "/companies", "/account", "/security", "/notifications"];
      for (const path of paths) {
        await page.goto(path);
        await loaded(page);
        await expectAccessible(page);
      }
    });

    test("the leave tabs", async ({ page }) => {
      await signIn(page, ACCOUNTS.admin);
      await loaded(page);
      await page.goto("/leave");
      await loaded(page);
      for (const name of await page.getByRole("tab").allInnerTexts()) {
        await page.getByRole("tab", { name }).click();
        await expectAccessible(page);
      }
    });

    test("the employee portal pages", async ({ page }) => {
      await signIn(page, ACCOUNTS.employee);
      await expect(page).toHaveURL(/\/portal/);
      for (const path of ["/portal", "/portal/payslips", "/portal/leave", "/portal/attendance", "/portal/profile", "/portal/notifications"]) {
        await page.goto(path);
        await loaded(page);
        await expectAccessible(page);
      }
    });

    test("an open dialog and an open drop-down list", async ({ page }) => {
      await signIn(page, ACCOUNTS.admin);
      await loaded(page);
      await page.goto("/employees");
      await loaded(page);
      await page.getByRole("button", { name: "Add Employee" }).click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      await expectAccessible(page);
      await dialog.getByLabel("Position").click();
      await expect(page.getByRole("option", { name: "Engineer" })).toBeVisible();
      // An open drop-down list is drawn in a portal at the end of <body>, outside every landmark. axe's "all content must be in a
      // landmark" rule cannot tell that this is a pop-up list, so that one rule is skipped here; every other rule still runs.
      await expectAccessible(page, { disableRules: ["region"] });
    });
  });
}

test.describe("keyboard and screen reader basics", () => {
  test("the skip link is the first stop and jumps to the page content", async ({ page }) => {
    await signIn(page, ACCOUNTS.admin);
    await loaded(page);
    await page.reload(); // a fresh page, so the first Tab starts at the top
    await loaded(page);
    await page.keyboard.press("Tab");
    const skip = page.getByRole("link", { name: "Skip to main content" });
    await expect(skip).toBeFocused();
    await expect(skip).toBeInViewport();
    await page.keyboard.press("Enter");
    await expect(page.locator("#main-content")).toBeFocused();
  });

  test("the sign-in page has a skip link too", async ({ page }) => {
    await page.goto("/login");
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "Skip to main content" })).toBeFocused();
  });

  test("every page has its own title, and focus moves to the content after navigating", async ({ page }) => {
    await signIn(page, ACCOUNTS.admin);
    await loaded(page);
    await expect(page).toHaveTitle("Dashboard | PayrollPro");
    for (const [link, title] of [["Employees", "Employees | PayrollPro"], ["Positions", "Positions | PayrollPro"], ["Tax Rules", "Tax rules | PayrollPro"], ["Payroll Runs", "Payroll runs | PayrollPro"], ["Audit Log", "Audit log | PayrollPro"]]) {
      await nav(page).getByRole("link", { name: link, exact: true }).click();
      await expect(page).toHaveTitle(title);
      await expect(page.locator("#main-content")).toBeFocused();
    }
    await page.goto("/login");
    await page.goto("/no-such-page");
    await expect(page).toHaveTitle("Page not found | PayrollPro");
  });

  test("each page has one h1 and one main landmark", async ({ page }) => {
    await signIn(page, ACCOUNTS.admin);
    await loaded(page);
    for (const path of ["/", "/employees", "/leave", "/payroll-runs", "/tax-rules", "/audit-log"]) {
      await page.goto(path);
      await loaded(page);
      await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
      await expect(page.getByRole("main")).toHaveCount(1);
      await expect(page.getByRole("complementary", { name: "Main navigation" })).toHaveCount(1);
    }
  });

  test("a dialog keeps the keyboard inside it, Escape closes it and focus goes back to the button that opened it", async ({ page }) => {
    await signIn(page, ACCOUNTS.admin);
    await loaded(page);
    await page.goto("/employees");
    await loaded(page);
    const opener = page.getByRole("button", { name: "Add Employee" }).first();
    await opener.focus();
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    // Tab around more times than there are controls: focus must never leave the dialog
    for (let i = 0; i < 25; i++) {
      await page.keyboard.press("Tab");
      expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
    }
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(opener).toBeFocused();
  });

  test("keyboard focus is clearly visible", async ({ page }) => {
    await signIn(page, ACCOUNTS.admin);
    await loaded(page);
    await page.locator("body").click({ position: { x: 0, y: 0 } });
    for (let i = 0; i < 3; i++) await page.keyboard.press("Tab");
    const outline = await page.evaluate(() => {
      const s = getComputedStyle(document.activeElement);
      return { style: s.outlineStyle, width: parseFloat(s.outlineWidth) };
    });
    expect(outline.style).not.toBe("none");
    expect(outline.width).toBeGreaterThanOrEqual(2);
  });

  test("animations are switched off for people who ask for reduced motion", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await signIn(page, ACCOUNTS.admin);
    await loaded(page);
    const seconds = await page.locator(".main-content-inner").evaluate((el) => parseFloat(getComputedStyle(el).animationDuration));
    expect(seconds).toBeLessThan(0.01);
  });
});
