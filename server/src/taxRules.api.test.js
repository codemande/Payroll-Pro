// API tests for tax rule sets: roles, validation, presets, preview, and that locked payroll keeps its own copy of the rules.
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
const MISSING = "99999999-9999-9999-9999-999999999999";
const POSITION = { id: "aaaaaaaa-0000-0000-0000-000000000001", title: "Cashier", department: "Retail" };

const now = new Date();
const thisMonth = now.toISOString().slice(0, 7);
const prev = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 15)).toISOString().slice(0, 7);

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
      {
        id: E1, employee_number: "EMP-1", first_name: "Ada", last_name: "One", position_id: POSITION.id, position: POSITION,
        hire_date: "2020-01-01T00:00:00Z", is_active: true, base_salary: 2000, tax_rate: 10, created_at: "2020-01-01T00:00:00Z",
      },
    ],
    employee_deductions: [],
    salary_history: [],
    payroll_runs: [],
    payroll_run_lines: [],
    tax_rule_sets: [],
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

const FLAT = {
  name: "Flat 20%",
  effectiveFrom: "2020-01-01",
  taxMethod: "flat",
  flatRate: 20,
  contributions: [{ name: "Pension", type: "percentage", employeeValue: 10, employerValue: 10, reducesTaxableIncome: true }],
};

test("logged out: every tax-rule route answers 401", async () => {
  for (const [m, p] of [["GET", "/api/tax-rules"], ["GET", "/api/tax-rules/presets"], ["POST", "/api/tax-rules"], ["PUT", `/api/tax-rules/${MISSING}`], ["DELETE", `/api/tax-rules/${MISSING}`], ["POST", "/api/tax-rules/preview"]]) {
    assert.equal((await call(m, p)).status, 401, `${m} ${p}`);
  }
});

test("viewer can read rules but every write is DEMO_READ_ONLY", async () => {
  reset();
  assert.equal((await call("GET", "/api/tax-rules", { as: VIEWER })).status, 200);
  assert.equal((await call("GET", "/api/tax-rules/presets", { as: VIEWER })).status, 200);
  for (const [m, p] of [["POST", "/api/tax-rules"], ["POST", "/api/tax-rules/from-preset"], ["PUT", `/api/tax-rules/${MISSING}`], ["DELETE", `/api/tax-rules/${MISSING}`]]) {
    const res = await call(m, p, { as: VIEWER, body: FLAT });
    assert.equal(res.status, 403, `${m} ${p}`);
    assert.equal((await res.json()).code, "DEMO_READ_ONLY");
  }
  assert.equal(tables.tax_rule_sets.length, 0);
});

test("admin creates, lists, updates and deletes a rule set", async () => {
  reset();
  const created = await call("POST", "/api/tax-rules", { as: ADMIN, body: FLAT });
  assert.equal(created.status, 201);
  const rs = await created.json();
  assert.equal(rs.taxMethod, "flat");
  assert.equal(rs.contributions[0].name, "Pension");

  const list = await (await call("GET", "/api/tax-rules", { as: ADMIN })).json();
  assert.equal(list.ruleSets.length, 1);
  assert.equal(list.currentId, rs.id);
  assert.equal(list.ruleSets[0].inEffect, true);

  const upd = await call("PUT", `/api/tax-rules/${rs.id}`, { as: ADMIN, body: { flatRate: 25 } });
  assert.equal(upd.status, 200);
  assert.equal((await upd.json()).flatRate, 25);

  assert.equal((await call("PUT", `/api/tax-rules/${MISSING}`, { as: ADMIN, body: { flatRate: 5 } })).status, 404);
  assert.equal((await call("DELETE", `/api/tax-rules/${rs.id}`, { as: ADMIN })).status, 200);
  assert.equal((await call("DELETE", `/api/tax-rules/${rs.id}`, { as: ADMIN })).status, 404);
  assert.equal((await call("DELETE", `/api/tax-rules/not-a-uuid`, { as: ADMIN })).status, 404);
});

