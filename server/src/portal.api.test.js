// API tests for the employee self-service portal: employees only ever reach their own data, every admin route
// refuses them, and the demo employee is read-only. Supabase is replaced by the in-memory fake.
import test, { before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import { installFakeSupabase } from "./testSupport/fakeSupabase.js";

process.env.NODE_ENV = "test";
process.env.SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "sb_secret_test";
process.env.JWT_SECRET = "test-secret";

const ADMIN = "22222222-2222-2222-2222-222222222222";
const VIEWER = "11111111-1111-1111-1111-111111111111";
const U1 = "33333333-3333-3333-3333-333333333331"; // Ada's login
const U2 = "33333333-3333-3333-3333-333333333332"; // Bayo's login
const UDEMO = "33333333-3333-3333-3333-333333333339";
const UOFF = "33333333-3333-3333-3333-333333333330"; // a disabled login
const E1 = "eeeeeeee-0000-0000-0000-000000000001"; // Ada
const E2 = "eeeeeeee-0000-0000-0000-000000000002"; // Bayo
const E3 = "eeeeeeee-0000-0000-0000-000000000003"; // has no login
const E4 = "eeeeeeee-0000-0000-0000-000000000004"; // demo employee
const E5 = "eeeeeeee-0000-0000-0000-000000000005"; // disabled login
const MISSING = "99999999-9999-9999-9999-999999999999";
const PASSWORD = "Correct-Horse-9";

const POSITION = { id: "aaaaaaaa-0000-0000-0000-000000000001", title: "Cashier", department: "Retail" };
const employee = (id, number, o = {}) => ({
  id, employee_number: number, first_name: "Staff", last_name: number, email: `${number.toLowerCase()}@example.com`, phone: "08012345678",
  position_id: POSITION.id, position: POSITION, hire_date: "2020-01-01T00:00:00Z", is_active: true, base_salary: 1000, tax_rate: 10,
  created_at: "2020-01-01T00:00:00Z", ...o,
});
const account = (id, user, emp, o = {}) => ({
  id, user_id: user, employee_id: emp, is_active: true, must_change_password: false, is_demo: false, last_login_at: null, created_at: "2026-01-01T00:00:00Z", ...o,
});
const line = (runId, empId, number, net, o = {}) => ({
  id: `line-${runId}-${number}`, run_id: runId, employee_id: empId, employee_number: number, employee_name: `Staff ${number}`,
  position_title: "Cashier", department: "Retail", hire_date: "2020-01-01T00:00:00Z", tax_rate: 10, gross: net + 200, tax: 100, deductions: [{ name: "Pension", percentage: 5, amount: 100 }],
  total_deductions: 100, net, working_days: 22, unpaid_leave_days: 0, absent_days: 0, daily_rate: 0, attendance_deduction: 0, ...o,
});
const run = (id, period, status) => ({
  id, period, status, months_per_year: 12, employee_count: 2, total_gross: 99999, total_tax: 8888, total_deductions: 7777, total_net: 123456,
  locked_at: status === "locked" ? `${period}-28T10:00:00Z` : null, created_by_email: "boss@example.com", locked_by_email: status === "locked" ? "boss@example.com" : null,
});

// Next Monday-Friday span far enough ahead that it is a working week, in the current year when possible
const addDaysStr = (s, n) => new Date(Date.parse(`${s}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const nextMonday = (from) => { let d = from; while (new Date(`${d}T00:00:00Z`).getUTCDay() !== 1) d = addDaysStr(d, 1); return d; };
const START = nextMonday(addDaysStr(new Date().toISOString().slice(0, 10), 40));
const END = addDaysStr(START, 2); // Mon to Wed = 3 working days

const tables = {};
let passwordHash;
const reset = () => {
  for (const k of Object.keys(tables)) delete tables[k];
  Object.assign(tables, {
    users: [
      { id: ADMIN, email: "boss@example.com", password_hash: passwordHash },
      { id: VIEWER, email: "demo@payrollpro.example", password_hash: "x" },
      { id: U1, email: "ada@example.com", password_hash: passwordHash },
      { id: U2, email: "bayo@example.com", password_hash: passwordHash },
      { id: UDEMO, email: "demo.employee@payrollpro.example", password_hash: "x" },
      { id: UOFF, email: "off@example.com", password_hash: passwordHash },
    ],
    roles: [
      { id: "r1", user_id: ADMIN, role: "admin" },
      { id: "r2", user_id: VIEWER, role: "viewer" },
      { id: "r3", user_id: U1, role: "employee" },
      { id: "r4", user_id: U2, role: "employee" },
      { id: "r5", user_id: UDEMO, role: "employee" },
      { id: "r6", user_id: UOFF, role: "employee" },
    ],
    profiles: [],
    employees: [
      employee(E1, "EMP-1"), employee(E2, "EMP-2", { base_salary: 3000 }), employee(E3, "EMP-3", { email: null }),
      employee(E4, "EMP-4"), employee(E5, "EMP-5"),
    ],
    employee_accounts: [
      account("a1", U1, E1), account("a2", U2, E2), account("a4", UDEMO, E4, { is_demo: true }), account("a5", UOFF, E5, { is_active: false }),
    ],
    employee_deductions: [],
    salary_history: [],
    payroll_runs: [run("run-jan", "2026-01", "locked"), run("run-feb", "2026-02", "locked"), run("run-mar", "2026-03", "draft"), run("run-apr", "2026-04", "locked")],
    payroll_run_lines: [
      line("run-jan", E1, "EMP-1", 700), line("run-jan", E2, "EMP-2", 2500),
      line("run-feb", E1, "EMP-1", 710), line("run-feb", E2, "EMP-2", 2510),
      line("run-mar", E1, "EMP-1", 720), line("run-mar", E2, "EMP-2", 2520), // draft: never visible to employees
      line("run-apr", E2, "EMP-2", 2530), // locked but Ada has no line
      line("run-jan", E4, "EMP-4", 650),
    ],
    leave_types: [
      { id: "bbbbbbbb-0000-0000-0000-000000000001", name: "Annual Leave", is_paid: true, default_days: 20, is_active: true, created_at: "2026-01-01T00:00:00Z" },
      { id: "bbbbbbbb-0000-0000-0000-000000000002", name: "Study Leave", is_paid: true, default_days: 2, is_active: true, created_at: "2026-01-02T00:00:00Z" },
      { id: "bbbbbbbb-0000-0000-0000-000000000003", name: "Old Leave", is_paid: true, default_days: 5, is_active: false, created_at: "2026-01-03T00:00:00Z" },
    ],
    leave_requests: [
      { id: "cccccccc-0000-0000-0000-000000000001", employee_id: E1, leave_type_id: "bbbbbbbb-0000-0000-0000-000000000001", start_date: addDaysStr(START, 200), end_date: addDaysStr(START, 200), days: 1, reason: "Mine", status: "pending", decided_by_email: null, created_at: "2026-02-01T00:00:00Z" },
      { id: "cccccccc-0000-0000-0000-000000000002", employee_id: E1, leave_type_id: "bbbbbbbb-0000-0000-0000-000000000001", start_date: addDaysStr(START, 300), end_date: addDaysStr(START, 300), days: 1, reason: null, status: "approved", decided_by_email: "boss@example.com", created_at: "2026-02-01T00:00:00Z" },
      { id: "cccccccc-0000-0000-0000-000000000003", employee_id: E2, leave_type_id: "bbbbbbbb-0000-0000-0000-000000000001", start_date: addDaysStr(START, 210), end_date: addDaysStr(START, 210), days: 1, reason: "Secret", status: "pending", decided_by_email: null, created_at: "2026-02-01T00:00:00Z" },
    ],
    attendance_records: [
      { id: "at1", employee_id: E1, work_date: "2026-01-05", status: "present" },
      { id: "at2", employee_id: E2, work_date: "2026-01-05", status: "absent" },
      { id: "at3", employee_id: E2, work_date: "2026-01-06", status: "absent" },
    ],
  });
};

let fake, server, base;
before(async () => {
  passwordHash = await bcrypt.hash(PASSWORD, 4);
  reset();
  fake = installFakeSupabase(tables, { unique: { payroll_runs: [["period"]], users: [["email"]] } });
  const { default: app } = await import("./app.js");
  await new Promise((r) => (server = app.listen(0, r)));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  fake.restore();
  server.close();
});
beforeEach(reset);

const cookie = (id) => `token=${jwt.sign({ id }, process.env.JWT_SECRET)}`;
const call = (method, p, { as, body } = {}) =>
  fetch(base + p, {
    method,
    headers: { "Content-Type": "application/json", ...(as ? { Cookie: cookie(as) } : {}) },
    body: body && !["GET", "HEAD"].includes(method) ? JSON.stringify(body) : undefined,
  });
const json = async (res) => res.json();

/* ---------------- logged out / wrong kind of user on /api/me ---------------- */

const ME_ROUTES = [
  ["GET", "/api/me"], ["PUT", "/api/me/profile"], ["POST", "/api/me/password"],
  ["GET", "/api/me/payslips"], ["GET", "/api/me/payslips/2026-01"],
  ["GET", "/api/me/leave/types"], ["GET", "/api/me/leave/balances"], ["GET", "/api/me/leave/requests"],
  ["POST", "/api/me/leave/requests"], ["DELETE", "/api/me/leave/requests/cccccccc-0000-0000-0000-000000000001"], ["GET", "/api/me/attendance"],
];

for (const [method, p] of ME_ROUTES) {
  test(`logged out: ${method} ${p} -> 401`, async () => {
    assert.equal((await call(method, p)).status, 401);
  });
  test(`admin and viewer cannot use ${method} ${p} (employee portal only) -> 403`, async () => {
    for (const as of [ADMIN, VIEWER]) assert.equal((await call(method, p, { as })).status, 403);
  });
}

/* ---------------- every admin route refuses an employee ---------------- */

// Every route of the admin API. The last test makes sure this list stays complete.
const ADMIN_ROUTES = [
  ["POST", "/api/employees"], ["GET", "/api/employees"], ["POST", "/api/employees/bulk"], ["POST", "/api/employees/import/preview"], ["POST", "/api/employees/import"], ["GET", `/api/employees/${E2}`],
  ["PUT", `/api/employees/${E2}`], ["DELETE", `/api/employees/${E2}`],
  ["POST", `/api/employees/${E2}/deductions`], ["GET", `/api/employees/${E2}/deductions`],
  ["POST", `/api/employees/${E2}/salary-history`], ["GET", `/api/employees/${E2}/salary-history`], ["PUT", `/api/employees/${E2}/salary-history/x`],
  ["GET", `/api/employees/${E2}/portal-account`], ["POST", `/api/employees/${E2}/portal-account`],
  ["POST", `/api/employees/${E2}/portal-account/reset-password`], ["PUT", `/api/employees/${E2}/portal-account`], ["DELETE", `/api/employees/${E2}/portal-account`],
  ["POST", "/api/positions"], ["GET", "/api/positions"], ["POST", "/api/positions/bulk"], ["PUT", "/api/positions/x"], ["DELETE", "/api/positions/x"],
  ["POST", "/api/deduction-types"], ["GET", "/api/deduction-types"], ["POST", "/api/deduction-types/bulk"], ["PUT", "/api/deduction-types/x"], ["DELETE", "/api/deduction-types/x"],
  ["GET", "/api/payroll"], ["GET", "/api/payroll/runs"], ["POST", "/api/payroll/runs"], ["POST", "/api/payroll/runs/bulk"], ["GET", "/api/payroll/runs/run-jan"],
  ["GET", "/api/payroll/runs/run-jan/lines"], ["POST", "/api/payroll/runs/run-jan/recalculate"], ["POST", "/api/payroll/runs/run-jan/lock"], ["DELETE", "/api/payroll/runs/run-jan"],
  ["GET", "/api/payroll/runs/run-jan/email-status"], ["POST", "/api/payroll/runs/run-jan/email-payslips"],
  ["GET", "/api/email/status"], ["GET", "/api/email/jobs"], ["GET", "/api/email/jobs/x"], ["POST", "/api/email/jobs/x/retry"], ["POST", "/api/email/test"],
  ["GET", "/api/payroll/payslips?period=2026-01"], ["GET", "/api/payroll/overview"], ["GET", `/api/payroll/${E2}`],
  ["GET", "/api/leave/types"], ["POST", "/api/leave/types"], ["PUT", "/api/leave/types/x"], ["DELETE", "/api/leave/types/x"],
  ["GET", "/api/leave/requests"], ["POST", "/api/leave/requests"], ["POST", "/api/leave/requests/bulk"], ["PUT", "/api/leave/requests/x"],
  ["POST", "/api/leave/requests/x/approve"], ["POST", "/api/leave/requests/x/reject"], ["DELETE", "/api/leave/requests/x"],
  ["GET", "/api/leave/balances"], ["GET", "/api/leave/summary"],
  ["GET", "/api/attendance"], ["POST", "/api/attendance/mark"],
  ["GET", "/api/tax-rules"], ["GET", "/api/tax-rules/presets"], ["POST", "/api/tax-rules/preview"], ["POST", "/api/tax-rules"],
  ["POST", "/api/tax-rules/from-preset"], ["PUT", "/api/tax-rules/x"], ["DELETE", "/api/tax-rules/x"],
  ["GET", `/api/employees/${E2}/history`],
  ["GET", "/api/audit-log"], ["GET", "/api/audit-log/export"], ["GET", "/api/audit-log/meta"],
  ["GET", "/api/users"], ["POST", "/api/users"], ["PUT", "/api/users/x"], ["POST", "/api/users/x/reset-password"], ["POST", "/api/users/x/disable-2fa"],
  ["POST", "/api/auth/register"],
];

for (const [method, p] of ADMIN_ROUTES) {
  test(`employee: ${method} ${p} -> 403`, async () => {
    for (const as of [U1, UDEMO]) {
      const res = await call(method, p, { as, body: {} });
      assert.equal(res.status, 403, `${method} ${p} answered ${res.status}`);
      const text = await res.text();
      assert.doesNotMatch(text, /EMP-2|Staff|2500|ada@|bayo@/, "the refusal must not leak data");
    }
  });
}

test("the admin route list above covers every route in the routes folder", () => {
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "routes");
  let count = 0;
  for (const f of fs.readdirSync(dir)) {
    if (["authRoutes.js", "meRoutes.js", "notificationRoutes.js", "companyRoutes.js"].includes(f)) continue; // notifications are for every login, employees included; companyRoutes work for any member (company.api.test.js covers them)
    count += (fs.readFileSync(path.join(dir, f), "utf8").match(/router\.(get|post|put|delete)\(/g) || []).length;
  }
  // /api/auth/register is listed on top of the route files; routes with a trailing "/:id" variant each appear once
  assert.equal(ADMIN_ROUTES.length - 1, count, "a route was added or removed: update ADMIN_ROUTES so employees are tested against it");
});

/* ---------------- profile ---------------- */

test("GET /api/me returns only the linked employee's profile (no salary, no other employees)", async () => {
  const res = await call("GET", "/api/me", { as: U1 });
  assert.equal(res.status, 200);
  const body = await json(res);
  assert.equal(body.employee.id, E1);
  assert.equal(body.employee.employeeNumber, "EMP-1");
  assert.equal(body.employee.position.title, "Cashier");
  assert.equal(body.account.email, "ada@example.com");
  assert.equal(body.account.isDemo, false);
  const text = JSON.stringify(body);
  assert.doesNotMatch(text, /baseSalary|taxRate|password|EMP-2/);
});

test("a login with no account row, or a disabled one, is refused on every /api/me route", async () => {
  tables.roles.push({ id: "r9", user_id: "44444444-4444-4444-4444-444444444444", role: "employee" });
  assert.equal((await call("GET", "/api/me", { as: "44444444-4444-4444-4444-444444444444" })).status, 403);
  const res = await call("GET", "/api/me/payslips", { as: UOFF });
  assert.equal(res.status, 403);
  assert.equal((await json(res)).code, "ACCOUNT_DISABLED");
});

test("an employee can change only their phone, and it is validated", async () => {
  const ok = await call("PUT", "/api/me/profile", { as: U1, body: { phone: "+234 801 234 5678" } });
  assert.equal(ok.status, 200);
  assert.equal(tables.employees.find((e) => e.id === E1).phone, "+234 801 234 5678");

  assert.equal((await call("PUT", "/api/me/profile", { as: U1, body: { phone: "call me maybe" } })).status, 400);
  assert.equal((await call("PUT", "/api/me/profile", { as: U1, body: { phone: "123" } })).status, 400);
  assert.equal((await call("PUT", "/api/me/profile", { as: U1, body: { phone: "9".repeat(31) } })).status, 400);
  assert.equal((await call("PUT", "/api/me/profile", { as: U1, body: {} })).status, 400);

  // other fields are ignored: salary, number, active flag and another employee's id never change
  await call("PUT", "/api/me/profile", { as: U1, body: { phone: "08099999999", baseSalary: 9999999, employeeNumber: "EMP-X", isActive: false, id: E2, employeeId: E2 } });
  const ada = tables.employees.find((e) => e.id === E1);
  assert.equal(ada.base_salary, 1000);
  assert.equal(ada.employee_number, "EMP-1");
  assert.equal(ada.is_active, true);
  assert.equal(tables.employees.find((e) => e.id === E2).phone, "08012345678");
  assert.equal(ada.phone, "08099999999");
});

test("clearing the phone with an empty value is allowed", async () => {
  const res = await call("PUT", "/api/me/profile", { as: U1, body: { phone: "" } });
  assert.equal(res.status, 200);
  assert.equal(tables.employees.find((e) => e.id === E1).phone, null);
});

/* ---------------- payslips ---------------- */

test("payslip list: only this employee's lines from LOCKED runs, newest first, no company totals", async () => {
  const res = await call("GET", "/api/me/payslips", { as: U1 });
  const { payslips } = await json(res);
  assert.deepEqual(payslips.map((p) => [p.period, p.net]), [["2026-02", 710], ["2026-01", 700]]);
  const text = JSON.stringify(payslips);
  assert.doesNotMatch(text, /2500|2510|2520|2530|99999|123456|boss@|720/); // Bayo's pay, the draft month, run totals, admin email
});

test("payslip list: the other employee sees their own (including the month Ada was not in)", async () => {
  const { payslips } = await json(await call("GET", "/api/me/payslips", { as: U2 }));
  assert.deepEqual(payslips.map((p) => p.period), ["2026-04", "2026-02", "2026-01"]);
});

test("payslip list ignores any employee id in the query string", async () => {
  const { payslips } = await json(await call("GET", `/api/me/payslips?employeeId=${E2}&employee=${E2}`, { as: U1 }));
  assert.deepEqual(payslips.map((p) => p.net), [710, 700]);
});

test("payslip detail: the stored snapshot of a locked month", async () => {
  const res = await call("GET", "/api/me/payslips/2026-01", { as: U1 });
  assert.equal(res.status, 200);
  const body = await json(res);
  assert.equal(body.run.status, "locked");
  assert.equal(body.line.employeeNumber, "EMP-1");
  assert.equal(body.line.net, 700);
  assert.equal(body.line.deductions[0].name, "Pension");
  assert.doesNotMatch(JSON.stringify(body), /EMP-2|2500|employeeId|run-jan/);
});

test("payslip detail: a month where the employee has no line is a 404 even if another employee does", async () => {
  assert.equal((await call("GET", "/api/me/payslips/2026-04", { as: U1 })).status, 404); // locked, only Bayo
  assert.equal((await call("GET", "/api/me/payslips/2026-04", { as: U2 })).status, 200);
});

test("payslip detail: draft months are never exposed, nor months without a run", async () => {
  assert.equal((await call("GET", "/api/me/payslips/2026-03", { as: U1 })).status, 404); // draft run that has Ada's line
  assert.equal((await call("GET", "/api/me/payslips/2025-01", { as: U1 })).status, 404);
  // once the run is locked it appears
  tables.payroll_runs.find((r) => r.id === "run-mar").status = "locked";
  tables.payroll_runs.find((r) => r.id === "run-mar").locked_at = "2026-03-28T10:00:00Z";
  assert.equal((await call("GET", "/api/me/payslips/2026-03", { as: U1 })).status, 200);
});

test("payslip detail: changing the id in the URL cannot reach another employee's payslip", async () => {
  for (const bad of [E2, "EMP-2", "run-jan", "line-run-jan-EMP-2", "../employees", "2026-01%2F..%2F2026-01", "latest"]) {
    const res = await call("GET", `/api/me/payslips/${bad}`, { as: U1 });
    assert.ok([400, 404].includes(res.status), `${bad} answered ${res.status}`);
    assert.doesNotMatch(await res.text(), /EMP-2|2500/);
  }
  const viaQuery = await json(await call("GET", `/api/me/payslips/2026-01?employeeId=${E2}`, { as: U1 }));
  assert.equal(viaQuery.line.employeeNumber, "EMP-1");
});

test("payslip routes are read-only: POST/PUT/DELETE find nothing to call", async () => {
  for (const method of ["POST", "PUT", "DELETE"]) assert.equal((await call(method, "/api/me/payslips/2026-01", { as: U1, body: {} })).status, 404);
});

/* ---------------- leave ---------------- */

test("leave types: active ones only", async () => {
  const types = await json(await call("GET", "/api/me/leave/types", { as: U1 }));
  assert.deepEqual(types.map((t) => t.name).sort(), ["Annual Leave", "Study Leave"]);
});

test("leave balances count only this employee's requests", async () => {
  const year = Number(addDaysStr(START, 200).slice(0, 4));
  const { balances } = await json(await call("GET", `/api/me/leave/balances?year=${year}`, { as: U1 }));
  const annual = balances.find((b) => b.leaveType.name === "Annual Leave");
  assert.equal(annual.allowance, 20);
  assert.ok(annual.used + annual.pending <= 2 && annual.used + annual.pending >= 1); // Ada's two requests (may fall in another year)
  assert.equal((await call("GET", "/api/me/leave/balances?year=abc", { as: U1 })).status, 400);
});

test("leave requests list shows only the employee's own, without admin emails", async () => {
  const { requests } = await json(await call("GET", "/api/me/leave/requests", { as: U1 }));
  assert.deepEqual(requests.map((r) => r.id).sort(), ["cccccccc-0000-0000-0000-000000000001", "cccccccc-0000-0000-0000-000000000002"]);
  assert.doesNotMatch(JSON.stringify(requests), /Secret|boss@|cccccccc-0000-0000-0000-000000000003/);
});

test("submitting leave creates a PENDING request for the signed-in employee only", async () => {
  const res = await call("POST", "/api/me/leave/requests", {
    as: U1,
    body: { leaveTypeId: "bbbbbbbb-0000-0000-0000-000000000001", startDate: START, endDate: END, reason: "Family event", employeeId: E2, status: "approved" },
  });
  assert.equal(res.status, 201);
  const body = await json(res);
  assert.equal(body.status, "pending");
  assert.equal(body.days, 3);
  const row = tables.leave_requests.find((r) => r.id === body.id);
  assert.equal(row.employee_id, E1, "the employee comes from the login, not the body");
  assert.equal(row.status, "pending");
});

test("leave submission applies the same rules as the admin side", async () => {
  const post = (body) => call("POST", "/api/me/leave/requests", { as: U1, body });
  assert.equal((await post({ startDate: START, endDate: END })).status, 400); // no type
  assert.equal((await post({ leaveTypeId: "bbbbbbbb-0000-0000-0000-000000000001", startDate: END, endDate: START })).status, 400); // end before start
  assert.equal((await post({ leaveTypeId: "bbbbbbbb-0000-0000-0000-000000000001", startDate: "2026-02-31", endDate: "2026-03-02" })).status, 400);
  assert.equal((await post({ leaveTypeId: "bbbbbbbb-0000-0000-0000-000000000003", startDate: START, endDate: END })).status, 400); // inactive type
  assert.equal((await post({ leaveTypeId: "bbbbbbbb-0000-0000-0000-0000000000ff", startDate: START, endDate: END })).status, 400);
  assert.equal((await post({ leaveTypeId: "bbbbbbbb-0000-0000-0000-000000000001", startDate: addDaysStr(START, 5), endDate: addDaysStr(START, 6) })).status, 400); // Sat-Sun: no working days
  const long = await post({ leaveTypeId: "bbbbbbbb-0000-0000-0000-000000000001", startDate: START, endDate: END, reason: "x".repeat(501) });
  assert.equal(long.status, 400);

  // allowance: Study Leave has 2 days, this asks for 3
  const over = await post({ leaveTypeId: "bbbbbbbb-0000-0000-0000-000000000002", startDate: START, endDate: END });
  assert.equal(over.status, 400);
  assert.equal((await json(over)).code, "LEAVE_BALANCE");

  // overlap with the employee's own pending request
  const clash = await post({ leaveTypeId: "bbbbbbbb-0000-0000-0000-000000000001", startDate: addDaysStr(START, 200), endDate: addDaysStr(START, 200) });
  assert.equal(clash.status, 409);
  assert.equal((await json(clash)).code, "LEAVE_OVERLAP");

  // another employee's leave on those dates does not block this one
  const ok = await post({ leaveTypeId: "bbbbbbbb-0000-0000-0000-000000000001", startDate: addDaysStr(START, 210), endDate: addDaysStr(START, 210) });
  assert.equal(ok.status, 201);
});

test("an employee can cancel their own pending request, not a decided one, not someone else's", async () => {
  assert.equal((await call("DELETE", "/api/me/leave/requests/cccccccc-0000-0000-0000-000000000003", { as: U1 })).status, 404); // someone else's looks missing
  assert.ok(tables.leave_requests.some((r) => r.id === "cccccccc-0000-0000-0000-000000000003"));

  const decided = await call("DELETE", "/api/me/leave/requests/cccccccc-0000-0000-0000-000000000002", { as: U1 });
  assert.equal(decided.status, 409);
  assert.equal((await json(decided)).code, "LEAVE_DECIDED");
  assert.ok(tables.leave_requests.some((r) => r.id === "cccccccc-0000-0000-0000-000000000002"));

  assert.equal((await call("DELETE", "/api/me/leave/requests/cccccccc-0000-0000-0000-000000000001", { as: U1 })).status, 200);
  assert.ok(!tables.leave_requests.some((r) => r.id === "cccccccc-0000-0000-0000-000000000001"));
  assert.equal((await call("DELETE", "/api/me/leave/requests/not-a-uuid", { as: U1 })).status, 404);
});

/* ---------------- attendance ---------------- */

test("attendance shows only this employee's own marks and summary", async () => {
  const mine = await json(await call("GET", "/api/me/attendance?month=2026-01", { as: U1 }));
  assert.equal(mine.cells["2026-01-05"].status, "present");
  assert.equal(mine.summary.presentDays, 1);
  assert.equal(mine.summary.absentDays, 0);

  const bayo = await json(await call("GET", "/api/me/attendance?month=2026-01", { as: U2 }));
  assert.equal(bayo.summary.absentDays, 2);
  assert.ok(Array.isArray(mine.days) && mine.days.length === 31);
  assert.equal((await call("GET", "/api/me/attendance?month=2026-13", { as: U1 })).status, 400);
  assert.equal((await call("GET", `/api/me/attendance?month=2026-01&employeeId=${E2}`, { as: U1 }).then(json)).summary.absentDays, 0);
});

/* ---------------- password ---------------- */

test("password change: forced at first login, then the portal opens", async () => {
  tables.employee_accounts.find((a) => a.id === "a1").must_change_password = true;

  const blocked = await call("GET", "/api/me/payslips", { as: U1 });
  assert.equal(blocked.status, 403);
  assert.equal((await json(blocked)).code, "PASSWORD_CHANGE_REQUIRED");
  assert.equal((await call("GET", "/api/me", { as: U1 })).status, 403);

  assert.equal((await call("POST", "/api/me/password", { as: U1, body: { currentPassword: "wrong-pass-1", newPassword: "A-brand-new-1" } })).status, 400);
  assert.equal((await call("POST", "/api/me/password", { as: U1, body: { currentPassword: PASSWORD, newPassword: "short" } })).status, 400);
  assert.equal((await call("POST", "/api/me/password", { as: U1, body: { currentPassword: PASSWORD, newPassword: PASSWORD } })).status, 400);

  const ok = await call("POST", "/api/me/password", { as: U1, body: { currentPassword: PASSWORD, newPassword: "A-brand-new-1" } });
  assert.equal(ok.status, 200);
  assert.equal(await bcrypt.compare("A-brand-new-1", tables.users.find((u) => u.id === U1).password_hash), true);
  assert.equal(tables.employee_accounts.find((a) => a.id === "a1").must_change_password, false);
  assert.equal((await call("GET", "/api/me/payslips", { as: U1 })).status, 200);

  const login = await call("POST", "/api/auth/login", { body: { email: "ada@example.com", password: "A-brand-new-1" } });
  assert.equal(login.status, 200);
});

/* ---------------- login ---------------- */

test("login works for an employee, records the login time, and getMe says who they are", async () => {
  const res = await call("POST", "/api/auth/login", { body: { email: "ada@example.com", password: PASSWORD } });
  assert.equal(res.status, 200);
  const set = res.headers.get("set-cookie");
  assert.match(set, /token=/);
  assert.ok(tables.employee_accounts.find((a) => a.id === "a1").last_login_at);

  const me = await json(await call("GET", "/api/auth/me", { as: U1 }));
  assert.equal(me.user.role, "employee");
  assert.equal(me.user.employee.employeeNumber, "EMP-1");
  assert.equal(me.user.mustChangePassword, false);
  assert.equal(me.user.passwordHash, undefined);
});

test("a disabled login cannot sign in, and an already issued session stops working", async () => {
  const res = await call("POST", "/api/auth/login", { body: { email: "off@example.com", password: PASSWORD } });
  assert.equal(res.status, 403);
  assert.equal((await json(res)).code, "ACCOUNT_DISABLED");
  assert.equal(res.headers.get("set-cookie"), null);
  assert.equal((await call("GET", "/api/auth/me", { as: UOFF })).status, 403);

  // disable Ada after she signed in: her cookie stops working at once
  assert.equal((await call("GET", "/api/me/payslips", { as: U1 })).status, 200);
  tables.employee_accounts.find((a) => a.id === "a1").is_active = false;
  assert.equal((await call("GET", "/api/me/payslips", { as: U1 })).status, 403);
});

test("wrong password still answers the generic 400", async () => {
  const res = await call("POST", "/api/auth/login", { body: { email: "ada@example.com", password: "not-it-at-all" } });
  assert.equal(res.status, 400);
  assert.equal((await json(res)).message, "Invalid credentials");
});

/* ---------------- demo employee ---------------- */

test("demo employee login signs in only a demo-flagged employee account", async () => {
  const res = await call("POST", "/api/auth/demo-employee");
  assert.equal(res.status, 200);
  assert.match(res.headers.get("set-cookie"), /token=/);
  assert.equal((await json(res)).user.email, "demo.employee@payrollpro.example");

  // if that email belonged to a normal (non-demo) account, the button must not open it
  tables.employee_accounts.find((a) => a.id === "a4").is_demo = false;
  assert.equal((await call("POST", "/api/auth/demo-employee")).status, 404);
});

test("demo employee login is 404 when the account does not exist", async () => {
  tables.users = tables.users.filter((u) => u.id !== UDEMO);
  assert.equal((await call("POST", "/api/auth/demo-employee")).status, 404);
});

test("the demo employee can read their payslips but every write is 403 DEMO_READ_ONLY", async () => {
  const { payslips } = await json(await call("GET", "/api/me/payslips", { as: UDEMO }));
  assert.deepEqual(payslips.map((p) => p.net), [650]);
  assert.equal((await call("GET", "/api/me/payslips/2026-01", { as: UDEMO })).status, 200);

  for (const [method, p, body] of [
    ["PUT", "/api/me/profile", { phone: "08011112222" }],
    ["POST", "/api/me/leave/requests", { leaveTypeId: "bbbbbbbb-0000-0000-0000-000000000001", startDate: START, endDate: END }],
    ["DELETE", "/api/me/leave/requests/cccccccc-0000-0000-0000-000000000001", undefined],
    ["POST", "/api/me/password", { currentPassword: "x", newPassword: "another-pass-1" }],
  ]) {
    const res = await call(method, p, { as: UDEMO, body });
    assert.equal(res.status, 403, `${method} ${p}`);
    assert.equal((await json(res)).code, "DEMO_READ_ONLY");
  }
  assert.equal(tables.employees.find((e) => e.id === E4).phone, "08012345678");
  assert.equal(tables.leave_requests.length, 3);
});

/* ---------------- admin manages portal accounts ---------------- */

const ACC = (id) => `/api/employees/${id}/portal-account`;

test("admin creates a login: random temporary password shown once, stored only as a hash, change forced", async () => {
  const res = await call("POST", ACC(E3), { as: ADMIN, body: { email: "Carl@Example.com" } });
  assert.equal(res.status, 201);
  assert.equal(res.headers.get("cache-control"), "no-store");
  const body = await json(res);
  assert.match(body.temporaryPassword, /^[A-Za-z2-9]{4}-[A-Za-z2-9]{4}-[A-Za-z2-9]{4}$/);
  assert.equal(body.account.email, "carl@example.com");
  assert.equal(body.account.mustChangePassword, true);
  assert.doesNotMatch(JSON.stringify(body.account), /passwordHash|password_hash/);

  const user = tables.users.find((u) => u.email === "carl@example.com");
  assert.ok(user);
  assert.notEqual(user.password_hash, body.temporaryPassword);
  assert.equal(await bcrypt.compare(body.temporaryPassword, user.password_hash), true);
  assert.deepEqual(tables.roles.filter((r) => r.user_id === user.id).map((r) => r.role), ["employee"]);
  assert.equal(tables.employee_accounts.find((a) => a.user_id === user.id).employee_id, E3);

  // it can sign in, and is held at the password screen
  const login = await call("POST", "/api/auth/login", { body: { email: "carl@example.com", password: body.temporaryPassword } });
  assert.equal(login.status, 200);
  const blocked = await call("GET", "/api/me/payslips", { as: user.id });
  assert.equal((await json(blocked)).code, "PASSWORD_CHANGE_REQUIRED");

  // reading the account later never shows a password
  const again = await json(await call("GET", ACC(E3), { as: ADMIN }));
  assert.equal(again.account.email, "carl@example.com");
  assert.doesNotMatch(JSON.stringify(again), /temporaryPassword|passwordHash|password_hash|"password"/);
});

test("admin can set the initial password; it is not echoed back", async () => {
  const res = await call("POST", ACC(E3), { as: ADMIN, body: { email: "carl@example.com", password: "Chosen-Pass-77" } });
  assert.equal(res.status, 201);
  const body = await json(res);
  assert.equal(body.temporaryPassword, undefined);
  assert.doesNotMatch(JSON.stringify(body), /Chosen-Pass-77/);
  assert.equal(body.account.mustChangePassword, true);
  const login = await call("POST", "/api/auth/login", { body: { email: "carl@example.com", password: "Chosen-Pass-77" } });
  assert.equal(login.status, 200);
});

test("creating a login: validation, duplicates and defaults", async () => {
  assert.equal((await call("POST", ACC(E3), { as: ADMIN, body: {} })).status, 400); // E3 has no email on file
  assert.equal((await call("POST", ACC(E3), { as: ADMIN, body: { email: "nope" } })).status, 400);
  assert.equal((await call("POST", ACC(E3), { as: ADMIN, body: { email: "c@example.com", password: "short" } })).status, 400);
  assert.equal((await call("POST", ACC(E3), { as: ADMIN, body: { email: "ada@example.com" } })).status, 409); // used by another login
  assert.equal((await call("POST", ACC(E1), { as: ADMIN, body: { email: "new@example.com" } })).status, 409); // already has one
  assert.equal((await call("POST", ACC(MISSING), { as: ADMIN, body: { email: "z@example.com" } })).status, 404);
  assert.equal((await call("POST", ACC("not-a-uuid"), { as: ADMIN, body: { email: "z@example.com" } })).status, 404);
  assert.equal(tables.users.length, 6, "failed attempts leave no stray logins behind");

  // without an email in the body the employee's email on file is used
  const res = await call("POST", ACC(E4 === E4 ? E5 : E4), { as: ADMIN, body: {} });
  assert.equal(res.status, 409); // E5 already has a (disabled) login
});

test("creating a login uses the employee's email on file when none is given", async () => {
  const noLogin = employee("eeeeeeee-0000-0000-0000-000000000006", "EMP-6");
  tables.employees.push(noLogin);
  const res = await call("POST", ACC(noLogin.id), { as: ADMIN, body: {} });
  assert.equal(res.status, 201);
  assert.equal((await json(res)).account.email, "emp-6@example.com");
});

test("viewer can see whether a login exists but not create or change one", async () => {
  assert.equal((await call("GET", ACC(E1), { as: VIEWER })).status, 200);
  for (const [method, p] of [["POST", ACC(E3)], ["POST", `${ACC(E1)}/reset-password`], ["PUT", ACC(E1)], ["DELETE", ACC(E1)]]) {
    const res = await call(method, p, { as: VIEWER, body: { email: "v@example.com", isActive: false } });
    assert.equal(res.status, 403);
    assert.equal((await json(res)).code, "DEMO_READ_ONLY");
  }
  assert.equal(tables.employee_accounts.length, 4);
});

test("admin resets a password: new temporary one, change forced again, old password stops working", async () => {
  const res = await call("POST", `${ACC(E1)}/reset-password`, { as: ADMIN });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "no-store");
  const body = await json(res);
  assert.match(body.temporaryPassword, /^[A-Za-z2-9]{4}-[A-Za-z2-9]{4}-[A-Za-z2-9]{4}$/);
  assert.equal(tables.employee_accounts.find((a) => a.id === "a1").must_change_password, true);
  assert.equal((await call("POST", "/api/auth/login", { body: { email: "ada@example.com", password: PASSWORD } })).status, 400);
  assert.equal((await call("POST", "/api/auth/login", { body: { email: "ada@example.com", password: body.temporaryPassword } })).status, 200);

  assert.equal((await call("POST", `${ACC(E3)}/reset-password`, { as: ADMIN })).status, 404); // no login yet
  assert.equal((await call("POST", `${ACC(E4)}/reset-password`, { as: ADMIN })).status, 409); // demo account has no password
});

test("admin disables and re-enables a login", async () => {
  const off = await call("PUT", ACC(E1), { as: ADMIN, body: { isActive: false } });
  assert.equal(off.status, 200);
  assert.equal((await json(off)).account.isActive, false);
  assert.equal((await call("POST", "/api/auth/login", { body: { email: "ada@example.com", password: PASSWORD } })).status, 403);
  assert.equal((await call("PUT", ACC(E1), { as: ADMIN, body: { isActive: true } })).status, 200);
  assert.equal((await call("POST", "/api/auth/login", { body: { email: "ada@example.com", password: PASSWORD } })).status, 200);
  assert.equal((await call("PUT", ACC(E1), { as: ADMIN, body: { isActive: "no" } })).status, 400);
  assert.equal((await call("PUT", ACC(E3), { as: ADMIN, body: { isActive: false } })).status, 404);
});

test("admin removes a login; the employee record stays", async () => {
  assert.equal((await call("DELETE", ACC(E1), { as: ADMIN })).status, 200);
  assert.ok(!tables.users.some((u) => u.id === U1));
  assert.ok(!tables.roles.some((r) => r.user_id === U1));
  assert.ok(tables.employees.some((e) => e.id === E1));
  assert.equal((await call("GET", "/api/me/payslips", { as: U1 })).status, 403); // old cookie: no role any more
});

test("deleting an employee also removes their portal login", async () => {
  tables.employees.find((e) => e.id === E2).is_active = false; // only inactive employees can be deleted
  assert.equal((await call("DELETE", `/api/employees/${E2}`, { as: ADMIN })).status, 200);
  assert.ok(!tables.users.some((u) => u.id === U2));
  assert.ok(!tables.employee_accounts.some((a) => a.employee_id === E2));
});

/* ---------------- admin and viewer are unaffected ---------------- */

test("admin and viewer keep working as before", async () => {
  assert.equal((await call("GET", "/api/employees", { as: ADMIN })).status, 200);
  assert.equal((await call("GET", "/api/employees", { as: VIEWER })).status, 200);
  assert.equal((await call("GET", "/api/payroll/runs", { as: ADMIN })).status, 200);
  const viewerWrite = await call("POST", "/api/positions", { as: VIEWER, body: { title: "X" } });
  assert.equal(viewerWrite.status, 403);
  assert.equal((await json(viewerWrite)).code, "DEMO_READ_ONLY");
  const me = await json(await call("GET", "/api/auth/me", { as: ADMIN }));
  assert.equal(me.user.role, "admin");
  assert.equal(me.user.employee, undefined);
  assert.equal((await json(await call("GET", "/api/auth/me", { as: VIEWER }))).user.role, "viewer");
});

test("an employee cannot register users or become admin through /api/auth/register", async () => {
  const res = await call("POST", "/api/auth/register", { as: U1, body: { email: "evil@example.com", password: "password-123", fullName: "Evil", role: "admin" } });
  assert.equal(res.status, 403);
  assert.ok(!tables.users.some((u) => u.email === "evil@example.com"));
});

test("an employee token never lets the roles table be reached or reassigned", async () => {
  // the role is read from the database every request: giving the cookie nothing but an id is not enough to be admin
  assert.equal((await call("GET", "/api/payroll/overview", { as: U1 })).status, 403);
  const forged = `token=${jwt.sign({ id: U1, role: "admin", isAdmin: true }, process.env.JWT_SECRET)}`;
  const res = await fetch(base + "/api/employees", { headers: { Cookie: forged } });
  assert.equal(res.status, 403);
});
