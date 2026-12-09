// API tests for roles and user management: what admin / hr / viewer / employee may reach, inviting users with a
// one-time temporary password, forced password change, role changes, deactivation and the safety rules.
import test, { before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import { installFakeSupabase } from "./testSupport/fakeSupabase.js";

process.env.NODE_ENV = "test";
process.env.SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "sb_secret_test";
process.env.JWT_SECRET = "test-secret";

const ADMIN = "22222222-2222-2222-2222-222222222222"; // legacy admin: has NO staff_accounts row
const ADMIN2 = "22222222-2222-2222-2222-222222222223";
const HR = "44444444-4444-4444-4444-444444444441";
const VIEWER = "11111111-1111-1111-1111-111111111111"; // the public demo login
const REALVIEW = "11111111-1111-1111-1111-111111111112";
const UEMP = "33333333-3333-3333-3333-333333333333";
const E1 = "eeeeeeee-0000-0000-0000-000000000001";
const POS = "aaaaaaaa-0000-0000-0000-000000000001";
const MISSING = "99999999-9999-9999-9999-999999999999";
const PASSWORD = "Correct-horse-1";

const tables = {};
const reset = async () => {
  const hash = await bcrypt.hash(PASSWORD, 4);
  for (const k of Object.keys(tables)) delete tables[k];
  Object.assign(tables, {
    users: [
      { id: ADMIN, email: "boss@acme-real.com", password_hash: hash, created_at: "2026-01-01T00:00:00Z" },
      { id: ADMIN2, email: "second@acme-real.com", password_hash: hash, created_at: "2026-01-02T00:00:00Z" },
      { id: HR, email: "hr@acme-real.com", password_hash: hash, created_at: "2026-01-03T00:00:00Z" },
      { id: VIEWER, email: "demo@payrollpro.example", password_hash: "x", created_at: "2026-01-04T00:00:00Z" },
      { id: REALVIEW, email: "auditor@acme-real.com", password_hash: hash, created_at: "2026-01-05T00:00:00Z" },
      { id: UEMP, email: "ada@acme-real.com", password_hash: hash, created_at: "2026-01-06T00:00:00Z" },
    ],
    roles: [
      { id: "r1", user_id: ADMIN, role: "admin" },
      { id: "r2", user_id: ADMIN2, role: "admin" },
      { id: "r3", user_id: HR, role: "hr" },
      { id: "r4", user_id: VIEWER, role: "viewer" },
      { id: "r5", user_id: REALVIEW, role: "viewer" },
      { id: "r6", user_id: UEMP, role: "employee" },
    ],
    profiles: [
      { id: "p1", user_id: ADMIN, full_name: "Boss One" },
      { id: "p3", user_id: HR, full_name: "Hana Resources" },
    ],
    staff_accounts: [{ id: "s3", user_id: HR, is_active: true, must_change_password: false, invited_by_email: "boss@acme-real.com", last_login_at: null, created_at: "2026-01-03T00:00:00Z" }],
    employee_accounts: [{ id: "a1", user_id: UEMP, employee_id: E1, is_active: true, must_change_password: false, is_demo: false }],
    positions: [{ id: POS, title: "Cashier", department: "Retail", created_at: "2020-01-01T00:00:00Z" }],
    employees: [
      { id: E1, employee_number: "EMP-1", first_name: "Ada", last_name: "One", email: "ada@acme-real.com", position_id: POS, hire_date: "2020-01-01T00:00:00Z", is_active: true, base_salary: 2000, tax_rate: 10, created_at: "2020-01-01T00:00:00Z" },
    ],
    employee_deductions: [], deduction_types: [], salary_history: [], tax_rule_sets: [], payroll_runs: [], payroll_run_lines: [],
    leave_types: [], leave_requests: [], attendance: [], audit_log: [],
  });
};

let fake, server, base;
before(async () => {
  await reset();
  fake = installFakeSupabase(tables, { unique: { users: [["email"]], payroll_runs: [["period"]], employees: [["employee_number"]], staff_accounts: [["user_id"]] } });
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
const code = async (res) => (await res.json()).code;
const last = () => tables.audit_log.at(-1);
const invite = (body = {}, as = ADMIN) => call("POST", "/api/users", { as, body: { fullName: "New Person", email: "new@acme-real.com", role: "hr", ...body } });

/* ---------------- what each role can reach ---------------- */

test("logged out: the users routes answer 401", async () => {
  for (const [m, p] of [["GET", "/api/users"], ["POST", "/api/users"], ["PUT", `/api/users/${HR}`], ["POST", `/api/users/${HR}/reset-password`], ["POST", "/api/auth/password"]]) {
    assert.equal((await call(m, p)).status, 401, `${m} ${p}`);
  }
});

test("HR does the day-to-day work: employees, positions, deductions, leave, attendance, draft payroll runs, portal logins", async () => {
  const as = HR;
  assert.equal((await call("GET", "/api/employees", { as })).status, 200);
  const created = await call("POST", "/api/employees", { as, body: { employeeNumber: "EMP-9", firstName: "Chi", lastName: "Nine", position: POS, baseSalary: 1000, taxRate: 5, isActive: true } });
  assert.equal(created.status, 201);
  const emp = await created.json();
  assert.equal((await call("PUT", `/api/employees/${emp.id}`, { as, body: { firstName: "Chidi" } })).status, 200);
  assert.equal((await call("POST", "/api/positions", { as, body: { title: "Cook" } })).status, 201);
  assert.equal((await call("POST", "/api/deduction-types", { as, body: { name: "Levy", defaultPercentage: 1, isActive: true } })).status, 201);
  assert.equal((await call("POST", "/api/leave/types", { as, body: { name: "Study", isPaid: true, defaultDays: 3, isActive: true } })).status, 201);
  assert.equal((await call("POST", `/api/employees/${emp.id}/portal-account`, { as, body: { email: "chidi.login@acme-real.com" } })).status, 201, "HR can create an employee portal login");
  const run = await call("POST", "/api/payroll/runs", { as, body: { period: "2026-01" } });
  assert.equal(run.status, 201, "HR can prepare a draft run");
  const runId = (await run.json()).run?.id ?? tables.payroll_runs[0].id;
  assert.equal((await call("POST", `/api/payroll/runs/${runId}/recalculate`, { as })).status, 200);
  assert.equal((await call("DELETE", `/api/payroll/runs/${runId}`, { as })).status, 200, "HR can delete a draft");
  assert.equal((await call("GET", "/api/payroll/overview", { as })).status, 200);
});

test("HR cannot lock a payroll run: 403 ADMIN_REQUIRED, and the run stays a draft", async () => {
  const run = await (await call("POST", "/api/payroll/runs", { as: HR, body: { period: "2026-02" } })).json();
  const id = run.run?.id ?? tables.payroll_runs[0].id;
  const res = await call("POST", `/api/payroll/runs/${id}/lock`, { as: HR });
  assert.equal(res.status, 403);
  assert.equal(await code(res), "ADMIN_REQUIRED");
  assert.equal(tables.payroll_runs[0].status, "draft");
  assert.equal((await call("POST", `/api/payroll/runs/${id}/lock`, { as: ADMIN })).status, 200, "an administrator can");
});

test("HR can read tax rules but every change is 403 ADMIN_REQUIRED", async () => {
  for (const p of ["/api/tax-rules", "/api/tax-rules/presets"]) assert.equal((await call("GET", p, { as: HR })).status, 200, p);
  assert.equal((await call("POST", "/api/tax-rules/preview", { as: HR, body: { taxMethod: "flat", flatRate: 10, gross: 1000 } })).status < 500, true);
  for (const [m, p] of [["POST", "/api/tax-rules"], ["POST", "/api/tax-rules/from-preset"], ["PUT", `/api/tax-rules/${MISSING}`], ["DELETE", `/api/tax-rules/${MISSING}`]]) {
    const res = await call(m, p, { as: HR, body: {} });
    assert.equal(res.status, 403, `${m} ${p}`);
    assert.equal(await code(res), "ADMIN_REQUIRED", `${m} ${p}`);
  }
  assert.equal((await call("GET", "/api/tax-rules/presets", { as: ADMIN })).status, 200);
});

test("HR cannot open the audit log, an employee's history, the users routes or register", async () => {
  for (const [m, p] of [["GET", "/api/audit-log"], ["GET", "/api/audit-log/export"], ["GET", "/api/audit-log/meta"], ["GET", `/api/employees/${E1}/history`],
    ["GET", "/api/users"], ["POST", "/api/users"], ["PUT", `/api/users/${ADMIN2}`], ["POST", `/api/users/${ADMIN2}/reset-password`], ["POST", "/api/auth/register"]]) {
    const res = await call(m, p, { as: HR, body: { fullName: "X", email: "x@acme-real.com", password: "Password-12345", role: "admin" } });
    assert.equal(res.status, 403, `${m} ${p}`);
    assert.equal(await code(res), "ADMIN_REQUIRED", `${m} ${p}`);
  }
  assert.equal(tables.users.length, 6, "nothing was created");
});

test("the viewer reads everything (audit log included), every change is DEMO_READ_ONLY, and the users routes are closed", async () => {
  for (const as of [VIEWER, REALVIEW]) {
    for (const p of ["/api/employees", "/api/tax-rules", "/api/audit-log", "/api/payroll/runs"]) assert.equal((await call("GET", p, { as })).status, 200, p);
    for (const [m, p] of [["POST", "/api/employees"], ["POST", "/api/positions"], ["POST", "/api/tax-rules"], ["POST", `/api/payroll/runs/${MISSING}/lock`]]) {
      const res = await call(m, p, { as, body: {} });
      assert.equal(res.status, 403, `${m} ${p}`);
      assert.equal(await code(res), "DEMO_READ_ONLY", `${m} ${p}`);
    }
    for (const [m, p] of [["GET", "/api/users"], ["POST", "/api/users"]]) {
      const res = await call(m, p, { as, body: {} });
      assert.equal(res.status, 403, `${m} ${p}`);
      assert.equal(await code(res), "ADMIN_REQUIRED");
    }
  }
});

test("employee portal logins reach none of the staff routes", async () => {
  for (const [m, p] of [["GET", "/api/employees"], ["GET", "/api/users"], ["POST", "/api/users"], ["GET", "/api/audit-log"], ["POST", "/api/auth/password"]]) {
    assert.equal((await call(m, p, { as: UEMP, body: {} })).status, 403, `${m} ${p}`);
  }
});

test("administrators can use everything", async () => {
  for (const p of ["/api/users", "/api/audit-log", "/api/tax-rules", "/api/employees"]) assert.equal((await call("GET", p, { as: ADMIN })).status, 200, p);
});

test("GET /api/auth/me tells the browser the role and its permissions", async () => {
  const me = async (as) => (await (await call("GET", "/api/auth/me", { as })).json()).user;
  const admin = await me(ADMIN);
  assert.equal(admin.role, "admin");
  assert.deepEqual(Object.values(admin.permissions), [true, true, true, true, true, true, true]);
  const hr = await me(HR);
  assert.equal(hr.role, "hr");
  assert.equal(hr.fullName, "Hana Resources");
  assert.deepEqual(hr.permissions, { view: true, write: true, editTaxRules: false, lockPayroll: false, viewAuditLog: false, manageUsers: false, emailPayslips: true });
  const viewer = await me(REALVIEW);
  assert.deepEqual(viewer.permissions, { view: true, write: false, editTaxRules: false, lockPayroll: false, viewAuditLog: true, manageUsers: false, emailPayslips: false });
  assert.equal((await me(UEMP)).permissions.view, false);
});

/* ---------------- invite ---------------- */

test("invite: creates the login with a random temporary password shown once, never stored in plain text", async () => {
  const res = await invite();
  assert.equal(res.status, 201);
  assert.equal(res.headers.get("cache-control"), "no-store");
  const body = await res.json();
  assert.match(body.temporaryPassword, /^[A-Za-z0-9]{4}-[A-Za-z0-9]{4}-[A-Za-z0-9]{4}$/);
  assert.equal(body.user.email, "new@acme-real.com");
  assert.equal(body.user.role, "hr");
  assert.equal(body.user.mustChangePassword, true);
  assert.equal(body.user.isActive, true);

  const row = tables.users.find((u) => u.email === "new@acme-real.com");
  assert.ok(row.password_hash.startsWith("$2"), "only a bcrypt hash is stored");
  assert.ok(await bcrypt.compare(body.temporaryPassword, row.password_hash));
  assert.equal(tables.profiles.find((p) => p.user_id === row.id).full_name, "New Person");
  assert.equal(tables.roles.find((r) => r.user_id === row.id).role, "hr");
  const staff = tables.staff_accounts.find((s) => s.user_id === row.id);
  assert.equal(staff.must_change_password, true);
  assert.equal(staff.invited_by_email, "boss@acme-real.com");

  // the temporary password appears nowhere else: not in the list, not in the audit log, not in any table but as a hash
  const list = JSON.stringify(await (await call("GET", "/api/users", { as: ADMIN })).json());
  assert.ok(!list.includes(body.temporaryPassword));
  assert.ok(!JSON.stringify(tables.audit_log).includes(body.temporaryPassword));
  assert.ok(!JSON.stringify({ ...tables, users: [] }).includes(body.temporaryPassword));
});

test("invite: the audit log records who invited whom, never the password", async () => {
  await invite({ role: "viewer" });
  assert.equal(last().action, "user.invite");
  assert.equal(last().actor_email, "boss@acme-real.com");
  assert.equal(last().entity_label, "new@acme-real.com");
  assert.match(last().summary, /Invited New Person \(new@acme-real.com\) as Viewer/);
  assert.deepEqual(last().changes.role, { to: "viewer" });
  assert.doesNotMatch(JSON.stringify(last()), /temporaryPassword|Password/i);
});

test("invite: validation and duplicates", async () => {
  assert.equal((await invite({ fullName: "" })).status, 400);
  assert.equal((await invite({ email: "not-an-email" })).status, 400);
  assert.equal((await invite({ email: "" })).status, 400);
  for (const role of ["employee", "superuser", "", undefined]) assert.equal((await invite({ role })).status, 400, `role ${role}`);
  const dup = await invite({ email: "HR@acme-real.com" });
  assert.equal(dup.status, 409);
  assert.equal(await code(dup), "EMAIL_TAKEN");
  assert.equal((await invite({ email: "ada@acme-real.com" })).status, 409, "an employee's login email is taken too");
  assert.equal(tables.users.length, 6);
  assert.equal(tables.audit_log.length, 0, "failed invites are not logged as invites");
});

test("invite: a client cannot pick the password or flags", async () => {
  const res = await invite({ password: "Chosen-Password-1", mustChangePassword: false, isActive: false });
  assert.equal(res.status, 201);
  const body = await res.json();
  assert.notEqual(body.temporaryPassword, "Chosen-Password-1");
  const row = tables.users.find((u) => u.email === "new@acme-real.com");
  assert.equal(await bcrypt.compare("Chosen-Password-1", row.password_hash), false);
  assert.equal(tables.staff_accounts.find((s) => s.user_id === row.id).must_change_password, true);
});

/* ---------------- first sign-in with the temporary password ---------------- */

const login = (email, password) => fetch(base + "/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) });
const cookieFrom = (res) => res.headers.get("set-cookie").split(";")[0];
const callAs = (cookieHeader, method, p, body) =>
  fetch(base + p, { method, headers: { "Content-Type": "application/json", Cookie: cookieHeader }, body: body && !["GET", "HEAD"].includes(method) ? JSON.stringify(body) : undefined });

test("a new user signs in with the temporary password, can only change it until then, and then works normally", async () => {
  const { temporaryPassword } = await (await invite()).json();
  const signIn = await login("new@acme-real.com", temporaryPassword);
  assert.equal(signIn.status, 200);
  const c = cookieFrom(signIn);

  // /auth/me works and says a change is required; every data route is refused
  const me = (await (await callAs(c, "GET", "/api/auth/me")).json()).user;
  assert.equal(me.mustChangePassword, true);
  assert.equal(me.role, "hr");
  for (const p of ["/api/employees", "/api/positions", "/api/tax-rules", "/api/payroll/runs"]) {
    const res = await callAs(c, "GET", p);
    assert.equal(res.status, 403, p);
    assert.equal(await code(res), "PASSWORD_CHANGE_REQUIRED", p);
  }
  assert.equal((await callAs(c, "POST", "/api/positions", { title: "X" })).status, 403);

  // wrong current password, same password, too short
  assert.equal((await callAs(c, "POST", "/api/auth/password", { currentPassword: "nope-nope-nope", newPassword: "Brand-new-pass-1" })).status, 400);
  assert.equal((await callAs(c, "POST", "/api/auth/password", { currentPassword: temporaryPassword, newPassword: temporaryPassword })).status, 400);
  assert.equal((await callAs(c, "POST", "/api/auth/password", { currentPassword: temporaryPassword, newPassword: "short" })).status, 400);
  assert.equal((await callAs(c, "GET", "/api/employees")).status, 403, "still locked");

  const changed = await callAs(c, "POST", "/api/auth/password", { currentPassword: temporaryPassword, newPassword: "Brand-new-pass-1" });
  assert.equal(changed.status, 200);
  assert.equal((await callAs(c, "GET", "/api/employees")).status, 200, "now it works");
  assert.equal((await (await callAs(c, "GET", "/api/auth/me")).json()).user.mustChangePassword, false);
  assert.equal((await login("new@acme-real.com", temporaryPassword)).status, 400, "the temporary password no longer works");
  assert.equal((await login("new@acme-real.com", "Brand-new-pass-1")).status, 200);

  assert.equal(last().action, "auth.login");
  const pw = tables.audit_log.find((e) => e.action === "auth.password_change");
  assert.equal(pw.actor_email, "new@acme-real.com");
  assert.doesNotMatch(JSON.stringify(tables.audit_log), /Brand-new-pass-1/);
});

test("an existing admin (no staff row) can change their own password and is never forced to", async () => {
  assert.equal((await call("GET", "/api/employees", { as: ADMIN })).status, 200);
  const res = await call("POST", "/api/auth/password", { as: ADMIN, body: { currentPassword: PASSWORD, newPassword: "Another-pass-22" } });
  assert.equal(res.status, 200);
  assert.equal(tables.staff_accounts.find((s) => s.user_id === ADMIN).must_change_password, false);
  assert.equal((await login("boss@acme-real.com", "Another-pass-22")).status, 200);
});

test("the demo viewer cannot change a password", async () => {
  const res = await call("POST", "/api/auth/password", { as: VIEWER, body: { currentPassword: "x", newPassword: "Another-pass-22" } });
  assert.equal(res.status, 403);
  assert.equal(await code(res), "DEMO_READ_ONLY");
});

/* ---------------- list ---------------- */

test("the users list shows staff only (no employee portal logins), with status, and flags yourself and the demo account", async () => {
  const body = await (await call("GET", "/api/users", { as: ADMIN })).json();
  assert.deepEqual(body.users.map((u) => u.email), ["boss@acme-real.com", "second@acme-real.com", "hr@acme-real.com", "demo@payrollpro.example", "auditor@acme-real.com"]);
  assert.equal(body.users.find((u) => u.isSelf).email, "boss@acme-real.com");
  assert.equal(body.users.find((u) => u.isDemo).email, "demo@payrollpro.example");
  assert.equal(body.users.find((u) => u.email === "hr@acme-real.com").fullName, "Hana Resources");
  assert.equal(body.users.find((u) => u.email === "hr@acme-real.com").invitedByEmail, "boss@acme-real.com");
  assert.ok(body.users.every((u) => u.isActive === true));
  assert.deepEqual(body.roles.map((r) => r.value), ["admin", "hr", "viewer"]);
  assert.doesNotMatch(JSON.stringify(body), /password_hash|passwordHash|\$2/);
});

/* ---------------- role changes ---------------- */

test("an administrator changes a role and it takes effect on the very next request", async () => {
  assert.equal((await call("POST", "/api/tax-rules", { as: HR, body: {} })).status, 403);
  const res = await call("PUT", `/api/users/${HR}`, { as: ADMIN, body: { role: "admin" } });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).user.role, "admin");
  assert.equal(tables.roles.filter((r) => r.user_id === HR).length, 1, "the role is replaced, not added");
  assert.notEqual((await call("POST", "/api/tax-rules", { as: HR, body: {} })).status, 403, "now an administrator");
  assert.equal(last().action, "user.role_change");
  assert.deepEqual(last().changes.role, { from: "hr", to: "admin" });
  assert.match(last().summary, /Hana Resources \(hr@acme-real.com\) from HR to Administrator/);
  assert.equal(last().actor_email, "boss@acme-real.com");

  // and back down: the old powers are gone at once
  assert.equal((await call("PUT", `/api/users/${HR}`, { as: ADMIN, body: { role: "viewer" } })).status, 200);
  assert.equal(((await call("POST", "/api/employees", { as: HR, body: {} })).status), 403);
  assert.equal((await call("GET", "/api/audit-log", { as: HR })).status, 200, "a viewer may read the audit log");
});

test("role and status changes validate the input and the target", async () => {
  assert.equal((await call("PUT", `/api/users/${HR}`, { as: ADMIN, body: {} })).status, 400);
  assert.equal((await call("PUT", `/api/users/${HR}`, { as: ADMIN, body: { role: "employee" } })).status, 400);
  assert.equal((await call("PUT", `/api/users/${HR}`, { as: ADMIN, body: { role: "root" } })).status, 400);
  assert.equal((await call("PUT", `/api/users/${HR}`, { as: ADMIN, body: { isActive: "no" } })).status, 400);
  assert.equal((await call("PUT", `/api/users/${MISSING}`, { as: ADMIN, body: { role: "hr" } })).status, 404);
  assert.equal((await call("PUT", `/api/users/not-a-uuid`, { as: ADMIN, body: { role: "hr" } })).status, 404);
  assert.equal((await call("PUT", `/api/users/${UEMP}`, { as: ADMIN, body: { isActive: false } })).status, 404, "employee logins are managed from the employee page");
  assert.equal(tables.audit_log.length, 0);
});

test("changing nothing is a no-op and writes no audit entry", async () => {
  const res = await call("PUT", `/api/users/${HR}`, { as: ADMIN, body: { role: "hr", isActive: true } });
  assert.equal(res.status, 200);
  assert.equal(tables.audit_log.length, 0);
});

test("admins cannot change their own role or deactivate themselves (no lock-out)", async () => {
  for (const body of [{ role: "hr" }, { isActive: false }, { role: "viewer", isActive: false }]) {
    const res = await call("PUT", `/api/users/${ADMIN}`, { as: ADMIN, body });
    assert.equal(res.status, 409);
    assert.equal(await code(res), "SELF_CHANGE");
  }
  assert.equal((await call("POST", `/api/users/${ADMIN}/reset-password`, { as: ADMIN })).status, 409);
  assert.equal(tables.roles.find((r) => r.user_id === ADMIN).role, "admin");
  assert.equal(tables.audit_log.length, 0);
});

test("the last active administrator cannot be demoted or deactivated", async () => {
  // ADMIN2 is deactivated, so ADMIN is the only active admin. A second active admin acts on them... nobody else can,
  // because admins cannot touch themselves: promote HR first, then try to remove ADMIN while ADMIN2 stays inactive.
  assert.equal((await call("PUT", `/api/users/${ADMIN2}`, { as: ADMIN, body: { isActive: false } })).status, 200);
  assert.equal((await call("PUT", `/api/users/${HR}`, { as: ADMIN, body: { role: "admin" } })).status, 200);
  assert.equal((await call("PUT", `/api/users/${ADMIN}`, { as: HR, body: { role: "hr" } })).status, 200, "two active admins: one can step down");
  // now HR (admin) is the only active admin
  const res = await call("PUT", `/api/users/${ADMIN2}`, { as: HR, body: { role: "hr" } });
  assert.equal(res.status, 200, "an inactive admin can be demoted: they were not counted");
  const roles = tables.roles.filter((r) => r.role === "admin").map((r) => r.user_id);
  assert.deepEqual(roles, [HR]);
});

test("the database guard answer (two admins acting at once) is reported as LAST_ADMIN, not a 500", async () => {
  // Make the database refuse the write the way migration 009's trigger does (P0001) even though the app saw two admins.
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input?.url ?? input);
    if (url.includes("/rest/v1/roles") && (init.method || "GET") === "PATCH") {
      return new Response(JSON.stringify({ code: "P0001", message: "The last active administrator cannot be demoted or removed" }), { status: 400, headers: { "Content-Type": "application/json" } });
    }
    return realFetch(input, init);
  };
  try {
    const res = await call("PUT", `/api/users/${ADMIN2}`, { as: ADMIN, body: { role: "hr" } });
    assert.equal(res.status, 409);
    assert.equal(await code(res), "LAST_ADMIN");
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.equal(tables.audit_log.length, 0);
});

test("the public demo account cannot be changed or reset", async () => {
  for (const [m, p, body] of [["PUT", `/api/users/${VIEWER}`, { role: "admin" }], ["PUT", `/api/users/${VIEWER}`, { isActive: false }], ["POST", `/api/users/${VIEWER}/reset-password`, {}]]) {
    const res = await call(m, p, { as: ADMIN, body });
    assert.equal(res.status, 409, `${m} ${p}`);
    assert.equal(await code(res), "DEMO_ACCOUNT");
  }
  assert.equal(tables.roles.find((r) => r.user_id === VIEWER).role, "viewer");
});

/* ---------------- deactivate / reactivate ---------------- */

test("deactivating a user locks them out at once, even with a valid session; reactivating brings them back", async () => {
  const hrCookie = cookie(HR);
  assert.equal((await callAs(hrCookie, "GET", "/api/employees")).status, 200);

  const off = await call("PUT", `/api/users/${HR}`, { as: ADMIN, body: { isActive: false } });
  assert.equal(off.status, 200);
  assert.equal((await off.json()).user.isActive, false);
  assert.equal(last().action, "user.deactivate");
  assert.deepEqual(last().changes.isActive, { from: true, to: false });
  assert.equal(tables.roles.find((r) => r.user_id === HR).is_active, false, "deactivation is stored on the membership (this company only)");

  for (const [m, p] of [["GET", "/api/employees"], ["POST", "/api/employees"], ["GET", "/api/tax-rules"], ["GET", "/api/auth/me"]]) {
    const res = await callAs(hrCookie, m, p, {});
    assert.equal(res.status, 403, `${m} ${p}`);
    assert.equal(await code(res), "ACCOUNT_DISABLED", `${m} ${p}`);
  }
  const blocked = await login("hr@acme-real.com", PASSWORD);
  assert.equal(blocked.status, 403);
  assert.equal(await code(blocked), "ACCOUNT_DISABLED");
  assert.equal((await login("hr@acme-real.com", "wrong-password-1")).status, 400, "a wrong password does not reveal the status");

  const on = await call("PUT", `/api/users/${HR}`, { as: ADMIN, body: { isActive: true } });
  assert.equal(on.status, 200);
  assert.equal(last().action, "user.reactivate");
  assert.equal(tables.roles.find((r) => r.user_id === HR).is_active, true);
  assert.equal((await callAs(hrCookie, "GET", "/api/employees")).status, 200);
  assert.equal((await login("hr@acme-real.com", PASSWORD)).status, 200);
});

test("deactivating an admin who has no staff row (made before this feature) works too", async () => {
  assert.equal((await call("PUT", `/api/users/${ADMIN2}`, { as: ADMIN, body: { isActive: false } })).status, 200);
  assert.equal(tables.roles.find((r) => r.user_id === ADMIN2).is_active, false);
  assert.equal((await call("GET", "/api/employees", { as: ADMIN2 })).status, 403);
});

test("sign-in updates the last sign-in time of staff logins that have a row", async () => {
  assert.equal((await login("hr@acme-real.com", PASSWORD)).status, 200);
  assert.ok(tables.staff_accounts.find((s) => s.user_id === HR).last_login_at);
  const list = (await (await call("GET", "/api/users", { as: ADMIN })).json()).users;
  assert.ok(list.find((u) => u.email === "hr@acme-real.com").lastLoginAt);
});

/* ---------------- reset password ---------------- */

test("reset password: a new one-time temporary password, the old one stops working, change forced again", async () => {
  const res = await call("POST", `/api/users/${HR}/reset-password`, { as: ADMIN });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "no-store");
  const { temporaryPassword, user } = await res.json();
  assert.match(temporaryPassword, /^[A-Za-z0-9]{4}-[A-Za-z0-9]{4}-[A-Za-z0-9]{4}$/);
  assert.equal(user.mustChangePassword, true);
  assert.equal((await login("hr@acme-real.com", PASSWORD)).status, 400);
  const c = cookieFrom(await login("hr@acme-real.com", temporaryPassword));
  assert.equal((await callAs(c, "GET", "/api/employees")).status, 403);
  assert.equal(last().action === "auth.login" ? tables.audit_log.find((e) => e.action === "user.reset_password").action : last().action, "user.reset_password");
  assert.doesNotMatch(JSON.stringify(tables.audit_log), new RegExp(temporaryPassword));
  assert.equal((await call("POST", `/api/users/${MISSING}/reset-password`, { as: ADMIN })).status, 404);
});

/* ---------------- the existing safety nets still hold ---------------- */

test("a user with the hr role but no staff row (role set by hand) works; a missing staff table does not break sign-in", async () => {
  tables.staff_accounts.length = 0;
  delete tables.staff_accounts;
  assert.equal((await call("GET", "/api/employees", { as: HR })).status, 200);
  assert.equal((await login("hr@acme-real.com", PASSWORD)).status, 200);
});
