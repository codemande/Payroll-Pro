// API tests for the audit log: what gets recorded (and what never does), who may read it, filters, and that it is append-only.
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
const UEMP = "33333333-3333-3333-3333-333333333333";
const E1 = "eeeeeeee-0000-0000-0000-000000000001";
const E2 = "eeeeeeee-0000-0000-0000-000000000002";
const POS = "aaaaaaaa-0000-0000-0000-000000000001";
const MISSING = "99999999-9999-9999-9999-999999999999";
const PASSWORD = "Correct-horse-1";

const now = new Date();
const prev = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 15)).toISOString().slice(0, 7);

const tables = {};
const reset = async () => {
  const hash = await bcrypt.hash(PASSWORD, 4);
  for (const k of Object.keys(tables)) delete tables[k];
  Object.assign(tables, {
    roles: [
      { id: "r1", user_id: ADMIN, role: "admin" },
      { id: "r2", user_id: VIEWER, role: "viewer" },
      { id: "r3", user_id: UEMP, role: "employee" },
    ],
    users: [
      { id: ADMIN, email: "boss@acme-real.com", password_hash: hash },
      { id: VIEWER, email: "demo@payrollpro.example", password_hash: "x" },
      { id: UEMP, email: "ada@acme-real.com", password_hash: hash },
    ],
    profiles: [],
    employee_accounts: [{ id: "a1", user_id: UEMP, employee_id: E1, is_active: true, must_change_password: false, is_demo: false }],
    positions: [{ id: POS, title: "Cashier", department: "Retail", created_at: "2020-01-01T00:00:00Z" }],
    employees: [
      { id: E1, employee_number: "EMP-1", first_name: "Ada", last_name: "One", email: "ada@acme-real.com", position_id: POS, hire_date: "2020-01-01T00:00:00Z", is_active: true, base_salary: 2000, tax_rate: 10, created_at: "2020-01-01T00:00:00Z" },
      { id: E2, employee_number: "EMP-2", first_name: "Bayo", last_name: "Two", position_id: POS, hire_date: "2020-01-01T00:00:00Z", is_active: false, base_salary: 1500, tax_rate: 10, created_at: "2020-01-02T00:00:00Z" },
    ],
    employee_deductions: [],
    deduction_types: [{ id: "dddddddd-0000-0000-0000-000000000001", name: "Pension", is_active: true, default_percentage: 5, created_at: "2020-01-01T00:00:00Z" }],
    salary_history: [],
    payroll_runs: [],
    payroll_run_lines: [],
    tax_rule_sets: [],
    leave_types: [{ id: "bbbbbbbb-0000-0000-0000-000000000001", name: "Annual", is_paid: true, default_days: 20, is_active: true, created_at: "2020-01-01T00:00:00Z" }],
    leave_requests: [],
    attendance: [],
    audit_log: [],
  });
};

let fake, server, base;
before(async () => {
  await reset();
  fake = installFakeSupabase(tables, { unique: { payroll_runs: [["period"]], employees: [["employee_number"]] } });
  const { default: app } = await import("./app.js");
  await new Promise((r) => (server = app.listen(0, r)));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  fake.restore();
  server.close();
});
beforeEach(async () => {
  await reset();
  (await import("./utils/audit.js")).resetAuditThrottle();
});

const cookie = (id) => `token=${jwt.sign({ id }, process.env.JWT_SECRET)}`;
const call = (method, p, { as, body } = {}) =>
  fetch(base + p, {
    method,
    headers: { "Content-Type": "application/json", ...(as ? { Cookie: cookie(as) } : {}) },
    body: body && !["GET", "HEAD"].includes(method) ? JSON.stringify(body) : undefined,
  });
const log = async (query = "", as = ADMIN) => (await call("GET", `/api/audit-log${query}`, { as })).json();
const last = () => tables.audit_log.at(-1);

/* ---------------- access ---------------- */

