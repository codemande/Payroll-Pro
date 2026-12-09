import { test as base, expect } from "@playwright/test";
import { ACCOUNTS, PASSWORD, COMPANY_1, SAKURA, SAKURA_EMPLOYEES } from "../harness/seed.mjs";

export const API = `http://127.0.0.1:${process.env.E2E_API_PORT || 4010}`;
export { ACCOUNTS, PASSWORD, COMPANY_1, SAKURA, SAKURA_EMPLOYEES, expect };

// Every test starts from the same database: reset it first.
export const test = base.extend({
  db: [
    async ({ request }, use) => {
      const res = await request.post(`${API}/__e2e/reset`);
      if (!res.ok()) throw new Error(`Could not reset the fake database (${res.status()}). Is the API harness running?`);
      await use({
        /** Run payroll for a month ("YYYY-MM") and lock it (or leave it as a draft with { lock: false }), as the admin (company: "sakura" for Sakura Foods, in yen), without clicking through the screens. */
        lockRun: async (period, { lock = true, company } = {}) => {
          const r = await request.post(`${API}/__e2e/lock-run`, { data: { period, lock, company } });
          if (!r.ok()) throw new Error(`lock-run failed: ${await r.text()}`);
          return r.json();
        },
        /** Change an employee's email address (the fake sender always rejects addresses ending in @fail.example). */
        setEmployeeEmail: async (employeeNumber, email) => {
          const r = await request.post(`${API}/__e2e/set-employee-email`, { data: { employeeNumber, email } });
          if (!r.ok()) throw new Error(`set-employee-email failed: ${await r.text()}`);
        },
      });
    },
    { auto: true },
  ],
});

/** Sign in on the login page with email + password and wait until the app has loaded. */
export const signIn = async (page, who, password = PASSWORD) => {
  const email = typeof who === "string" ? who : who.email;
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign In" }).click();
};

export const signOut = async (page) => {
  await page.getByRole("button", { name: "Sign Out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in to your account" })).toBeVisible();
};

/** The sidebar menu. */
export const nav = (page) => page.locator(".sidebar-nav");

/** "YYYY-MM" for a date `monthsAgo` months before today (UTC, like the app). */
export const period = (monthsAgo = 0) => {
  const d = new Date();
  d.setUTCDate(15);
  d.setUTCMonth(d.getUTCMonth() - monthsAgo);
  return d.toISOString().slice(0, 7);
};

export const monthLong = (p) => new Date(`${p}-15T12:00:00Z`).toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });

/** A weekday (Mon to Fri) `daysAhead` or more days from now, as "YYYY-MM-DD". */
export const futureWeekday = (daysAhead = 14) => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + daysAhead);
  while ([0, 6].includes(d.getUTCDay())) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};
