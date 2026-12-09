// Before migration 011 is run the three new tables do not exist. The rest of the app must keep working, the bell must
// stay quiet, and the email screens must say what to run.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import { installFakeSupabase } from "./testSupport/fakeSupabase.js";

process.env.NODE_ENV = "test";
process.env.SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "sb_secret_test";
process.env.JWT_SECRET = "test-secret";
process.env.MAIL_PROVIDER = "fake";

const ADMIN = "22222222-2222-2222-2222-222222222222";
const U1 = "33333333-3333-3333-3333-333333333331";
const E1 = "eeeeeeee-0000-0000-0000-000000000001";
const RUN = "dddddddd-0000-0000-0000-000000000001";
const TYPE = "bbbbbbbb-0000-0000-0000-000000000001";
const POSITION = { id: "aaaaaaaa-0000-0000-0000-000000000001", title: "Cashier", department: "Retail" };

const addDaysStr = (s, n) => new Date(Date.parse(`${s}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const nextMonday = (from) => { let d = from; while (new Date(`${d}T00:00:00Z`).getUTCDay() !== 1) d = addDaysStr(d, 1); return d; };
const START = nextMonday(addDaysStr(new Date().toISOString().slice(0, 10), 40));

const tables = {
  users: [{ id: ADMIN, email: "boss@example.com" }, { id: U1, email: "ada@example.com" }],
  roles: [{ id: "r1", user_id: ADMIN, role: "admin" }, { id: "r2", user_id: U1, role: "employee" }],
  employees: [{ id: E1, employee_number: "EMP-1", first_name: "Ada", last_name: "Obi", email: "ada@example.com", position_id: POSITION.id, position: POSITION, hire_date: "2020-01-01T00:00:00Z", is_active: true, base_salary: 1000, tax_rate: 10, created_at: "2020-01-01T00:00:00Z" }],
  employee_accounts: [{ id: "a1", user_id: U1, employee_id: E1, is_active: true, must_change_password: false, is_demo: false }],
  leave_types: [{ id: TYPE, name: "Annual Leave", is_paid: true, default_days: 20, is_active: true, created_at: "2026-01-01T00:00:00Z" }],
  leave_requests: [], attendance_records: [], audit_log: [],
  payroll_runs: [{ id: RUN, period: "2026-01", status: "draft", months_per_year: 12, employee_count: 1, total_gross: 1, total_tax: 1, total_deductions: 1, total_net: 1 }],
  payroll_run_lines: [{ id: "l1", run_id: RUN, employee_id: E1, employee_number: "EMP-1", employee_name: "Ada Obi", gross: 1000, tax: 100, deductions: [], total_deductions: 0, net: 900 }],
};

let fake, server, base;
before(async () => {
  fake = installFakeSupabase(tables, { unique: { payroll_runs: [["period"]] }, missingTables: ["notifications", "notification_preferences", "email_jobs"] });
  const { default: app } = await import("./app.js");
  await new Promise((r) => (server = app.listen(0, r)));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  fake.restore();
  server.close();
});

const call = (method, path, { as, body } = {}) =>
  fetch(base + path, { method, headers: { "Content-Type": "application/json", ...(as ? { Cookie: `token=${jwt.sign({ id: as }, process.env.JWT_SECRET)}` } : {}) }, body: body ? JSON.stringify(body) : undefined });

test("the bell is empty and unavailable, not an error", async () => {
  const list = await (await call("GET", "/api/notifications", { as: ADMIN })).json();
  assert.deepEqual({ items: list.items, total: list.total, unread: list.unread, available: list.available }, { items: [], total: 0, unread: 0, available: false });
  assert.deepEqual(await (await call("GET", "/api/notifications/unread-count", { as: ADMIN })).json(), { count: 0, available: false });
  assert.equal((await (await call("GET", "/api/notifications/preferences", { as: ADMIN })).json()).available, false);
});

test("changing notification settings says what to run", async () => {
  const res = await call("PUT", "/api/notifications/preferences", { as: ADMIN, body: { emailNotifications: false } });
  assert.equal(res.status, 503);
  assert.equal((await res.json()).code, "NOTIFICATIONS_UNAVAILABLE");
});

test("everyday actions still work: a leave request and locking a run succeed without the tables", async () => {
  const res = await call("POST", "/api/me/leave/requests", { as: U1, body: { leaveTypeId: TYPE, startDate: START, endDate: START, reason: "x" } });
  assert.equal(res.status, 201);
  const lock = await call("POST", `/api/payroll/runs/${RUN}/lock`, { as: ADMIN });
  assert.equal(lock.status, 200);
});

test("the email screens report that the migration is missing, and sending is refused with a clear message", async () => {
  const status = await (await call("GET", "/api/email/status", { as: ADMIN })).json();
  assert.equal(status.available, false);
  assert.equal(status.provider, "fake");
  const send = await call("POST", `/api/payroll/runs/${RUN}/email-payslips`, { as: ADMIN, body: {} });
  assert.equal(send.status, 503);
  assert.equal((await send.json()).code, "EMAIL_MIGRATION_MISSING");
  assert.equal((await call("GET", "/api/email/jobs", { as: ADMIN })).status, 503);
  const st = await call("GET", `/api/payroll/runs/${RUN}/email-status`, { as: ADMIN });
  assert.equal(st.status, 503, "the run was locked in the previous test, so the per-employee status needs the missing table");
  assert.equal((await st.json()).code, "EMAIL_MIGRATION_MISSING");
});