test("logged out: every audit route answers 401; employees get 403", async () => {
  for (const p of ["/api/audit-log", "/api/audit-log/export", "/api/audit-log/meta", `/api/employees/${E1}/history`]) {
    assert.equal((await call("GET", p)).status, 401, p);
    assert.equal((await call("GET", p, { as: UEMP })).status, 403, p);
  }
});

test("admin and the demo viewer can read; nobody can write through the API", async () => {
  for (const as of [ADMIN, VIEWER]) assert.equal((await call("GET", "/api/audit-log", { as })).status, 200);
  for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
    for (const as of [ADMIN, VIEWER]) {
      for (const p of ["/api/audit-log", `/api/audit-log/${MISSING}`]) {
        const res = await call(method, p, { as, body: { action: "x" } });
        assert.equal(res.status, 404, `${method} ${p} must not exist`);
      }
    }
  }
  assert.equal(tables.audit_log.length, 0);
});

/* ---------------- recording changes ---------------- */

test("creating, editing and deleting an employee records who, what and before/after values", async () => {
  const created = await (await call("POST", "/api/employees", { as: ADMIN, body: { employeeNumber: "EMP-9", firstName: "Chi", lastName: "Nine", position: POS, baseSalary: 1000, taxRate: 5, isActive: true } })).json();
  assert.equal(last().action, "employee.create");
  assert.equal(last().actor_email, "boss@acme-real.com");
  assert.equal(last().actor_role, "admin");
  assert.equal(last().employee_id, created.id);
  assert.equal(last().changes.firstName.to, "Chi");
  assert.equal(last().changes.position.to, "Cashier");

  await call("PUT", `/api/employees/${created.id}`, { as: ADMIN, body: { firstName: "Chidi", phone: "08012345678", baseSalary: 99999 } });
  assert.equal(last().action, "employee.update");
  assert.deepEqual(last().changes.firstName, { from: "Chi", to: "Chidi" });
  assert.deepEqual(last().changes.phone, { from: null, to: "08012345678" });
  assert.equal(last().changes.baseSalary, undefined, "baseSalary is not editable here and must not show up");
  assert.match(last().summary, /first name, phone/);

  const count = tables.audit_log.length;
  await call("PUT", `/api/employees/${created.id}`, { as: ADMIN, body: { firstName: "Chidi" } });
  assert.equal(tables.audit_log.length, count, "a save that changes nothing is not an event");

  await call("PUT", `/api/employees/${created.id}`, { as: ADMIN, body: { isActive: false } });
  assert.equal(last().action, "employee.deactivate");
  assert.deepEqual(last().changes.isActive, { from: true, to: false });
  await call("PUT", `/api/employees/${created.id}`, { as: ADMIN, body: { isActive: true } });
  assert.equal(last().action, "employee.reactivate");

  await call("PUT", `/api/employees/${created.id}`, { as: ADMIN, body: { isActive: false } });
  await call("DELETE", `/api/employees/${created.id}`, { as: ADMIN });
  assert.equal(last().action, "employee.delete");
  assert.equal(last().changes.lastName.from, "Nine");
});

test("failed or refused requests record nothing", async () => {
  await call("POST", "/api/employees", { as: ADMIN, body: { firstName: "" } }); // 400
  await call("PUT", `/api/employees/${MISSING}`, { as: ADMIN, body: { firstName: "X" } }); // 404
  await call("DELETE", `/api/employees/${E1}`, { as: ADMIN }); // 409: still active
  await call("POST", "/api/employees", { as: VIEWER, body: { employeeNumber: "EMP-9", firstName: "A", lastName: "B" } }); // 403
  await call("POST", "/api/employees", { body: {} }); // 401
  assert.equal(tables.audit_log.length, 0);
});

