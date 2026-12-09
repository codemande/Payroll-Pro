// Multi-company tests. Two companies live in the same (fake) database: "Acme" in USD and "Sakura" in JPY.
// What this file proves:
//   - the active company is chosen by X-Company-Id and checked against the login's memberships, in one place;
//   - one company can never read, change or delete another company's rows (every resource), even with a guessed id;
//   - references across companies are refused, roles are per company, the last admin is per company;
//   - currency: each company formats and validates money with its own decimals, locked runs keep their exchange rates.
import test, { before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import { installFakeSupabase } from "./testSupport/fakeSupabase.js";

process.env.NODE_ENV = "test";
process.env.SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "sb_secret_test";
process.env.JWT_SECRET = "test-secret";

const CA = "aaaaaaaa-1111-4000-8000-00000000000a"; // Acme, USD
const CB = "bbbbbbbb-2222-4000-8000-00000000000b"; // Sakura, JPY
const CC = "cccccccc-3333-4000-8000-00000000000c"; // a company nobody here belongs to
const ADMIN_A = "22222222-0000-0000-0000-00000000000a";
const ADMIN_B = "22222222-0000-0000-0000-00000000000b";
const BOTH = "22222222-0000-0000-0000-0000000000ab"; // admin in Acme, HR in Sakura
const HR_A = "44444444-0000-0000-0000-00000000000a";
const VIEWER_B = "11111111-0000-0000-0000-00000000000b";
const EMP_A = "33333333-0000-0000-0000-00000000000a";
const NOBODY = "55555555-0000-0000-0000-000000000000"; // a login with no company at all
const EA = "eeeeeeee-0000-0000-0000-00000000000a";
const EB = "eeeeeeee-0000-0000-0000-00000000000b";
const EB2 = "eeeeeeee-0000-0000-0000-0000000000b2";
const PA = "aaaaaaaa-0000-0000-0000-00000000000a";
const PB = "aaaaaaaa-0000-0000-0000-00000000000b";
const PASSWORD = "Correct-horse-1";

const tables = {};
const reset = async () => {
  const hash = await bcrypt.hash(PASSWORD, 4);
  for (const k of Object.keys(tables)) delete tables[k];
  const company = (id, name, currency, locale) => ({ id, name, legal_name: null, country: null, currency, locale, address: null, is_active: true, created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z" });
  const user = (id, email, n) => ({ id, email, password_hash: hash, created_at: `2026-01-0${n}T00:00:00Z` });
  const member = (id, user_id, company_id, role) => ({ id, user_id, company_id, role, is_active: true, created_at: "2026-01-01T00:00:00Z" });
  const emp = (id, company_id, number, first, position_id, salary) => ({ id, company_id, employee_number: number, first_name: first, last_name: "Person", email: `${first.toLowerCase()}@example.com`, position_id, hire_date: "2020-01-01T00:00:00Z", is_active: true, base_salary: salary, tax_rate: 10, created_at: "2020-01-01T00:00:00Z" });
  Object.assign(tables, {
    companies: [company(CA, "Acme", "USD", "en-US"), company(CB, "Sakura", "JPY", "ja-JP"), company(CC, "Outsiders", "EUR", "de-DE")],
    company_exchange_rates: [],
    users: [
      user(ADMIN_A, "admin-a@example.com", 1), user(ADMIN_B, "admin-b@example.com", 2), user(BOTH, "both@example.com", 3),
      user(HR_A, "hr-a@example.com", 4), user(VIEWER_B, "viewer-b@example.com", 5), user(EMP_A, "emp-a@example.com", 6), user(NOBODY, "nobody@example.com", 7),
    ],
    roles: [
      member("r1", ADMIN_A, CA, "admin"), member("r2", ADMIN_B, CB, "admin"), member("r3", BOTH, CA, "admin"), member("r4", BOTH, CB, "hr"),
      member("r5", HR_A, CA, "hr"), member("r6", VIEWER_B, CB, "viewer"), member("r7", EMP_A, CA, "employee"),
    ],
    profiles: [], staff_accounts: [],
    employee_accounts: [{ id: "ea1", company_id: CA, user_id: EMP_A, employee_id: EA, is_active: true, must_change_password: false, is_demo: false }],
    positions: [
      { id: PA, company_id: CA, title: "Cashier", department: "Retail", created_at: "2020-01-01T00:00:00Z" },
      { id: PB, company_id: CB, title: "Cashier", department: "Retail", created_at: "2020-01-01T00:00:00Z" },
    ],
    employees: [emp(EA, CA, "EMP-1", "Ada", PA, 2000), emp(EB, CB, "EMP-1", "Bayo", PB, 300000), emp(EB2, CB, "EMP-2", "Chika", PB, 250000)],
    employee_deductions: [], deduction_types: [], salary_history: [], tax_rule_sets: [], payroll_runs: [], payroll_run_lines: [],
    leave_types: [], leave_requests: [], attendance_records: [], audit_log: [], notifications: [], email_jobs: [],
  });
};

let fake, server, base;
before(async () => {
  await reset();
  fake = installFakeSupabase(tables, {
    unique: { users: [["email"]], payroll_runs: [["company_id", "period"]], employees: [["company_id", "employee_number"]], positions: [["company_id", "title"]], deduction_types: [["company_id", "name"]] },
  });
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
const call = (method, p, { as, company, body } = {}) =>
  fetch(base + p, {
    method,
    headers: { "Content-Type": "application/json", ...(as ? { Cookie: cookie(as) } : {}), ...(company ? { "X-Company-Id": company } : {}) },
    body: body && !["GET", "HEAD"].includes(method) ? JSON.stringify(body) : undefined,
  });
const json = async (res) => res.json();
const rows = (data) => (Array.isArray(data) ? data : data.items ?? data.rows ?? Object.values(data).find(Array.isArray) ?? []);

// Creates the same kinds of records in both companies through the API, so every resource has data on both sides.
const seedBothSides = async () => {
  const made = {};
  for (const [side, company, as, empId] of [["A", CA, ADMIN_A, EA], ["B", CB, ADMIN_B, EB]]) {
    const ded = await call("POST", "/api/deduction-types", { as, company, body: { name: `Levy ${side}`, defaultPercentage: 2, isActive: true } });
    assert.equal(ded.status, 201, `deduction ${side}`);
    made[`ded${side}`] = (await ded.json()).id;
    const lt = await call("POST", "/api/leave/types", { as, company, body: { name: `Study ${side}`, isPaid: true, defaultDays: 5, isActive: true } });
    assert.equal(lt.status, 201, `leave type ${side}`);
    made[`lt${side}`] = (await lt.json()).id;
    const lr = await call("POST", "/api/leave/requests", { as, company, body: { employeeId: empId, leaveTypeId: made[`lt${side}`], startDate: "2026-03-02", endDate: "2026-03-03" } });
    assert.equal(lr.status, 201, `leave request ${side}: ${await lr.clone().text()}`);
    made[`lr${side}`] = (await lr.json()).id;
    const run = await call("POST", "/api/payroll/runs", { as, company, body: { period: "2026-03" } });
    assert.equal(run.status, 201, `run ${side}`);
    made[`run${side}`] = (await run.json()).run?.id ?? tables.payroll_runs.find((r) => (r.company_id ?? "") === company).id;
    const att = await call("POST", "/api/attendance/mark", { as, company, body: { employeeIds: [empId], dates: ["2026-03-04"], status: "present" } });
    assert.equal(att.status, 200, `attendance ${side}: ${await att.clone().text()}`);
    const rule = await call("POST", "/api/tax-rules", { as, company, body: { name: `Rules ${side}`, effectiveFrom: "2020-01-01", taxMethod: "flat", flatRate: 10, contributions: [] } });
    assert.ok(rule.status < 300, `tax rule ${side}: ${await rule.clone().text()}`);
    made[`rule${side}`] = (await rule.json()).id;
    const ass = await call("POST", `/api/employees/${empId}/deductions`, { as, company, body: { deductionType: made[`ded${side}`], percentage: 3 } });
    assert.ok(ass.status < 300, `employee deduction ${side}: ${await ass.clone().text()}`);
    made[`empDed${side}`] = (await ass.json()).id;
  }
  tables.notifications.push(
    { id: "n-a", company_id: CA, user_id: ADMIN_A, kind: "run_locked", title: "Acme note", created_at: "2026-03-01T00:00:00Z" },
    { id: "n-b", company_id: CB, user_id: ADMIN_B, kind: "run_locked", title: "Sakura note", created_at: "2026-03-01T00:00:00Z" },
    { id: "n-ab", company_id: CB, user_id: BOTH, kind: "run_locked", title: "Sakura note for both", created_at: "2026-03-01T00:00:00Z" },
  );
  return made;
};

/* ---------------- choosing the company ---------------- */

test("no login at all: 401, before any company is looked at", async () => {
  assert.equal((await call("GET", "/api/employees", { company: CA })).status, 401);
});

test("a login with one company needs no header; with several the header is required (400 COMPANY_REQUIRED)", async () => {
  const single = await call("GET", "/api/employees", { as: ADMIN_A });
  assert.equal(single.status, 200);
  assert.deepEqual(rows(await json(single)).map((e) => e.id), [EA]);
  const multi = await call("GET", "/api/employees", { as: BOTH });
  assert.equal(multi.status, 400);
  assert.equal((await json(multi)).code, "COMPANY_REQUIRED");
});

test("a login without any company gets 403 NO_COMPANY", async () => {
  const res = await call("GET", "/api/employees", { as: NOBODY });
  assert.equal(res.status, 403);
  assert.equal((await json(res)).code, "NO_COMPANY");
});

test("a company the login does not belong to is refused with 403 COMPANY_FORBIDDEN, the same for real and made-up ids", async () => {
  for (const company of [CB, CC, "99999999-9999-4999-8999-999999999999", "not-a-uuid"]) {
    const res = await call("GET", "/api/employees", { as: ADMIN_A, company });
    assert.equal(res.status, 403, company);
    assert.equal((await json(res)).code, "COMPANY_FORBIDDEN", company);
  }
});

test("the header works for a login with several companies, and the role follows the company", async () => {
  const a = await json(await call("GET", "/api/auth/me", { as: BOTH, company: CA }));
  const b = await json(await call("GET", "/api/auth/me", { as: BOTH, company: CB }));
  assert.equal(a.user.role, "admin");
  assert.equal(b.user.role, "hr");
  assert.equal(a.user.company.currency, "USD");
  assert.equal(b.user.company.currency, "JPY");
  assert.deepEqual(a.user.companies.map((c) => c.id).sort(), [CA, CB].sort());
  assert.equal(a.user.permissions.manageUsers, true);
  assert.equal(b.user.permissions.manageUsers, false);
});

test("every company-scoped route refuses a company the login is not in (spoofed header)", async () => {
  const made = await seedBothSides();
  const routes = [
    ["GET", "/api/employees"], ["GET", `/api/employees/${EB}`], ["PUT", `/api/employees/${EB}`], ["DELETE", `/api/employees/${EB}`],
    ["GET", "/api/positions"], ["GET", "/api/deduction-types"], ["GET", "/api/leave/types"], ["GET", "/api/leave/requests"], ["GET", "/api/leave/balances"],
    ["GET", "/api/attendance?month=2026-03"], ["GET", "/api/payroll/runs"], ["GET", `/api/payroll/runs/${made.runB}`], ["GET", "/api/payroll/overview"],
    ["GET", "/api/tax-rules"], ["GET", "/api/audit-log"], ["GET", "/api/users"], ["GET", "/api/notifications"], ["GET", "/api/email/jobs"],
    ["GET", `/api/employees/${EB}/deductions`], ["GET", `/api/employees/${EB}/salary-history`], ["GET", `/api/employees/${EB}/portal-account`],
  ];
  for (const [m, p] of routes) {
    const res = await call(m, p, { as: ADMIN_A, company: CB, body: {} });
    assert.equal(res.status, 403, `${m} ${p} answered ${res.status}`);
    assert.equal((await json(res)).code, "COMPANY_FORBIDDEN", `${m} ${p}`);
  }
});

/* ---------------- one company never sees another's rows ---------------- */

test("list endpoints only return the active company's rows (both ways)", async () => {
  const made = await seedBothSides();
  const ids = async (p, as, company) => rows(await json(await call("GET", p, { as, company }))).map((r) => r.id);
  for (const [p, a, b] of [
    ["/api/employees", [EA], [EB, EB2]],
    ["/api/positions", [PA], [PB]],
    ["/api/deduction-types", [made.dedA], [made.dedB]],
    ["/api/leave/types", [made.ltA], [made.ltB]],
    ["/api/leave/requests", [made.lrA], [made.lrB]],
    ["/api/payroll/runs", [made.runA], [made.runB]],
    ["/api/tax-rules", [made.ruleA], [made.ruleB]],
  ]) {
    const gotA = await ids(p, ADMIN_A, CA);
    const gotB = await ids(p, ADMIN_B, CB);
    assert.deepEqual(gotA.filter((id) => a.includes(id)).sort(), [...a].sort(), `${p} (Acme sees its own)`);
    assert.deepEqual(gotB.filter((id) => b.includes(id)).sort(), [...b].sort(), `${p} (Sakura sees its own)`);
    assert.deepEqual(gotA.filter((id) => b.includes(id)), [], `${p} leaks Sakura rows into Acme`);
    assert.deepEqual(gotB.filter((id) => a.includes(id)), [], `${p} leaks Acme rows into Sakura`);
  }
});

test("by-id reads, edits and deletes of another company's rows look like missing rows (404) and change nothing", async () => {
  const made = await seedBothSides();
  const snapshot = JSON.stringify(tables);
  const asAcme = (m, p, body) => call(m, p, { as: ADMIN_A, company: CA, body });
  const attempts = [
    ["GET", `/api/employees/${EB}`], ["PUT", `/api/employees/${EB}`, { firstName: "Hacked" }], ["DELETE", `/api/employees/${EB}`],
    ["GET", `/api/employees/${EB}/deductions`], ["GET", `/api/employees/${EB}/salary-history`], ["GET", `/api/employees/${EB}/history`],
    ["PUT", `/api/positions/${PB}`, { title: "Hacked" }], ["DELETE", `/api/positions/${PB}`],
    ["PUT", `/api/deduction-types/${made.dedB}`, { name: "Hacked" }], ["DELETE", `/api/deduction-types/${made.dedB}`],
    ["PUT", `/api/leave/types/${made.ltB}`, { name: "Hacked" }], ["DELETE", `/api/leave/types/${made.ltB}`],
    ["POST", `/api/leave/requests/${made.lrB}/approve`, {}], ["POST", `/api/leave/requests/${made.lrB}/reject`, {}], ["DELETE", `/api/leave/requests/${made.lrB}`],
    ["GET", `/api/payroll/runs/${made.runB}`], ["GET", `/api/payroll/runs/${made.runB}/lines`], ["POST", `/api/payroll/runs/${made.runB}/lock`, {}],
    ["POST", `/api/payroll/runs/${made.runB}/recalculate`, {}], ["DELETE", `/api/payroll/runs/${made.runB}`],
    ["PUT", `/api/tax-rules/${made.ruleB}`, { name: "Hacked" }], ["DELETE", `/api/tax-rules/${made.ruleB}`],
    ["GET", `/api/payroll/${EB}?period=2026-03`],
  ];
  for (const [m, p, body] of attempts) {
    const res = await asAcme(m, p, body ?? {});
    const text = await res.text();
    // a list under another company's employee is simply empty (200 []), everything else looks like a missing row
    assert.ok([404, 400].includes(res.status) || (res.status === 200 && /\/(deductions|salary-history|history)$/.test(p) && rows(JSON.parse(text)).length === 0), `${m} ${p} answered ${res.status}`);
    assert.doesNotMatch(text, /Bayo|Sakura|Levy B|Study B/, `${m} ${p} leaked data`);
  }
  assert.equal(JSON.stringify(tables), snapshot, "nothing in the database changed");
});

test("employee-level data of the other company (deductions, attendance, salary history) never shows up", async () => {
  await seedBothSides();
  const att = await json(await call("GET", "/api/attendance?month=2026-03", { as: ADMIN_A, company: CA }));
  assert.doesNotMatch(JSON.stringify(att), new RegExp(EB));
  const sal = await json(await call("GET", `/api/employees/${EA}/salary-history`, { as: ADMIN_A, company: CA }));
  assert.ok(rows(sal).every((h) => h.employeeId === EA));
});

test("the audit log of a company only holds its own entries", async () => {
  await seedBothSides();
  const a = rows(await json(await call("GET", "/api/audit-log?pageSize=100", { as: ADMIN_A, company: CA })));
  const b = rows(await json(await call("GET", "/api/audit-log?pageSize=100", { as: ADMIN_B, company: CB })));
  assert.ok(a.length > 0 && b.length > 0);
  assert.ok(a.every((e) => !/Levy B|Study B|Rules B/.test(JSON.stringify(e))), "Acme's log has no Sakura entries");
  assert.ok(b.every((e) => !/Levy A|Study A|Rules A/.test(JSON.stringify(e))), "Sakura's log has no Acme entries");
  assert.ok(tables.audit_log.every((e) => e.company_id), "every audit row is stamped with its company");
  const meta = await call("GET", "/api/audit-log/export", { as: ADMIN_A, company: CA });
  assert.equal(meta.status, 200);
  assert.doesNotMatch(await meta.text(), /Levy B|Study B/);
});

test("notifications of the same login are separate per company", async () => {
  await seedBothSides();
  const inB = await json(await call("GET", "/api/notifications", { as: BOTH, company: CB }));
  const inA = await json(await call("GET", "/api/notifications", { as: BOTH, company: CA }));
  assert.deepEqual(rows(inB).map((n) => n.id), ["n-ab"]);
  assert.deepEqual(rows(inA).map((n) => n.id), []);
  const stolen = await call("POST", "/api/notifications/n-b/read", { as: BOTH, company: CB });
  assert.equal(stolen.status, 404, "somebody else's notification is not found");
});

test("the email log of a company only holds its own jobs", async () => {
  tables.email_jobs.push(
    { id: "j-a", company_id: CA, kind: "test", status: "sent", subject: "Acme mail", to_email: "x@a.com", attempts: 1, max_attempts: 3, created_at: "2026-03-01T00:00:00Z" },
    { id: "j-b", company_id: CB, kind: "test", status: "sent", subject: "Sakura mail", to_email: "x@b.com", attempts: 1, max_attempts: 3, created_at: "2026-03-01T00:00:00Z" },
  );
  const a = rows(await json(await call("GET", "/api/email/jobs", { as: ADMIN_A, company: CA }))).map((j) => j.id);
  assert.deepEqual(a, ["j-a"]);
  assert.equal((await call("GET", "/api/email/jobs/j-b", { as: ADMIN_A, company: CA })).status, 404);
});

/* ---------------- writes land in the right company ---------------- */

test("a created row is stamped with the active company, and a company_id in the body is ignored", async () => {
  const res = await call("POST", "/api/positions", { as: ADMIN_A, company: CA, body: { title: "Driver", companyId: CB, company_id: CB } });
  assert.equal(res.status, 201);
  const row = tables.positions.find((p) => p.title === "Driver");
  assert.equal(row.company_id, CA);
  // and an update cannot move it either
  await call("PUT", `/api/positions/${row.id}`, { as: ADMIN_A, company: CA, body: { title: "Driver 2", company_id: CB } });
  assert.equal(tables.positions.find((p) => p.id === row.id).company_id, CA);
});

test("the same employee number or position title can exist in two companies, but not twice in one", async () => {
  assert.equal((await call("POST", "/api/employees", { as: ADMIN_A, company: CA, body: { employeeNumber: "EMP-2", firstName: "Dup", lastName: "Check", baseSalary: 100, taxRate: 0 } })).status, 201, "EMP-2 is free in Acme (Sakura has one)");
  const again = await call("POST", "/api/employees", { as: ADMIN_B, company: CB, body: { employeeNumber: "EMP-2", firstName: "Dup", lastName: "Check", baseSalary: 100, taxRate: 0 } });
  assert.equal(again.status, 409, "EMP-2 is taken in Sakura");
});

test("references to another company's rows are refused (position, deduction type, employee, leave type)", async () => {
  const made = await seedBothSides();
  const badPosition = await call("POST", "/api/employees", { as: ADMIN_A, company: CA, body: { employeeNumber: "EMP-7", firstName: "X", lastName: "Y", position: PB, baseSalary: 100, taxRate: 0 } });
  assert.equal(badPosition.status, 400);
  assert.equal((await json(badPosition)).code, "NOT_IN_COMPANY");
  const badDed = await call("POST", `/api/employees/${EA}/deductions`, { as: ADMIN_A, company: CA, body: { deductionType: made.dedB, percentage: 1 } });
  assert.ok([400, 404].includes(badDed.status), `deduction type of another company: ${badDed.status}`);
  const badEmp = await call("POST", `/api/employees/${EB}/deductions`, { as: ADMIN_A, company: CA, body: { deductionType: made.dedA, percentage: 1 } });
  assert.equal(badEmp.status, 404);
  const badLeave = await call("POST", "/api/leave/requests", { as: ADMIN_A, company: CA, body: { employeeId: EA, leaveTypeId: made.ltB, startDate: "2026-04-01", endDate: "2026-04-02" } });
  assert.ok([400, 404].includes(badLeave.status), `leave type of another company: ${badLeave.status}`);
  const badLeaveEmp = await call("POST", "/api/leave/requests", { as: ADMIN_A, company: CA, body: { employeeId: EB, leaveTypeId: made.ltA, startDate: "2026-04-01", endDate: "2026-04-02" } });
  assert.ok([400, 404].includes(badLeaveEmp.status), `employee of another company: ${badLeaveEmp.status}`);
  const badMark = await call("POST", "/api/attendance/mark", { as: ADMIN_A, company: CA, body: { employeeIds: [EB], dates: ["2026-04-01"], status: "present" } });
  assert.ok([400, 404].includes(badMark.status), `attendance for another company's employee: ${badMark.status}`);
  assert.ok(!tables.attendance_records.some((r) => r.employee_id === EB && r.company_id === CA), "no cross-company attendance row");
});

test("the database triggers (mimicked by the fake) also refuse a cross-company row written around the API", async () => {
  const { rawSupabase } = await import("./config/db.js");
  const res = await rawSupabase.from("employees").update({ position_id: PB }).eq("id", EA);
  assert.ok(res.error, "the same-company trigger rejects it");
  assert.equal(tables.employees.find((e) => e.id === EA).position_id, PA);
});

test("the scoped client refuses to run outside a company", async () => {
  const { supabase, NoCompanyError } = await import("./config/db.js");
  assert.throws(() => supabase.from("employees"), NoCompanyError);
  assert.doesNotThrow(() => supabase.from("users"), "global tables need no company");
});

/* ---------------- roles, users, last admin ---------------- */

test("roles are per company: HR in Sakura cannot manage users there, while the same login is admin in Acme", async () => {
  assert.equal((await call("GET", "/api/users", { as: BOTH, company: CB })).status, 403);
  assert.equal((await call("GET", "/api/users", { as: BOTH, company: CA })).status, 200);
  assert.equal((await call("POST", "/api/tax-rules", { as: BOTH, company: CB, body: { name: "x", taxMethod: "flat", flatRate: 1 } })).status, 403);
  assert.equal((await call("POST", "/api/payroll/runs", { as: BOTH, company: CB, body: { period: "2026-05" } })).status, 201, "HR may prepare a draft in Sakura");
});

test("the users list only shows the company's own logins", async () => {
  const a = rows(await json(await call("GET", "/api/users", { as: ADMIN_A, company: CA }))).map((u) => u.email);
  assert.ok(a.includes("hr-a@example.com") && a.includes("admin-a@example.com"));
  assert.ok(!a.includes("admin-b@example.com") && !a.includes("viewer-b@example.com"));
});

test("a user from another company cannot be edited or have their password reset (404)", async () => {
  for (const [m, p, body] of [["PUT", `/api/users/${VIEWER_B}`, { role: "admin" }], ["POST", `/api/users/${VIEWER_B}/reset-password`, {}], ["POST", `/api/users/${VIEWER_B}/disable-2fa`, {}]]) {
    const res = await call(m, p, { as: ADMIN_A, company: CA, body });
    assert.equal(res.status, 404, `${m} ${p}`);
  }
  assert.equal(tables.roles.find((r) => r.user_id === VIEWER_B).role, "viewer");
});

test("last admin is counted per company: Acme's admins do not make Sakura's only admin removable", async () => {
  const { runWithCompany } = await import("./config/companyContext.js");
  const { default: StaffAccount } = await import("./models/StaffAccount.model.js");
  const count = (id) => runWithCompany(id, () => StaffAccount.countActiveAdmins());
  assert.equal(await count(CA), 2, "ADMIN_A and BOTH");
  assert.equal(await count(CB), 1, "only ADMIN_B");
  // an Acme admin cannot touch Sakura's admin at all, and nobody can demote or deactivate themselves
  assert.equal((await call("PUT", `/api/users/${ADMIN_B}`, { as: BOTH, company: CA, body: { role: "hr" } })).status, 404);
  const own = await call("PUT", `/api/users/${ADMIN_B}`, { as: ADMIN_B, company: CB, body: { role: "hr" } });
  assert.equal(own.status, 409);
  assert.equal((await json(own)).code, "SELF_CHANGE");
  assert.equal(tables.roles.find((r) => r.user_id === ADMIN_B).role, "admin");
  // deactivating an admin in Acme changes Acme's count only
  assert.equal((await call("PUT", `/api/users/${BOTH}`, { as: ADMIN_A, company: CA, body: { isActive: false } })).status, 200);
  assert.equal(await count(CA), 1);
  assert.equal(await count(CB), 1);
  // Acme's last admin cannot be removed by anyone who could still act: ADMIN_A is the only admin left
  const { default: Role } = await import("./models/Role.model.js");
  assert.equal(await runWithCompany(CA, () => Role.isAdmin(ADMIN_A)), true);
});

test("inviting a login that already exists adds a membership to this company only", async () => {
  const res = await call("POST", "/api/users", { as: ADMIN_B, company: CB, body: { fullName: "Hana", email: "hr-a@example.com", role: "viewer" } });
  assert.equal(res.status, 201, await res.clone().text());
  const mine = tables.roles.filter((r) => r.user_id === HR_A);
  assert.deepEqual(mine.map((r) => `${r.company_id}:${r.role}`).sort(), [`${CA}:hr`, `${CB}:viewer`].sort());
  const second = await call("POST", "/api/users", { as: ADMIN_B, company: CB, body: { fullName: "Hana", email: "hr-a@example.com", role: "viewer" } });
  assert.equal(second.status, 409, "already a member");
});

test("deactivating a login in one company leaves their access to the other untouched", async () => {
  const off = await call("PUT", `/api/users/${BOTH}`, { as: ADMIN_B, company: CB, body: { isActive: false } });
  assert.equal(off.status, 200, await off.clone().text());
  assert.equal((await call("GET", "/api/employees", { as: BOTH, company: CB })).status, 403, "disabled in Sakura");
  assert.equal((await call("GET", "/api/employees", { as: BOTH, company: CA })).status, 200, "still fine in Acme");
});

/* ---------------- employee portal ---------------- */

test("an employee portal login stays tied to its company", async () => {
  const mine = await call("GET", "/api/me", { as: EMP_A, company: CA });
  assert.equal(mine.status, 200);
  assert.equal((await call("GET", "/api/me", { as: EMP_A, company: CB })).status, 403);
  assert.equal((await call("GET", "/api/employees", { as: EMP_A, company: CA })).status, 403, "still no staff access");
});

test("a portal login cannot be created for another company's employee", async () => {
  const res = await call("POST", `/api/employees/${EB}/portal-account`, { as: ADMIN_A, company: CA, body: { email: "new@example.com" } });
  assert.equal(res.status, 404);
  assert.equal(tables.employee_accounts.length, 1);
});

/* ---------------- companies API ---------------- */

test("GET /api/companies lists only the companies of the login, with the role there", async () => {
  const res = await json(await call("GET", "/api/companies", { as: BOTH }));
  assert.deepEqual(res.companies.map((c) => [c.name, c.role]).sort(), [["Acme", "admin"], ["Sakura", "hr"]]);
  const one = await json(await call("GET", "/api/companies", { as: ADMIN_A }));
  assert.deepEqual(one.companies.map((c) => c.name), ["Acme"]);
});

test("GET and PUT /api/companies/:id only work for members; PUT needs an administrator there", async () => {
  assert.equal((await call("GET", `/api/companies/${CB}`, { as: ADMIN_A })).status, 403);
  assert.equal((await call("PUT", `/api/companies/${CB}`, { as: ADMIN_A, body: { name: "Hacked" } })).status, 403);
  assert.equal((await call("PUT", `/api/companies/${CB}`, { as: BOTH, body: { name: "Hacked" } })).status, 403, "HR in Sakura cannot edit it");
  const ok = await call("PUT", `/api/companies/${CA}`, { as: BOTH, body: { name: "Acme Inc" } });
  assert.equal(ok.status, 200);
  assert.equal(tables.companies.find((c) => c.id === CA).name, "Acme Inc");
  assert.equal(tables.companies.find((c) => c.id === CB).name, "Sakura");
});

test("creating a company: administrators only, the creator becomes its admin, validated currency", async () => {
  assert.equal((await call("POST", "/api/companies", { as: HR_A, body: { name: "HR Co", currency: "USD" } })).status, 403);
  assert.equal((await call("POST", "/api/companies", { as: VIEWER_B, body: { name: "View Co", currency: "USD" } })).status, 403);
  assert.equal((await call("POST", "/api/companies", { as: ADMIN_A, body: { name: "Bad", currency: "ZZZ" } })).status, 400);
  assert.equal((await call("POST", "/api/companies", { as: ADMIN_A, body: { name: "Bad", currency: "USD", locale: "xx-@@" } })).status, 400);
  assert.equal((await call("POST", "/api/companies", { as: ADMIN_A, body: { name: "No currency" } })).status, 400);
  const res = await call("POST", "/api/companies", { as: ADMIN_A, body: { name: "Lagos Ltd", currency: "ngn", locale: "en-NG" } });
  assert.equal(res.status, 201, await res.clone().text());
  const { company } = await json(res);
  assert.equal(company.currency, "NGN");
  assert.equal(company.role, "admin");
  assert.ok(tables.roles.some((r) => r.user_id === ADMIN_A && r.company_id === company.id && r.role === "admin"));
  // the new company starts empty and the old one is untouched
  const me = await json(await call("GET", "/api/auth/me", { as: ADMIN_A, company: company.id }));
  assert.equal(me.user.companies.length, 2);
  assert.deepEqual(rows(await json(await call("GET", "/api/employees", { as: ADMIN_A, company: company.id }))), []);
  assert.equal(rows(await json(await call("GET", "/api/employees", { as: ADMIN_A, company: CA }))).length, 1);
});

test("the currency of a company can be changed only while it has no payroll runs, and the salaries must fit", async () => {
  const noRun = await call("PUT", `/api/companies/${CB}`, { as: ADMIN_B, body: { currency: "USD" } });
  assert.equal(noRun.status, 200, "no runs yet: allowed");
  tables.employees.find((e) => e.id === EB).base_salary = 100.5;
  const frac = await call("PUT", `/api/companies/${CB}`, { as: ADMIN_B, body: { currency: "JPY" } });
  assert.equal(frac.status, 409);
  assert.equal((await json(frac)).code, "SALARY_DECIMALS");
  tables.employees.find((e) => e.id === EB).base_salary = 100;
  await call("PUT", `/api/companies/${CB}`, { as: ADMIN_B, body: { currency: "JPY" } });
  assert.equal((await call("POST", "/api/payroll/runs", { as: ADMIN_B, company: CB, body: { period: "2026-03" } })).status, 201);
  const locked = await call("PUT", `/api/companies/${CB}`, { as: ADMIN_B, body: { currency: "EUR" } });
  assert.equal(locked.status, 409);
  assert.equal((await json(locked)).code, "CURRENCY_LOCKED");
});

/* ---------------- currency ---------------- */

test("each company validates money with its own decimals (JPY has none, USD has two)", async () => {
  const jpy = await call("POST", "/api/employees", { as: ADMIN_B, company: CB, body: { employeeNumber: "J-1", firstName: "Yen", lastName: "Salary", baseSalary: 1000.5, taxRate: 0 } });
  assert.equal(jpy.status, 400, await jpy.clone().text());
  assert.equal((await call("POST", "/api/employees", { as: ADMIN_B, company: CB, body: { employeeNumber: "J-2", firstName: "Yen", lastName: "Whole", baseSalary: 1000, taxRate: 0 } })).status, 201);
  assert.equal((await call("POST", "/api/employees", { as: ADMIN_A, company: CA, body: { employeeNumber: "U-1", firstName: "Dollar", lastName: "Cents", baseSalary: 1000.5, taxRate: 0 } })).status, 201);
  const tooPrecise = await call("POST", "/api/employees", { as: ADMIN_A, company: CA, body: { employeeNumber: "U-2", firstName: "Dollar", lastName: "Mills", baseSalary: 1000.555, taxRate: 0 } });
  assert.equal(tooPrecise.status, 400);
});

test("a JPY payroll run is whole yen and remembers its currency; a USD run keeps cents", async () => {
  const b = await call("POST", "/api/payroll/runs", { as: ADMIN_B, company: CB, body: { period: "2026-03" } });
  assert.equal(b.status, 201);
  const a = await call("POST", "/api/payroll/runs", { as: ADMIN_A, company: CA, body: { period: "2026-03" } });
  assert.equal(a.status, 201);
  const rowB = tables.payroll_runs.find((r) => r.company_id === CB);
  const rowA = tables.payroll_runs.find((r) => r.company_id === CA);
  assert.equal(rowB.currency, "JPY");
  assert.equal(rowA.currency, "USD");
  const linesB = tables.payroll_run_lines.filter((l) => l.run_id === rowB.id);
  assert.ok(linesB.length === 2);
  for (const l of linesB) for (const k of ["gross", "tax", "total_deductions", "net", "daily_rate"]) assert.equal(Number.isInteger(Number(l[k])), true, `${k} must be whole yen, got ${l[k]}`);
  const list = rows(await json(await call("GET", "/api/payroll/runs", { as: ADMIN_B, company: CB })));
  assert.equal(list[0].currency, "JPY");
});

test("locking a run saves the exchange rates in force on it; later rate changes never touch it", async () => {
  const put = await call("PUT", `/api/companies/${CB}/exchange-rates`, { as: ADMIN_B, body: { rates: [{ currency: "USD", rate: 0.0067 }, { currency: "NGN", rate: 10.3 }] } });
  assert.equal(put.status, 200, await put.clone().text());
  const run = await json(await call("POST", "/api/payroll/runs", { as: ADMIN_B, company: CB, body: { period: "2026-03" } }));
  const id = run.run?.id ?? tables.payroll_runs[0].id;
  const lock = await call("POST", `/api/payroll/runs/${id}/lock`, { as: ADMIN_B, company: CB });
  assert.equal(lock.status, 200, await lock.clone().text());
  assert.deepEqual(tables.payroll_runs.find((r) => r.id === id).fx_rates, { USD: 0.0067, NGN: 10.3 });
  await call("PUT", `/api/companies/${CB}/exchange-rates`, { as: ADMIN_B, body: { rates: [{ currency: "USD", rate: 0.01 }] } });
  assert.deepEqual(tables.payroll_runs.find((r) => r.id === id).fx_rates, { USD: 0.0067, NGN: 10.3 }, "the locked run keeps its own rates");
});

test("exchange rates are per company and validated", async () => {
  const bad = [[{ currency: "JPY", rate: 1 }], [{ currency: "USD", rate: 0 }], [{ currency: "USD", rate: -2 }], [{ currency: "ZZZ", rate: 1 }], [{ currency: "USD", rate: 1 }, { currency: "usd", rate: 2 }]];
  for (const rates of bad) assert.equal((await call("PUT", `/api/companies/${CB}/exchange-rates`, { as: ADMIN_B, body: { rates } })).status, 400, JSON.stringify(rates));
  assert.equal((await call("PUT", `/api/companies/${CB}/exchange-rates`, { as: ADMIN_B, body: { rates: [{ currency: "USD", rate: 0.0067 }] } })).status, 200);
  assert.equal((await call("PUT", `/api/companies/${CB}/exchange-rates`, { as: BOTH, body: { rates: [{ currency: "USD", rate: 1 }] } })).status, 403, "HR cannot");
  assert.equal((await call("GET", `/api/companies/${CB}/exchange-rates`, { as: BOTH })).status, 200, "HR can read");
  assert.equal((await call("GET", `/api/companies/${CB}/exchange-rates`, { as: ADMIN_A })).status, 403, "another company cannot");
  assert.deepEqual(rows((await json(await call("GET", `/api/companies/${CA}/exchange-rates`, { as: ADMIN_A }))).rates), [], "Acme has none");
});

test("the all-companies overview converts with saved rates, and only lists the login's companies", async () => {
  await call("PUT", `/api/companies/${CB}/exchange-rates`, { as: BOTH, body: { rates: [{ currency: "USD", rate: 0.01 }] } }).catch(() => null);
  tables.company_exchange_rates.push({ id: "x1", company_id: CB, currency: "USD", rate: 0.01, updated_at: "2026-03-01T00:00:00Z", updated_by: null });
  await call("POST", "/api/payroll/runs", { as: ADMIN_A, company: CA, body: { period: "2026-03" } });
  await call("POST", "/api/payroll/runs", { as: BOTH, company: CB, body: { period: "2026-03" } });
  const res = await json(await call("GET", "/api/companies/overview?currency=USD&period=2026-03", { as: BOTH }));
  assert.equal(res.currency, "USD");
  assert.deepEqual(res.companies.map((c) => c.name).sort(), ["Acme", "Sakura"]);
  const sakura = res.companies.find((c) => c.name === "Sakura");
  assert.equal(sakura.rate, 0.01);
  assert.equal(sakura.converted.gross, Math.round(sakura.run.totals.gross * 0.01 * 100) / 100);
  const solo = await json(await call("GET", "/api/companies/overview?currency=USD&period=2026-03", { as: ADMIN_A }));
  assert.deepEqual(solo.companies.map((c) => c.name), ["Acme"], "Acme's admin does not see Sakura");
  assert.equal((await call("GET", "/api/companies/overview?currency=NOPE", { as: BOTH })).status, 400);
  assert.equal((await call("GET", "/api/companies/overview", { as: NOBODY })).status, 403);
});

test("GET /api/companies/currencies lists ISO codes with their decimals", async () => {
  const { currencies } = await json(await call("GET", "/api/companies/currencies", { as: ADMIN_A }));
  const dec = Object.fromEntries(currencies.map((c) => [c.code, c.decimals]));
  assert.equal(dec.JPY, 0);
  assert.equal(dec.USD, 2);
  assert.equal(dec.NGN, 2);
  assert.equal(dec.KWD, 3);
});
