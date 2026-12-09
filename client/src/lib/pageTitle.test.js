import test from "node:test";
import assert from "node:assert/strict";
import { pageTitleFor } from "./pageTitle.js";

test("notification pages have titles", () => {
  assert.equal(pageTitleFor("/notifications"), "Notifications | PayrollPro");
  assert.equal(pageTitleFor("/portal/notifications"), "Notifications | PayrollPro");
});

test("every main page has its own title", () => {
  assert.equal(pageTitleFor("/"), "Dashboard | PayrollPro");
  assert.equal(pageTitleFor("/login"), "Sign in | PayrollPro");
  assert.equal(pageTitleFor("/employees"), "Employees | PayrollPro");
  assert.equal(pageTitleFor("/tax-rules"), "Tax rules | PayrollPro");
  assert.equal(pageTitleFor("/portal/payslips"), "My payslips | PayrollPro");
});

test("detail pages and the import page are told apart from their lists", () => {
  assert.equal(pageTitleFor("/employees/abc-123"), "Employee | PayrollPro");
  assert.equal(pageTitleFor("/employees/import"), "Import employees | PayrollPro");
  assert.equal(pageTitleFor("/payroll-runs/9f2"), "Payroll run | PayrollPro");
  assert.equal(pageTitleFor("/payroll-runs"), "Payroll runs | PayrollPro");
});

test("a trailing slash makes no difference", () => {
  assert.equal(pageTitleFor("/employees/"), "Employees | PayrollPro");
  assert.equal(pageTitleFor("/login/"), "Sign in | PayrollPro");
});

test("unknown paths get the not found title", () => {
  assert.equal(pageTitleFor("/nope"), "Page not found | PayrollPro");
  assert.equal(pageTitleFor("/employees/1/2/3"), "Page not found | PayrollPro");
});