test("salary changes are recorded with old and new values and appear in the employee's history", async () => {
  const res = await call("POST", `/api/employees/${E1}/salary-history`, { as: ADMIN, body: { newSalary: 2500, effectiveDate: "2020-06-01", reason: "Promotion" } });
  assert.equal(res.status, 201);
  const entry = last();
  assert.equal(entry.action, "salary.add");
  assert.equal(entry.employee_id, E1);
  assert.equal(entry.changes.newSalary.to, 2500);
  assert.match(entry.summary, /2,500/);
  const id = (await res.json()).id;

  await call("PUT", `/api/employees/${E1}/salary-history/${id}`, { as: ADMIN, body: { newSalary: 2600 } });
  assert.equal(last().action, "salary.update");
  assert.deepEqual(last().changes.newSalary, { from: 2500, to: 2600 });

  await call("PUT", `/api/employees/${E2}`, { as: ADMIN, body: { phone: "08099999999" } });
  const history = await (await call("GET", `/api/employees/${E1}/history`, { as: ADMIN })).json();
  assert.equal(history.total, 2);
  assert.deepEqual(history.items.map((i) => i.action), ["salary.update", "salary.add"]); // newest first
  assert.ok(history.items.every((i) => i.employeeId === E1));
  assert.deepEqual(await (await call("GET", "/api/employees/not-a-uuid/history", { as: ADMIN })).json(), { items: [], total: 0, page: 1, pageSize: 20, pages: 1 });
});

test("deductions, positions, deduction types, leave types and tax rules are recorded", async () => {
  await call("POST", `/api/employees/${E1}/deductions`, { as: ADMIN, body: { deductionType: "dddddddd-0000-0000-0000-000000000001", percentage: 4 } });
  assert.equal(last().action, "deduction.add");
  assert.equal(last().employee_id, E1);

  const pos = await (await call("POST", "/api/positions", { as: ADMIN, body: { title: "Driver" } })).json();
  assert.equal(last().action, "position.create");
  await call("PUT", `/api/positions/${pos.id}`, { as: ADMIN, body: { title: "Senior Driver" } });
  assert.deepEqual(last().changes.title, { from: "Driver", to: "Senior Driver" });
  await call("DELETE", `/api/positions/${pos.id}`, { as: ADMIN });
  assert.equal(last().action, "position.delete");

  const dt = await (await call("POST", "/api/deduction-types", { as: ADMIN, body: { name: "Union" } })).json();
  await call("PUT", `/api/deduction-types/${dt.id}`, { as: ADMIN, body: { defaultPercentage: 2 } });
  assert.equal(last().action, "deduction_type.update");
  await call("DELETE", `/api/deduction-types/${dt.id}`, { as: ADMIN });
  assert.equal(last().action, "deduction_type.delete");

  const lt = await (await call("POST", "/api/leave/types", { as: ADMIN, body: { name: "Study" } })).json();
  await call("PUT", `/api/leave/types/${lt.id}`, { as: ADMIN, body: { isPaid: false } });
  assert.deepEqual(last().changes.isPaid, { from: true, to: false });
  await call("DELETE", `/api/leave/types/${lt.id}`, { as: ADMIN });
  assert.equal(last().action, "leave_type.delete");

  const rs = await (await call("POST", "/api/tax-rules", { as: ADMIN, body: { name: "Flat", effectiveFrom: "2020-01-01", taxMethod: "flat", flatRate: 20 } })).json();
  assert.equal(last().action, "tax_rule.create");
  await call("PUT", `/api/tax-rules/${rs.id}`, { as: ADMIN, body: { flatRate: 25 } });
  assert.deepEqual(last().changes.flatRate, { from: 20, to: 25 });
  await call("POST", "/api/tax-rules/from-preset", { as: ADMIN, body: { key: "simple-flat" } });
  assert.equal(last().metadata.preset, "simple-flat");
  await call("DELETE", `/api/tax-rules/${rs.id}`, { as: ADMIN });
  assert.equal(last().action, "tax_rule.delete");
  assert.equal(last().entity_label, "Flat");
});

