// API tests for payroll runs: creation, duplicate prevention, locking, immutability, roles.
// Supabase is replaced by an in-memory fake (testSupport/fakeSupabase.js).
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import { installFakeSupabase } from "./testSupport/fakeSupabase.js";

process.env.NODE_ENV = "test";
process.env.SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "sb_secret_test";
process.env.JWT_SECRET = "test-secret";

const ADMIN = "22222222-2222-2222-2222-222222222222";
const VIEWER = "11111111-1111-1111-1111-111111111111";
const E1 = "eeeeeeee-0000-0000-0000-000000000001";
const E2 = "eeeeeeee-0000-0000-0000-000000000002";
const E3 = "eeeeeeee-0000-0000-0000-000000000003";
const MISSING = "99999999-9999-9999-9999-999999999999";

const now = new Date();
const thisMonth = now.toISOString().slice(0, 7);
const prev = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 15)).toISOString().slice(0, 7);
const future = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 2, 15)).toISOString().slice(0, 7);

const POSITION = { id: "aaaaaaaa-0000-0000-0000-000000000001", title: "Cashier", department: "Retail" };
const employee = (id, number, o) => ({
  id, employee_number: number, first_name: "Ada", last_name: number, position_id: POSITION.id, position: POSITION,
  hire_date: "2020-01-01T00:00:00Z", is_active: true, base_salary: 1000, tax_rate: 10,
  created_at: "2020-01-01T00:00:00Z", ...o,
});

const tables = {};
const reset = () => {
  for (const k of Object.keys(tables)) delete tables[k];
  Object.assign(tables, {
    roles: [
      { id: "r1", user_id: ADMIN, role: "admin" },
      { id: "r2", user_id: VIEWER, role: "viewer" },
    ],
    users: [{ id: ADMIN, email: "boss@example.com" }],
    employees: [
      employee(E1, "EMP-1", {}),
      employee(E2, "EMP-2", { base_salary: 3000 }),
      employee(E3, "EMP-3", { is_active: false }),
    ],
    employee_deductions: [
      {
        id: "d1", employee_id: E1, deduction_type_id: "t1", percentage: 5, start_date: "2020-01-01T00:00:00Z",
        end_date: null, is_active: true, created_at: "2020-01-01T00:00:00Z", deduction_type: { id: "t1", name: "Pension" },
      },
    ],
    salary_history: [],
    payroll_runs: [],
    payroll_run_lines: [],
  });
};

let fake, server, base;
before(async () => {
  reset();
  fake = installFakeSupabase(tables, { unique: { payroll_runs: [["period"]] } });
  const { default: app } = await import("./app.js");
  await new Promise((r) => (server = app.listen(0, r)));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  fake.restore();
  server.close();
});