test("bad rule sets are refused with a readable 400", async () => {
  reset();
  const bad = async (body, re) => {
    const res = await call("POST", "/api/tax-rules", { as: ADMIN, body });
    assert.equal(res.status, 400);
    assert.match((await res.json()).message, re);
  };
  await bad({ ...FLAT, name: "" }, /Name is required/);
  await bad({ ...FLAT, effectiveFrom: "soon" }, /Effective from/);
  await bad({ ...FLAT, taxMethod: "magic" }, /Tax method/);
  await bad({ ...FLAT, flatRate: 150 }, /100 or less/);
  await bad({ ...FLAT, taxMethod: "progressive", brackets: [{ from: 0, to: 10, rate: 5 }] }, /no upper limit/);
  await bad({ ...FLAT, contributions: [{ name: "X", type: "percentage", employeeValue: "abc" }] }, /must be a number/);
  assert.equal(tables.tax_rule_sets.length, 0);
});

test("presets load as inactive examples, and do nothing until switched on", async () => {
  reset();
  const presets = await (await call("GET", "/api/tax-rules/presets", { as: ADMIN })).json();
  assert.ok(presets.length >= 3);
  assert.ok(presets.every((p) => /example/i.test(p.ruleSet.description)));
  const res = await call("POST", "/api/tax-rules/from-preset", { as: ADMIN, body: { key: "simple-flat", effectiveFrom: "2020-01-01" } });
  assert.equal(res.status, 201);
  const rs = await res.json();
  assert.equal(rs.isExample, true);
  assert.equal(rs.isActive, false);
  assert.equal((await (await call("GET", "/api/tax-rules", { as: ADMIN })).json()).currentId, null);
  assert.equal((await call("POST", "/api/tax-rules/from-preset", { as: ADMIN, body: { key: "nope" } })).status, 400);
  // switch it on
  await call("PUT", `/api/tax-rules/${rs.id}`, { as: ADMIN, body: { isActive: true } });
  assert.equal((await (await call("GET", "/api/tax-rules", { as: ADMIN })).json()).currentId, rs.id);
});

test("preview calculates a sample payslip without saving anything", async () => {
  reset();
  const res = await call("POST", "/api/tax-rules/preview", { as: VIEWER, body: { ruleSet: FLAT, monthlySalary: 1000 } });
  assert.equal(res.status, 200);
  const p = await res.json();
  assert.equal(p.monthly.totalDeductions, 100);
  assert.equal(p.monthly.tax, 180); // 20% of 900 (pension reduces taxable income)
  assert.equal(p.monthly.employerTotal, 100);
  assert.equal(p.monthly.net, 720);
  assert.equal(tables.tax_rule_sets.length, 0);
  assert.equal((await call("POST", "/api/tax-rules/preview", { as: ADMIN, body: { ruleSet: FLAT, monthlySalary: "x" } })).status, 400);
  assert.equal((await call("POST", "/api/tax-rules/preview", { as: ADMIN, body: { id: MISSING, monthlySalary: 100 } })).status, 404);
});

test("live payroll uses the rule set in force; with none it falls back to the employee's rate", async () => {
  reset();
  const before = await (await call("GET", `/api/payroll/${E1}`, { as: ADMIN })).json();
  assert.equal(before.monthly.tax, 200); // 10% of 2000
  assert.equal(before.rules, null);

  await call("POST", "/api/tax-rules", { as: ADMIN, body: FLAT });
  const after = await (await call("GET", `/api/payroll/${E1}`, { as: ADMIN })).json();
  assert.equal(after.rules.name, "Flat 20%");
  assert.equal(after.monthly.deductions[0].kind, "statutory");
  assert.equal(after.monthly.totalDeductions, 200);
  assert.equal(after.monthly.tax, 360); // 20% of 1800
  assert.equal(after.monthly.employerTotal, 200);
  assert.equal(after.monthly.net, 2000 - 360 - 200);

  const summary = await (await call("GET", "/api/payroll", { as: ADMIN })).json();
  assert.equal(summary.rows[0].employerTotal, 200);
  assert.equal(summary.totals.employer, 200);
});