test("leave decisions, payroll runs and attendance are recorded", async () => {
  const req = await (await call("POST", "/api/leave/requests", { as: ADMIN, body: { employeeId: E1, leaveTypeId: "bbbbbbbb-0000-0000-0000-000000000001", startDate: "2030-03-04", endDate: "2030-03-05", reason: "Trip" } })).json();
  assert.equal(last().action, "leave_request.create");
  assert.equal(last().employee_id, E1);
  const ok = await call("POST", `/api/leave/requests/${req.id}/approve`, { as: ADMIN, body: { note: "Enjoy" } });
  assert.equal(ok.status, 200);
  assert.equal(last().action, "leave_request.approve");
  assert.deepEqual(last().changes.status, { from: "pending", to: "approved" });
  assert.equal(last().metadata.note, "Enjoy");
  await call("DELETE", `/api/leave/requests/${req.id}`, { as: ADMIN });
  assert.equal(last().action, "leave_request.delete");

  const run = await (await call("POST", "/api/payroll/runs", { as: ADMIN, body: { period: prev } })).json();
  assert.equal(last().action, "payroll_run.create");
  assert.match(last().summary, /draft payroll run/);
  await call("POST", `/api/payroll/runs/${run.id}/recalculate`, { as: ADMIN });
  assert.equal(last().action, "payroll_run.recalculate");
  await call("POST", `/api/payroll/runs/${run.id}/lock`, { as: ADMIN });
  assert.equal(last().action, "payroll_run.lock");
  assert.equal(last().entity_id, run.id);
  const n = tables.audit_log.length;
  assert.equal((await call("DELETE", `/api/payroll/runs/${run.id}`, { as: ADMIN })).status, 409);
  assert.equal(tables.audit_log.length, n, "a refused delete of a locked run is not an event");

  const run2 = await (await call("POST", "/api/payroll/runs", { as: ADMIN, body: { period: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 2, 15)).toISOString().slice(0, 7) } })).json();
  await call("DELETE", `/api/payroll/runs/${run2.id}`, { as: ADMIN });
  assert.equal(last().action, "payroll_run.delete");

  const day = "2020-02-03"; // a Monday
  const mark = await call("POST", "/api/attendance/mark", { as: ADMIN, body: { employeeIds: [E1], dates: [day], status: "late" } });
  assert.equal(mark.status, 200);
  assert.equal(last().action, "attendance.mark");
  assert.equal(last().employee_id, E1);
  assert.equal(last().metadata.status, "late");
});

test("bulk actions record one entry per record, sharing a batch id; skipped rows are not recorded", async () => {
  tables.employees.push({ id: "eeeeeeee-0000-0000-0000-000000000003", employee_number: "EMP-3", first_name: "Cy", last_name: "Three", position_id: POS, hire_date: "2020-01-01T00:00:00Z", is_active: true, base_salary: 1000, tax_rate: 0, created_at: "2020-01-03T00:00:00Z" });
  const res = await call("POST", "/api/employees/bulk", { as: ADMIN, body: { action: "deactivate", ids: [E1, E2, "eeeeeeee-0000-0000-0000-000000000003"] } });
  const out = await res.json();
  assert.equal(out.succeeded.length, 2);
  assert.equal(out.skipped.length, 1); // E2 is already inactive
  assert.equal(tables.audit_log.length, 2);
  assert.ok(tables.audit_log.every((e) => e.action === "employee.deactivate" && e.metadata.bulk === true));
  assert.equal(tables.audit_log[0].metadata.batchId, tables.audit_log[1].metadata.batchId);
  assert.match(tables.audit_log[0].summary, /bulk/);
});

