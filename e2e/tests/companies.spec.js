import { test, expect, signIn, signOut, nav, ACCOUNTS, API, COMPANY_1, SAKURA, SAKURA_EMPLOYEES, period, monthLong } from "../support/fixtures.js";

// Two companies in two currencies: Company 1 (US dollars) and Sakura Foods KK (Japanese yen).
// multi@ is an administrator of Company 1 and HR in Sakura; sakura@ belongs to Sakura only.

const openEmployees = async (page) => {
  await nav(page).getByRole("link", { name: "Employees", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Employees", level: 1 })).toBeVisible();
};
const switchTo = async (page, name) => {
  await page.getByTestId("company-switcher").selectOption({ label: new RegExp(name) }).catch(async () => {
    const value = await page.getByTestId("company-switcher").locator("option", { hasText: name }).getAttribute("value");
    await page.getByTestId("company-switcher").selectOption(value);
  });
};

test.describe("companies: switching and isolation", () => {
  test("a login with one company sees its name but no switcher; one with two can switch", async ({ page }) => {
    await signIn(page, ACCOUNTS.admin);
    await expect(page.getByTestId("company-name")).toContainText("Company 1");
    await expect(page.getByTestId("company-switcher")).toHaveCount(0);
    await signOut(page);

    await signIn(page, ACCOUNTS.multi);
    const switcher = page.getByTestId("company-switcher");
    await expect(switcher).toBeVisible();
    await expect(switcher.locator("option")).toHaveText(["Company 1 (USD)", "Sakura Foods KK (JPY)"]);
  });

  test("switching company shows that company's people, in its own currency", async ({ page }) => {
    await signIn(page, ACCOUNTS.multi);
    await openEmployees(page);
    // the first company: dollars with cents, four people
    await expect(page.getByText("4 total employees")).toBeVisible();
    await expect(page.getByRole("row", { name: /Ben Carter/ })).toContainText("$4,000.00");
    await expect(page.getByText("Haru Tanaka")).toHaveCount(0);

    await switchTo(page, "Sakura");
    await expect(page.getByText("2 total employees")).toBeVisible();
    const haru = page.getByRole("row", { name: /Haru Tanaka/ });
    await expect(haru).toContainText("#EMP-2001");
    await expect(haru).toContainText(/[¥￥]\s?300,000(?!\.)/); // yen: no decimals
    await expect(page.getByText("Ben Carter")).toHaveCount(0);

    // the choice is remembered across a reload
    await page.reload();
    await expect(page.getByText("2 total employees")).toBeVisible();
    await expect(page.getByTestId("company-switcher")).toHaveValue(SAKURA.id);
  });

  test("the role follows the company: administrator in Company 1, HR in Sakura", async ({ page }) => {
    await signIn(page, ACCOUNTS.multi);
    await expect(nav(page).getByRole("link", { name: "Users" })).toBeVisible();
    await expect(page.locator(".sidebar-role")).toHaveText("Administrator");
    await switchTo(page, "Sakura");
    await expect(page.locator(".sidebar-role")).toHaveText("HR");
    await expect(nav(page).getByRole("link", { name: "Users" })).toHaveCount(0);
    await expect(nav(page).getByRole("link", { name: "Audit Log" })).toHaveCount(0);
  });

  test("a record of another company cannot be opened by its address", async ({ page }) => {
    await signIn(page, ACCOUNTS.multi);
    await switchTo(page, "Sakura");
    await expect(page.getByText("Company").first()).toBeVisible();
    await page.goto("/employees/e0000000-0000-4000-8000-000000000001"); // Ada Okafor, Company 1
    await expect(page.getByText("Employee not found")).toBeVisible();
    await expect(page.getByText("Ada Okafor")).toHaveCount(0);
  });

  test("the API refuses another company even with a made-up header", async ({ page }) => {
    await signIn(page, ACCOUNTS.sakura);
    await expect(page.getByTestId("company-name")).toContainText("Sakura Foods KK");
    const own = await page.request.get(`${API}/api/employees`, { headers: { "X-Company-Id": SAKURA.id } });
    expect(own.status()).toBe(200);
    const names = (await own.json()).map((e) => e.employeeNumber).sort();
    expect(names).toEqual(SAKURA_EMPLOYEES.map((e) => e.number).sort());
    const other = await page.request.get(`${API}/api/employees`, { headers: { "X-Company-Id": COMPANY_1.id } });
    expect(other.status()).toBe(403);
    expect((await other.json()).code).toBe("COMPANY_FORBIDDEN");
    const write = await page.request.post(`${API}/api/positions`, { headers: { "X-Company-Id": COMPANY_1.id, Origin: "http://127.0.0.1:4173" }, data: { title: "Intruder" } });
    expect([401, 403]).toContain(write.status());
  });
});

test.describe("companies: currency", () => {
  test("a locked yen run shows whole yen; the dollar company still shows cents", async ({ page, db }) => {
    const p = period(1);
    await db.lockRun(p, { company: "sakura" });
    await db.lockRun(p);
    await signIn(page, ACCOUNTS.multi);
    await nav(page).getByRole("link", { name: "Payroll Runs" }).click();
    // 3000 + 4000 + 2500 + 5000 = 14,500 gross
    await expect(page.getByRole("row", { name: new RegExp(monthLong(p)) })).toContainText("$14,500.00");

    await switchTo(page, "Sakura");
    const row = page.getByRole("row", { name: new RegExp(monthLong(p)) });
    await expect(row).toContainText(/[¥￥]\s?550,000(?!\.)/); // 300,000 + 250,000 gross
    await expect(row).not.toContainText("$");
  });

  test("the new employee form for a yen company only accepts whole yen", async ({ page }) => {
    await signIn(page, ACCOUNTS.sakura);
    await openEmployees(page);
    await page.getByRole("button", { name: "Add Employee" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText("In JPY")).toBeVisible();
    await expect(dialog.getByLabel("Base Salary (Monthly)")).toHaveAttribute("step", "1");
    await dialog.getByLabel("Employee #").fill("EMP-2999");
    await dialog.getByLabel("First Name").fill("Kei");
    await dialog.getByLabel("Last Name").fill("Mori");
    await dialog.getByLabel("Base Salary (Monthly)").fill("1000.5");
    await dialog.getByLabel("Tax Rate (%)").fill("5");
    await dialog.getByRole("button", { name: "Add Employee" }).click();
    // the server refuses yen with decimals, nothing is added
    await expect(dialog).toBeVisible();
    await dialog.getByLabel("Base Salary (Monthly)").fill("1000");
    await dialog.getByRole("button", { name: "Add Employee" }).click();
    await expect(page.getByText("Employee added successfully")).toBeVisible();
    await expect(page.getByRole("row", { name: /Kei Mori/ })).toContainText(/[¥￥]\s?1,000/);
  });
});

test.describe("companies: the Companies page", () => {
  test("an administrator creates a company in another currency and lands in it", async ({ page }) => {
    await signIn(page, ACCOUNTS.admin);
    await nav(page).getByRole("link", { name: "Companies" }).click();
    await expect(page.getByRole("heading", { name: "Companies", level: 1 })).toBeVisible();
    await page.getByRole("button", { name: "New company" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Company name").fill("Lagos Traders Ltd");
    await dialog.getByLabel("Currency (ISO code)").fill("NGN");
    await expect(dialog.getByLabel("Number format")).toHaveValue("en-NG");
    await dialog.getByRole("button", { name: "Create company" }).click();

    await expect(page.getByTestId("company-switcher")).toBeVisible();
    await expect(page.getByTestId("company-switcher")).toHaveValue(/.+/);
    await expect(page.getByTestId("companies-table").getByRole("row", { name: /Lagos Traders Ltd/ })).toContainText("Active");
    // it starts empty: none of Company 1's people leak in
    await openEmployees(page);
    await expect(page.getByText("Ada Okafor")).toHaveCount(0);
    // and Company 1 is untouched
    await switchTo(page, "Company 1");
    await expect(page.getByText("4 total employees")).toBeVisible();
  });

  test("an administrator edits the exchange rates; the all-companies overview converts with them", async ({ page, db }) => {
    const p = period(1);
    await db.lockRun(p, { company: "sakura" });
    await db.lockRun(p);
    await signIn(page, ACCOUNTS.multi);
    await nav(page).getByRole("link", { name: "Companies" }).click();
    await switchTo(page, "Sakura");
    // Sakura is HR for this login: rates are read-only
    await expect(page.getByRole("heading", { name: /Exchange rates for Sakura Foods KK/ })).toBeVisible();
    await expect(page.getByRole("button", { name: "Save rates" })).toHaveCount(0);

    await switchTo(page, "Company 1");
    await expect(page.getByRole("heading", { name: /Exchange rates for Company 1/ })).toBeVisible();
    await page.getByRole("button", { name: "Add a currency" }).click();
    await page.getByLabel("Currency of row 1").fill("JPY");
    await page.getByLabel("Rate of row 1").fill("150");
    await page.getByRole("button", { name: "Save rates" }).click();
    await expect(page.getByText("Exchange rates saved")).toBeVisible();

    // overview in dollars: Company 1 net 14,500 x 0.9 = 13,050 USD; Sakura 550,000 x 0.9 = 495,000 JPY x 0.0067 (its saved rate)
    const overview = page.getByTestId("overview-table");
    await expect(overview.getByRole("row", { name: /Company 1/ })).toContainText("$13,050.00");
    await expect(overview.getByRole("row", { name: /Sakura Foods KK/ })).toContainText("$3,316.50");
    await expect(page.getByTestId("overview-total-net")).toHaveText("$16,366.50");

    // the same login in yen: the dollar company converts with the new rate (150)
    await page.getByLabel("Report in").fill("JPY");
    await expect(page.getByTestId("overview-total-net")).toContainText(/[¥￥]\s?2,452,500/); // 13,050 x 150 = 1,957,500 + 495,000
  });

  test("HR cannot create companies", async ({ page }) => {
    await signIn(page, ACCOUNTS.hr);
    await nav(page).getByRole("link", { name: "Companies" }).click();
    await expect(page.getByRole("heading", { name: "Companies", level: 1 })).toBeVisible();
    await expect(page.getByRole("button", { name: "New company" })).toHaveCount(0);
  });

  test("the audit log of a company only has its own changes", async ({ page }) => {
    await signIn(page, ACCOUNTS.multi);
    await openEmployees(page);
    await page.getByRole("button", { name: "Add Employee" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Employee #").fill("EMP-3001");
    await dialog.getByLabel("First Name").fill("Zed");
    await dialog.getByLabel("Last Name").fill("Audited");
    await dialog.getByLabel("Base Salary (Monthly)").fill("1000");
    await dialog.getByLabel("Tax Rate (%)").fill("5");
    await dialog.getByRole("button", { name: "Add Employee" }).click();
    await expect(page.getByText("Employee added successfully")).toBeVisible();
    await nav(page).getByRole("link", { name: "Audit Log" }).click();
    await expect(page.getByText("Zed Audited").first()).toBeVisible();
    // Sakura keeps its own (empty of this) log for its administrator
    await signOut(page);
    await signIn(page, ACCOUNTS.sakura);
    await nav(page).getByRole("link", { name: "Audit Log" }).click();
    await expect(page.getByRole("heading", { name: "Audit Log", level: 1 })).toBeVisible();
    await expect(page.getByText("Zed Audited")).toHaveCount(0);
  });
});