test("a rule set that starts next month does not change this month", async () => {
  reset();
  const later = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString().slice(0, 10);
  await call("POST", "/api/tax-rules", { as: ADMIN, body: { ...FLAT, effectiveFrom: later } });
  const p = await (await call("GET", `/api/payroll/${E1}`, { as: ADMIN })).json();
  assert.equal(p.rules, null);
  assert.equal(p.monthly.tax, 200);
});

test("a locked run keeps the rules it was made under, whatever happens to the rule set later", async () => {
  reset();
  const rs = await (await call("POST", "/api/tax-rules", { as: ADMIN, body: FLAT })).json();
  const run = await (await call("POST", "/api/payroll/runs", { as: ADMIN, body: { period: prev } })).json();
  assert.equal(run.rules.name, "Flat 20%");
  assert.equal(run.totals.employer, 200);
  assert.equal(run.lines[0].tax, 360);
  assert.equal(run.lines[0].employerContributions[0].amount, 200);
  assert.equal((await call("POST", `/api/payroll/runs/${run.id}/lock`, { as: ADMIN })).status, 200);

  // change the rules a lot, then delete them
  await call("PUT", `/api/tax-rules/${rs.id}`, { as: ADMIN, body: { flatRate: 50, contributions: [] } });
  const payslip = await (await call("GET", `/api/payroll/${E1}?period=${prev}`, { as: ADMIN })).json();
  assert.equal(payslip.source, "locked");
  assert.equal(payslip.monthly.tax, 360);
  assert.equal(payslip.monthly.deductions[0].name, "Pension");
  assert.equal(payslip.monthly.employerTotal, 200);
  assert.equal(payslip.rules.name, "Flat 20%");

  await call("DELETE", `/api/tax-rules/${rs.id}`, { as: ADMIN });
  const after = await (await call("GET", `/api/payroll/runs/${run.id}`, { as: ADMIN })).json();
  assert.equal(after.rules.flatRate, 20);
  assert.equal(after.lines[0].tax, 360);
  const month = await (await call(`GET`, `/api/payroll/payslips?period=${prev}`, { as: ADMIN })).json();
  assert.equal(month.source, "locked");
  assert.equal(month.lines[0].employerTotal, 200);

  // a month with no run now uses the employee's own rate again (the set is gone)
  const live = await (await call("GET", `/api/payroll/${E1}?period=${thisMonth}`, { as: ADMIN })).json();
  assert.equal(live.monthly.tax, 200);
});

test("a draft run is refreshed with the new rules when recalculated", async () => {
  reset();
  const run = await (await call("POST", "/api/payroll/runs", { as: ADMIN, body: { period: prev } })).json();
  assert.equal(run.rules, null);
  assert.equal(run.lines[0].tax, 200);
  await call("POST", "/api/tax-rules", { as: ADMIN, body: FLAT });
  const re = await (await call("POST", `/api/payroll/runs/${run.id}/recalculate`, { as: ADMIN })).json();
  assert.equal(re.rules.name, "Flat 20%");
  assert.equal(re.lines[0].tax, 360);
});

test("dashboard overview counts statutory deductions with the other deductions", async () => {
  reset();
  await call("POST", "/api/tax-rules", { as: ADMIN, body: FLAT });
  const o = await (await call("GET", "/api/payroll/overview", { as: VIEWER })).json();
  const cur = o.months.at(-1);
  assert.equal(cur.deductions, 200);
  assert.equal(cur.employer, 200);
  assert.deepEqual(o.deductionsBreakdown.items.map((i) => [i.name, i.amount]), [["Pension", 200]]);
});