test("portal logins are recorded without any password, and secrets never reach the log", async () => {
  const made = await call("POST", `/api/employees/${E2}/portal-account`, { as: ADMIN, body: { email: "bayo@acme-real.com" } });
  assert.equal(made.status, 201);
  const temp = (await made.json()).temporaryPassword;
  assert.ok(temp);
  assert.equal(last().action, "portal_account.create");
  assert.equal(last().employee_id, E2);

  const reset1 = await (await call("POST", `/api/employees/${E2}/portal-account/reset-password`, { as: ADMIN, body: {} })).json();
  assert.equal(last().action, "portal_account.reset_password");
  await call("PUT", `/api/employees/${E2}/portal-account`, { as: ADMIN, body: { isActive: false } });
  assert.equal(last().action, "portal_account.disable");
  await call("PUT", `/api/employees/${E2}/portal-account`, { as: ADMIN, body: { isActive: true } });
  assert.equal(last().action, "portal_account.enable");

  // a chosen password too
  await call("POST", `/api/employees/${E2}/portal-account/reset-password`, { as: ADMIN, body: { password: "My-chosen-Password-77" } });
  await call("DELETE", `/api/employees/${E2}/portal-account`, { as: ADMIN });
  assert.equal(last().action, "portal_account.delete");

  const everything = JSON.stringify(tables.audit_log);
  for (const secret of [temp, reset1.temporaryPassword, "My-chosen-Password-77", PASSWORD, "$2a$", "$2b$", "password_hash", "jwt"]) {
    assert.ok(!everything.includes(secret), `the log must not contain ${secret}`);
  }
});

test("secret-looking keys are redacted wherever they appear", async () => {
  const { sanitize, diff } = await import("./utils/audit.js");
  const out = sanitize({ name: "x", password: "p", nested: { apiKey: "k", list: [{ token: "t", ok: 1 }] }, passwordHash: "h", _id: "skip" });
  assert.deepEqual(out, { name: "x", password: "[redacted]", nested: { apiKey: "[redacted]", list: [{ token: "[redacted]", ok: 1 }] }, passwordHash: "[redacted]" });
  assert.equal(sanitize("a".repeat(600)).length, 501);
  assert.deepEqual(diff({ a: 1, b: 2 }, { a: 1, b: 3 }), { b: { from: 2, to: 3 } });
  assert.deepEqual(diff(null, { a: 1, b: null }), { a: { to: 1 } });
  assert.deepEqual(diff({ a: 1 }, null), { a: { from: 1 } });
});

/* ---------------- sign-ins ---------------- */

test("sign-ins are recorded; failed ones only for real accounts, throttled, and never with the typed password", async () => {
  await call("POST", "/api/auth/login", { body: { email: "boss@acme-real.com", password: PASSWORD } });
  assert.equal(last().action, "auth.login");
  assert.equal(last().actor_email, "boss@acme-real.com");
  assert.equal(last().actor_role, "admin");

  await call("POST", "/api/auth/login", { body: { email: "nobody@nowhere.com", password: "Guess-1234" } });
  assert.equal(tables.audit_log.length, 1, "unknown emails are not logged");

  await call("POST", "/api/auth/login", { body: { email: "boss@acme-real.com", password: "Wrong-password-9" } });
  assert.equal(last().action, "auth.login_failed");
  await call("POST", "/api/auth/login", { body: { email: "boss@acme-real.com", password: "Wrong-password-8" } });
  assert.equal(tables.audit_log.filter((e) => e.action === "auth.login_failed").length, 1, "repeated failures are throttled");
  assert.ok(!JSON.stringify(tables.audit_log).includes("Wrong-password"));
});

test("demo sign-ins are recorded at most once per throttle window", async () => {
  for (let i = 0; i < 3; i++) assert.equal((await call("POST", "/api/auth/demo")).status, 200);
  assert.equal(tables.audit_log.filter((e) => e.action === "auth.demo_login").length, 1);
  assert.equal(last().actor_role, "viewer");
});

test("registering a login is recorded, with the new login's role but never its password", async () => {
  const res = await call("POST", "/api/auth/register", { as: ADMIN, body: { email: "second@acme-real.com", password: "Another-long-pass-1", fullName: "Second Admin", role: "admin" } });
  assert.equal(res.status, 201);
  assert.equal(last().action, "user.create");
  assert.equal(last().actor_email, "boss@acme-real.com");
  assert.deepEqual(last().changes.role, { to: "admin" });
  assert.ok(!JSON.stringify(last()).includes("Another-long-pass"));
});

/* ---------------- employee portal actions ---------------- */

