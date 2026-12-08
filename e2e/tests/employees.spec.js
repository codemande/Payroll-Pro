import { test, expect, signIn, nav, ACCOUNTS } from "../support/fixtures.js";

const openEmployees = async (page) => {
  await signIn(page, ACCOUNTS.admin);
  await nav(page).getByRole("link", { name: "Employees", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Employees", level: 1 })).toBeVisible();
};

test.describe("employees", () => {
  test("the list shows the four starting employees with their pay details", async ({ page }) => {
    await openEmployees(page);
    await expect(page.getByText("4 total employees")).toBeVisible();
    const ben = page.getByRole("row", { name: /Ben Carter/ });
    await expect(ben).toContainText("#EMP-1002");
    await expect(ben).toContainText("Engineer");
    await expect(ben).toContainText("$4,000.00");
    await expect(ben).toContainText("10%");
    await expect(ben).toContainText("Active");
  });

  test("an administrator adds an employee and the new row appears", async ({ page }) => {
    await openEmployees(page);

    await page.getByRole("button", { name: "Add Employee" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("heading", { name: "Add New Employee" })).toBeVisible();
    await dialog.getByLabel("Employee #").fill("EMP-2001");
    await dialog.getByLabel("First Name").fill("Grace");
    await dialog.getByLabel("Last Name").fill("Hopper");
    await dialog.getByLabel("Email").fill("grace.hopper@e2e.test");
    await dialog.getByLabel("Position").click();
    await page.getByRole("option", { name: "Engineer" }).click();
    await dialog.getByLabel("Base Salary (Monthly)").fill("3500");
    await dialog.getByLabel("Tax Rate (%)").fill("12.5");
    await dialog.getByRole("button", { name: "Add Employee" }).click();

    await expect(page.getByText("Employee added successfully")).toBeVisible();
    await expect(dialog).toBeHidden();
    await expect(page.getByText("5 total employees")).toBeVisible();
    const row = page.getByRole("row", { name: /Grace Hopper/ });
    await expect(row).toContainText("#EMP-2001");
    await expect(row).toContainText("Engineer");
    await expect(row).toContainText("$3,500.00");
    await expect(row).toContainText("12.5%");
  });

  test("an employee number that is already taken is refused with a message", async ({ page }) => {
    await openEmployees(page);

    await page.getByRole("button", { name: "Add Employee" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Employee #").fill("EMP-1001");
    await dialog.getByLabel("First Name").fill("Copy");
    await dialog.getByLabel("Last Name").fill("Cat");
    await dialog.getByLabel("Base Salary (Monthly)").fill("1000");
    await dialog.getByLabel("Tax Rate (%)").fill("5");
    await dialog.getByRole("button", { name: "Add Employee" }).click();

    await expect(page.locator("[data-sonner-toast][data-type=error]")).toBeVisible();
    await expect(page.getByText("5 total employees")).toHaveCount(0);
    await expect(dialog).toBeVisible(); // the form stays open so nothing typed is lost
  });

  test("search narrows the list and an empty search says so", async ({ page }) => {
    await openEmployees(page);

    const search = page.getByRole("searchbox", { name: "Search employees" });
    await search.fill("chidi");
    await expect(page.getByRole("row", { name: /Chidi Eze/ })).toBeVisible();
    await expect(page.getByRole("row", { name: /Ben Carter/ })).toHaveCount(0);
    await expect(page.getByText("1 matching employee")).toBeVisible();

    await search.fill("zzzz-nobody");
    await expect(page.getByText("0 matching employees")).toBeVisible();
    await expect(page.getByRole("row", { name: /Chidi Eze/ })).toHaveCount(0);
  });

  test("an employee can be edited and deactivated", async ({ page }) => {
    await openEmployees(page);

    const row = page.getByRole("row", { name: /Dana Lopez/ });
    await row.getByRole("button", { name: "Edit employee" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Tax Rate (%)").fill("15");
    await dialog.getByRole("button", { name: "Save Changes" }).click();
    await expect(page.getByText("Employee updated")).toBeVisible();
    await expect(page.getByRole("row", { name: /Dana Lopez/ })).toContainText("15%");

    await page.getByRole("row", { name: /Dana Lopez/ }).getByRole("button", { name: "Deactivate employee" }).click();
    await expect(page.getByText("Employee deactivated")).toBeVisible();
    await expect(page.getByRole("row", { name: /Dana Lopez/ })).toContainText("Inactive");
  });
});