const cookie = (id) => `token=${jwt.sign({ id }, process.env.JWT_SECRET)}`;
const call = (method, path, { as, body } = {}) =>
  fetch(base + path, {
    method,
    headers: { "Content-Type": "application/json", ...(as ? { Cookie: cookie(as) } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
const createRun = async (period = thisMonth, as = ADMIN) => call("POST", "/api/payroll/runs", { as, body: { period } });

test("logged out: every payroll-run route answers 401", async () => {
  reset();
  for (const [m, p] of [
    ["GET", "/api/payroll/runs"],
    ["POST", "/api/payroll/runs"],
    ["GET", `/api/payroll/runs/${MISSING}`],
    ["POST", `/api/payroll/runs/${MISSING}/recalculate`],
    ["POST", `/api/payroll/runs/${MISSING}/lock`],
    ["DELETE", `/api/payroll/runs/${MISSING}`],
  ]) {
    const res = await call(m, p, { body: m === "POST" ? {} : undefined });
    assert.equal(res.status, 401, `${m} ${p}`);
  }
});

test("viewer (read-only demo) can list runs but not create, recalculate, lock or delete", async () => {
  reset();
  const made = await (await createRun()).json();
  assert.equal((await call("GET", "/api/payroll/runs", { as: VIEWER })).status, 200);
  assert.equal((await call("GET", `/api/payroll/runs/${made.id}`, { as: VIEWER })).status, 200);
  for (const [m, p] of [
    ["POST", "/api/payroll/runs"],
    ["POST", `/api/payroll/runs/${made.id}/recalculate`],
    ["POST", `/api/payroll/runs/${made.id}/lock`],
    ["DELETE", `/api/payroll/runs/${made.id}`],
  ]) {
    const res = await call(m, p, { as: VIEWER, body: m === "POST" ? { period: prev } : undefined });
    assert.equal(res.status, 403, `${m} ${p}`);
    assert.equal((await res.json()).code, "DEMO_READ_ONLY");
  }
  assert.equal(tables.payroll_runs.length, 1);
  assert.equal(tables.payroll_runs[0].status, "draft"); // the viewer changed nothing
});

test("admin creates a draft run that snapshots every active employee", async () => {
  reset();
  const res = await createRun();
  assert.equal(res.status, 201);
  const run = await res.json();
  assert.equal(run.status, "draft");
  assert.equal(run.period, thisMonth);
  assert.equal(run.employeeCount, 2);
  assert.equal(run.skippedInactive, 1);
  assert.deepEqual(run.totals, { gross: 4000, tax: 400, totalDeductions: 50, net: 3550, attendanceDeduction: 0, employer: 0 });
  assert.equal(run.createdBy, "boss@example.com");
  assert.equal(run.lines.length, 2);
  const l1 = run.lines.find((l) => l.employeeNumber === "EMP-1");
  assert.equal(l1.employeeName, "Ada EMP-1");
  assert.equal(l1.positionTitle, "Cashier");
  assert.deepEqual(l1.deductions, [{ name: "Pension", kind: "deduction", percentage: 5, amount: 50 }]);
  assert.equal(l1.net, 850);
});

test("bad, missing and future periods are rejected with 400", async () => {
  reset();
  for (const period of [undefined, "2026-13", "26-01", "abc", future]) {
    const res = await call("POST", "/api/payroll/runs", { as: ADMIN, body: period === undefined ? {} : { period } });
    assert.equal(res.status, 400, String(period));
  }
  assert.equal(tables.payroll_runs.length, 0);
});

test("a second run for the same month is refused (409), draft or locked", async () => {
  reset();
  const first = await (await createRun()).json();
  const again = await createRun();
  assert.equal(again.status, 409);
  const out = await again.json();
  assert.equal(out.code, "RUN_EXISTS");
  assert.equal(out.runId, first.id);

  await call("POST", `/api/payroll/runs/${first.id}/lock`, { as: ADMIN });
  assert.equal((await createRun()).status, 409);
  assert.equal(tables.payroll_runs.length, 1);
});

test("no active employees -> 400 and nothing is saved", async () => {
  reset();
  tables.employees.forEach((e) => (e.is_active = false));
  const res = await createRun();
  assert.equal(res.status, 400);
  assert.equal(tables.payroll_runs.length, 0);
});

test("employees hired after the month are left out of that month's run", async () => {
  reset();
  tables.employees[1].hire_date = new Date(Date.UTC(now.getUTCFullYear() + 1, 0, 1)).toISOString();
  const run = await (await createRun()).json();
  assert.equal(run.employeeCount, 1);
  assert.equal(run.skippedNotHired, 1);
});

test("a draft can be recalculated with fresh data, then deleted, then run again", async () => {
  reset();
  const run = await (await createRun()).json();
  tables.employees[0].base_salary = 2000;
  const re = await call("POST", `/api/payroll/runs/${run.id}/recalculate`, { as: ADMIN });
  assert.equal(re.status, 200);
  const out = await re.json();
  assert.equal(out.totals.gross, 5000);
  assert.equal(out.lines.length, 2);
  assert.equal(tables.payroll_run_lines.length, 2); // old lines replaced, not duplicated

  assert.equal((await call("DELETE", `/api/payroll/runs/${run.id}`, { as: ADMIN })).status, 200);
  assert.equal(tables.payroll_runs.length, 0);
  assert.equal(tables.payroll_run_lines.length, 0);
  assert.equal((await createRun()).status, 201);
});

test("locking: draft -> locked once, records who and when", async () => {
  reset();
  const run = await (await createRun()).json();
  const res = await call("POST", `/api/payroll/runs/${run.id}/lock`, { as: ADMIN });
  assert.equal(res.status, 200);
  const locked = await res.json();
  assert.equal(locked.status, "locked");
  assert.ok(locked.lockedAt);
  assert.equal(locked.lockedBy, "boss@example.com");

  const second = await call("POST", `/api/payroll/runs/${run.id}/lock`, { as: ADMIN });
  assert.equal(second.status, 409);
  assert.equal((await call("POST", `/api/payroll/runs/${MISSING}/lock`, { as: ADMIN })).status, 404);
  assert.equal((await call("POST", `/api/payroll/runs/not-a-uuid/lock`, { as: ADMIN })).status, 404);
});

test("a locked run cannot be recalculated or deleted (409), and its figures stay put", async () => {
  reset();
  const run = await (await createRun()).json();
  await call("POST", `/api/payroll/runs/${run.id}/lock`, { as: ADMIN });
  tables.employees[0].base_salary = 9999;

  assert.equal((await call("POST", `/api/payroll/runs/${run.id}/recalculate`, { as: ADMIN })).status, 409);
  const del = await call("DELETE", `/api/payroll/runs/${run.id}`, { as: ADMIN });
  assert.equal(del.status, 409);
  assert.equal((await del.json()).code, "RUN_LOCKED");

  const after = await (await call("GET", `/api/payroll/runs/${run.id}`, { as: ADMIN })).json();
  assert.deepEqual(after.totals, { gross: 4000, tax: 400, totalDeductions: 50, net: 3550, attendanceDeduction: 0, employer: 0 });
  assert.equal(after.lines.length, 2);
});

test("the database layer also refuses to change a locked run (defence in depth)", async () => {
  reset();
  const run = await (await createRun()).json();
  await call("POST", `/api/payroll/runs/${run.id}/lock`, { as: ADMIN });
  const { default: PayrollRun } = await import("./models/PayrollRun.model.js");
  // The model refuses too (returns null for a non-draft), and a raw write to the database is rejected by the trigger.
  const { runWithCompany } = await import("./config/companyContext.js");
  const { DEFAULT_COMPANY_ID } = await import("./testSupport/fakeSupabase.js");
  assert.equal(await runWithCompany(DEFAULT_COMPANY_ID, () => PayrollRun.recalculate(run.id, { snapshot: { lines: [], totals: {} }, monthsPerYear: 13 })), null);
  const patch = await fetch("https://test.supabase.co/rest/v1/payroll_run_lines?run_id=eq." + run.id, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ net: 1 }),
  });
  assert.equal(patch.status, 400);
  assert.equal((await patch.json()).code, "P0001");
});

test("payslips for a locked month come from the snapshot and never change", async () => {
  reset();
  const run = await (await createRun(thisMonth)).json();
  await call("POST", `/api/payroll/runs/${run.id}/lock`, { as: ADMIN });

  const before = await (await call("GET", `/api/payroll/${E1}?period=${thisMonth}`, { as: ADMIN })).json();
  assert.equal(before.source, "locked");
  assert.equal(before.monthly.gross, 1000);
  assert.equal(before.monthly.net, 850);
  assert.equal(before.snapshot.employeeName, "Ada EMP-1");
  assert.equal(before.snapshot.positionTitle, "Cashier");
  assert.equal(before.yearly.gross, 13000);

  // Edit everything afterwards: salary, tax rate, name, position, deductions
  Object.assign(tables.employees[0], { base_salary: 5000, tax_rate: 30, first_name: "Changed", position: { ...POSITION, title: "Manager" } });
  tables.employee_deductions[0].percentage = 50;
  tables.employee_deductions.push({
    id: "d2", employee_id: E1, deduction_type_id: "t2", percentage: 10, start_date: "2020-01-01T00:00:00Z", end_date: null,
    is_active: true, created_at: "2021-01-01T00:00:00Z", deduction_type: { id: "t2", name: "Loan" },
  });

  const afterEdit = await (await call("GET", `/api/payroll/${E1}?period=${thisMonth}`, { as: ADMIN })).json();
  assert.deepEqual(afterEdit, before);

  // The same data for a month with no run is a live preview and does move
  const live = await (await call("GET", `/api/payroll/${E1}?period=${prev}`, { as: ADMIN })).json();
  assert.equal(live.source, "live");
  assert.equal(live.monthly.gross, 5000);

  // Deleting the employee later does not remove the stored payslip either
  tables.employees.splice(0, 1);
  const gone = await call("GET", `/api/payroll/${E1}?period=${thisMonth}`, { as: ADMIN });
  assert.equal(gone.status, 200);
  assert.equal((await gone.json()).monthly.net, 850);
});

test("the payroll summary for a locked month also comes from the run", async () => {
  reset();
  const run = await (await createRun(thisMonth)).json();
  await call("POST", `/api/payroll/runs/${run.id}/lock`, { as: ADMIN });
  tables.employees[1].base_salary = 9000;
  const sum = await (await call("GET", `/api/payroll?period=${thisMonth}`, { as: VIEWER })).json();
  assert.equal(sum.source, "locked");
  assert.equal(sum.totals.gross, 4000);
  assert.equal(sum.totals.yearlyNet, 3550 * 13);
  assert.equal(sum.rows.length, 2);
  const live = await (await call("GET", `/api/payroll?period=${prev}`, { as: VIEWER })).json();
  assert.equal(live.source, "live");
  assert.equal(live.totals.gross, 10000);
});

test("bulk payslips: locked month from the snapshot, other months live; viewer allowed; bad period 400", async () => {
  reset();
  assert.equal((await call("GET", `/api/payroll/payslips?period=${thisMonth}`)).status, 401);
  // no run at all -> live preview, nothing is saved
  const live = await (await call("GET", `/api/payroll/payslips?period=${thisMonth}`, { as: VIEWER })).json();
  assert.equal(live.source, "live");
  assert.equal(live.lines.length, 2);
  assert.equal(live.run.status, "draft");
  assert.equal(tables.payroll_runs.length, 0);

  const run = await (await createRun(thisMonth)).json();
  await call("POST", `/api/payroll/runs/${run.id}/lock`, { as: ADMIN });
  tables.employees[0].base_salary = 7777;
  const locked = await (await call("GET", `/api/payroll/payslips?period=${thisMonth}`, { as: VIEWER })).json();
  assert.equal(locked.source, "locked");
  assert.equal(locked.run.status, "locked");
  assert.equal(locked.lines.find((l) => l.employeeNumber === "EMP-1").gross, 1000);

  for (const bad of ["", "2026-13", "x", future]) {
    assert.equal((await call("GET", `/api/payroll/payslips?period=${bad}`, { as: ADMIN })).status, 400, bad);
  }
});

test("a draft run does not freeze payslips: that month is still a live preview", async () => {
  reset();
  await createRun(thisMonth);
  tables.employees[0].base_salary = 2000;
  const p = await (await call("GET", `/api/payroll/${E1}?period=${thisMonth}`, { as: ADMIN })).json();
  assert.equal(p.source, "live");
  assert.equal(p.monthly.gross, 2000);
});

test("run list is newest month first and the dashboard overview uses locked figures", async () => {
  reset();
  const a = await (await createRun(prev)).json();
  await createRun(thisMonth);
  const list = await (await call("GET", "/api/payroll/runs", { as: VIEWER })).json();
  assert.deepEqual(list.map((r) => r.period), [thisMonth, prev]);
  assert.equal(list[0].lines, undefined); // the list carries totals only

  await call("POST", `/api/payroll/runs/${a.id}/lock`, { as: ADMIN });
  tables.employees[0].base_salary = 5000; // live data moves, the locked month must not
  const ov = await (await call("GET", "/api/payroll/overview", { as: VIEWER })).json();
  const byPeriod = Object.fromEntries(ov.months.map((m) => [m.period, m]));
  assert.equal(byPeriod[prev].locked, true);
  assert.equal(byPeriod[prev].gross, 4000);
  assert.equal(byPeriod[thisMonth].locked, false);
  assert.equal(byPeriod[thisMonth].gross, 8000);
});

test("unknown run id -> 404", async () => {
  reset();
  assert.equal((await call("GET", `/api/payroll/runs/${MISSING}`, { as: ADMIN })).status, 404);
  assert.equal((await call("GET", "/api/payroll/runs/nope", { as: ADMIN })).status, 404);
  assert.equal((await call("DELETE", `/api/payroll/runs/${MISSING}`, { as: ADMIN })).status, 404);
});