test("employees' own actions in the portal are recorded under their role", async () => {
  const res = await call("PUT", "/api/me/profile", { as: UEMP, body: { phone: "+234 801 234 5678" } });
  assert.equal(res.status, 200);
  assert.equal(last().action, "employee.update");
  assert.equal(last().actor_role, "employee");
  assert.equal(last().employee_id, E1);
  assert.equal(last().metadata.via, "employee portal");

  const pw = await call("POST", "/api/me/password", { as: UEMP, body: { currentPassword: PASSWORD, newPassword: "A-brand-new-pass-2" } });
  assert.equal(pw.status, 200);
  assert.equal(last().action, "auth.password_change");
  assert.ok(!JSON.stringify(tables.audit_log).includes("brand-new"));
});

/* ---------------- reading: filters, paging, export, privacy ---------------- */

const seedLog = () => {
  tables.audit_log = [];
  const rows = [
    ["2026-03-01T09:00:00Z", "boss@acme-real.com", "employee.create", "employee", "Added employee Ada One", E1],
    ["2026-03-02T09:00:00Z", "boss@acme-real.com", "salary.add", "salary", "Salary of Ada One set to 2,500", E1],
    ["2026-03-03T23:59:00Z", "other@acme-real.com", "payroll_run.lock", "payroll_run", "Locked the payroll run for March 2026", null],
    ["2026-03-04T00:01:00Z", "other@acme-real.com", "position.create", "position", "Added position Driver", null],
    ["2026-03-05T12:00:00Z", "boss@acme-real.com", "auth.login", "user", "boss@acme-real.com signed in", null],
  ];
  rows.forEach(([created_at, actor_email, action, entity_type, summary, employee_id], i) =>
    tables.audit_log.push({ id: `00000000-0000-0000-0000-00000000000${i + 1}`, created_at, actor_email, actor_role: "admin", action, entity_type, summary, employee_id, entity_label: summary, changes: null, metadata: null })
  );
};

test("the list is newest first, paged, and filters combine", async () => {
  seedLog();
  const all = await log("?pageSize=2&page=1");
  assert.equal(all.total, 5);
  assert.equal(all.pages, 3);
  assert.deepEqual(all.items.map((i) => i.action), ["auth.login", "position.create"]);
  assert.equal((await log("?pageSize=2&page=3")).items.length, 1);

  assert.equal((await log("?actor=other")).total, 2);
  assert.equal((await log("?action=salary.add,employee.create")).total, 2);
  assert.equal((await log("?entityType=payroll_run")).total, 1);
  assert.equal((await log(`?employeeId=${E1}`)).total, 2);
  assert.equal((await log("?q=driver")).total, 1);
  assert.equal((await log("?from=2026-03-03&to=2026-03-03")).total, 1); // the whole UTC day, 23:59 included
  assert.equal((await log("?from=2026-03-04")).total, 2);
  assert.equal((await log("?to=2026-03-02")).total, 2);
  assert.equal((await log("?actor=boss&action=auth.login&from=2026-03-05")).total, 1);

  const oldest = await log("?sort=time&dir=asc&pageSize=2");
  assert.deepEqual(oldest.items.map((i) => i.action), ["employee.create", "salary.add"]);
  assert.deepEqual((await log("?sort=time&dir=desc&pageSize=1")).items.map((i) => i.action), ["auth.login"]);
  const exportedAsc = await (await call("GET", "/api/audit-log/export?dir=asc", { as: ADMIN })).json();
  assert.equal(exportedAsc.items[0].action, "employee.create");
});

test("bad filters are refused with a readable 400", async () => {
  for (const q of ["?from=yesterday", "?to=2026-02-31", "?from=2026-03-05&to=2026-03-01", "?action=hack.everything", "?entityType=bogus", "?employeeId=nope", "?page=0", "?pageSize=1000", "?q=" + "a".repeat(101), "?actor=a&actor=b", "?sort=actor", "?dir=sideways"]) {
    const res = await call("GET", `/api/audit-log${q}`, { as: ADMIN });
    assert.equal(res.status, 400, q);
    assert.ok((await res.json()).message);
  }
});

test("meta lists the filter choices; export returns every match and says when it is cut short", async () => {
  seedLog();
  const meta = await (await call("GET", "/api/audit-log/meta", { as: ADMIN })).json();
  assert.ok(meta.actions.some((a) => a.value === "payroll_run.lock"));
  assert.ok(meta.entityTypes.some((t) => t.value === "employee"));
  assert.deepEqual(meta.actors.map((a) => a.email).sort(), ["boss@acme-real.com", "other@acme-real.com"]);

  const out = await (await call("GET", "/api/audit-log/export?actor=boss", { as: ADMIN })).json();
  assert.equal(out.items.length, 3);
  assert.equal(out.truncated, false);
});

test("the demo viewer sees the log with real e-mail addresses masked", async () => {
  seedLog();
  tables.audit_log.push({ id: "00000000-0000-0000-0000-0000000000ff", created_at: "2026-03-06T00:00:00Z", actor_email: "demo.admin@payrollpro.example", actor_role: "admin", action: "position.create", entity_type: "position", summary: "Added position Cook", changes: null, metadata: null });
  const asViewer = JSON.stringify(await log("", VIEWER));
  assert.ok(!asViewer.includes("boss@acme-real.com"));
  assert.ok(!asViewer.includes("other@acme-real.com"));
  assert.ok(asViewer.includes("bo***@acme-real.com"));
  assert.ok(asViewer.includes("demo.admin@payrollpro.example"), "the fictional demo address stays readable");
  assert.ok(JSON.stringify(await log("", ADMIN)).includes("boss@acme-real.com"));
  assert.ok(!JSON.stringify(await (await call("GET", "/api/audit-log/meta", { as: VIEWER })).json()).includes("boss@acme-real.com"));
  assert.ok(!JSON.stringify(await (await call("GET", "/api/audit-log/export", { as: VIEWER })).json()).includes("boss@acme-real.com"));
});

/* ---------------- append-only, and never in the way ---------------- */

test("the model has no way to change or delete entries, and the database refuses it too", async () => {
  const { default: AuditLog } = await import("./models/AuditLog.model.js");
  assert.deepEqual(Object.keys(AuditLog).sort(), ["actors", "create", "createMany", "hasSeed", "search", "searchAll"]);

  seedLog();
  const { rawSupabase: supabase } = await import("./config/db.js");
  const upd = await supabase.from("audit_log").update({ summary: "tampered" }).eq("action", "auth.login");
  assert.equal(upd.error?.code, "P0001");
  const del = await supabase.from("audit_log").delete().eq("action", "auth.login");
  assert.equal(del.error?.code, "P0001");
  assert.equal(tables.audit_log.length, 5);
  assert.ok(tables.audit_log.every((e) => e.summary !== "tampered"));
});

test("migration 008 makes the table append-only with triggers and by taking privileges away", () => {
  const file = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "../supabase/migrations/008_audit_log.sql"), "utf8");
  const sql = file.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n"); // statements only, not the comments
  for (const needle of [/before update on public\.audit_log/i, /before delete on public\.audit_log/i, /before truncate on public\.audit_log/i, /revoke all on public\.audit_log from service_role/i, /grant select, insert on public\.audit_log to service_role/i, /enable row level security/i]) {
    assert.match(sql, needle);
  }
  assert.doesNotMatch(sql, /grant\s+(all|update|delete|truncate)[^;]*audit_log/i);
});

test("if the audit write fails, the change itself still succeeds", async () => {
  const { default: AuditLog } = await import("./models/AuditLog.model.js");
  const original = AuditLog.create;
  AuditLog.create = async () => {
    throw new Error('relation "audit_log" does not exist');
  };
  const realError = console.error;
  console.error = () => {};
  try {
    const res = await call("POST", "/api/positions", { as: ADMIN, body: { title: "Still works" } });
    assert.equal(res.status, 201);
    assert.ok(tables.positions.some((p) => p.title === "Still works"));
  } finally {
    AuditLog.create = original;
    console.error = realError;
  }
});
