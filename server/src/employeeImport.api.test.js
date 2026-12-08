// API tests for the employee import: who may use it, what the preview promises, what the import saves, the audit trail, limits.
import test, { before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import { installFakeSupabase } from "./testSupport/fakeSupabase.js";

process.env.NODE_ENV = "test";
process.env.SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "sb_secret_test";
process.env.JWT_SECRET = "test-secret";

const ADMIN = "22222222-2222-2222-2222-222222222222";
const HR = "44444444-4444-4444-4444-444444444444";
const VIEWER = "11111111-1111-1111-1111-111111111111";
const UEMP = "33333333-3333-3333-3333-333333333333";
const E1 = "eeeeeeee-0000-0000-0000-000000000001";
const POS = "aaaaaaaa-0000-0000-0000-000000000001";

const tables = {};
const reset = () => {
  for (const k of Object.keys(tables)) delete tables[k];
  Object.assign(tables, {
    roles: [
      { id: "r1", user_id: ADMIN, role: "admin" },
      { id: "r2", user_id: VIEWER, role: "viewer" },
      { id: "r3", user_id: UEMP, role: "employee" },
      { id: "r4", user_id: HR, role: "hr" },
    ],
    users: [
      { id: ADMIN, email: "boss@acme-real.com", password_hash: "x" },
      { id: VIEWER, email: "demo@payrollpro.example", password_hash: "x" },
      { id: UEMP, email: "ada@acme-real.com", password_hash: "x" },
      { id: HR, email: "hr@acme-real.com", password_hash: "x" },
    ],
    profiles: [],
    employee_accounts: [{ id: "a1", user_id: UEMP, employee_id: E1, is_active: true, must_change_password: false, is_demo: false }],
    positions: [{ id: POS, title: "Cashier", department: "Retail", created_at: "2020-01-01T00:00:00Z" }],
    employees: [
      { id: E1, employee_number: "EMP-1", first_name: "Ada", last_name: "One", email: "ada@acme-real.com", position_id: POS, hire_date: "2020-01-01T00:00:00Z", is_active: true, base_salary: 2000, tax_rate: 10, created_at: "2020-01-01T00:00:00Z" },
    ],
    salary_history: [],
    audit_log: [],
  });
};

let fake, server, base;
before(async () => {
  reset();
  fake = installFakeSupabase(tables, { unique: { employees: [["employee_number"]] } });
  const { default: app } = await import("./app.js");
  await new Promise((r) => (server = app.listen(0, r)));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  fake.restore();
  server.close();
});
beforeEach(async () => {
  reset();
  (await import("./utils/audit.js")).resetAuditThrottle();
  (await import("./utils/rateLimit.js")).resetRateLimits();
});

const cookie = (id) => `token=${jwt.sign({ id }, process.env.JWT_SECRET)}`;
const call = (method, p, { as, body, raw } = {}) =>
  fetch(base + p, { method, headers: { "Content-Type": "application/json", ...(as ? { Cookie: cookie(as) } : {}) }, body: raw ?? (body ? JSON.stringify(body) : undefined) });
const preview = (body, as = ADMIN) => call("POST", "/api/employees/import/preview", { as, body });
const run = (body, as = ADMIN) => call("POST", "/api/employees/import", { as, body });

const rows = [
  { employeeNumber: "EMP-10", firstName: "Chi", lastName: "Ten", email: "chi@x.com", position: "Cashier", hireDate: "2024-03-15", baseSalary: "1,200.50", taxRate: 5 },
  { employeeNumber: "EMP-11", firstName: "Dayo", lastName: "Eleven" },
];

/* ---------------- access ---------------- */

test("logged out: 401; employees, the demo viewer: refused; admin and HR: allowed", async () => {
  for (const p of ["/api/employees/import/preview", "/api/employees/import"]) {
    assert.equal((await call("POST", p, { body: { rows } })).status, 401, p);
    assert.equal((await call("POST", p, { as: UEMP, body: { rows } })).status, 403, p);
    const v = await call("POST", p, { as: VIEWER, body: { rows } });
    assert.equal(v.status, 403, p);
    assert.equal((await v.json()).code, "DEMO_READ_ONLY");
  }
  assert.equal((await preview({ rows }, HR)).status, 200);
  assert.equal((await run({ rows }, HR)).status, 200);
  assert.equal(tables.employees.length, 3);
});

/* ---------------- preview ---------------- */

test("preview saves nothing and says what would happen to each row", async () => {
  const res = await preview({ rows: [...rows, { employeeNumber: "EMP-1", firstName: "Ada", lastName: "One" }, { employeeNumber: "", firstName: "X" }] });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(body.counts, { total: 4, create: 2, update: 0, skip: 1, error: 1 });
  assert.deepEqual(body.rows.map((r) => r.status), ["create", "create", "skip", "error"]);
  assert.equal(body.rows[2].existing, "Ada One (#EMP-1)");
  assert.equal(tables.employees.length, 1);
  assert.equal(tables.audit_log.length, 0, "a preview is not an event");
});

test("unknown positions and duplicates against the database are reported", async () => {
  const body = await (await preview({ rows: [{ employeeNumber: "A1", firstName: "A", lastName: "B", position: "Astronaut" }, { employeeNumber: "A2", firstName: "A", lastName: "B", email: "ada@acme-real.com" }] })).json();
  assert.match(body.rows[0].errors[0], /Position "Astronaut" does not exist/);
  assert.equal(body.rows[1].status, "skip", "an email that already exists is the same person, so it is matched, not duplicated");
});

/* ---------------- import ---------------- */

test("import creates employees like the normal form does, and records an audit trail", async () => {
  const res = await run({ rows, fileName: "staff.csv" });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.created, 2);
  assert.equal(body.errors, 0);
  const chi = tables.employees.find((e) => e.employee_number === "EMP-10");
  assert.equal(chi.base_salary, 1200.5);
  assert.equal(chi.position_id, POS);
  assert.equal(chi.is_active, true);
  assert.match(chi.hire_date, /^2024-03-15/);
  const dayo = tables.employees.find((e) => e.employee_number === "EMP-11");
  assert.equal(dayo.base_salary, 0);
  assert.equal(dayo.tax_rate, 0);
  assert.ok(dayo.hire_date, "hire date defaults to today");

  const summary = tables.audit_log.find((a) => a.action === "employee.import");
  assert.match(summary.summary, /staff\.csv.*2 added, 0 updated/);
  assert.equal(summary.actor_email, "boss@acme-real.com");
  const per = tables.audit_log.filter((a) => a.action === "employee.create");
  assert.equal(per.length, 2);
  assert.equal(per[0].metadata.batchId, summary.metadata.batchId);
  assert.equal(per[0].employee_id, tables.employees.find((e) => e.employee_number === "EMP-10").id);
});

test("existing employees: skipped by default; with update only the filled cells change and a new salary goes through salary history", async () => {
  const file = [{ employeeNumber: "EMP-1", firstName: "Ada", lastName: "Okoro", phone: "", baseSalary: 2500 }];
  const skipped = await (await run({ rows: file })).json();
  assert.equal(skipped.skipped, 1);
  assert.equal(tables.employees[0].last_name, "One");

  const res = await (await run({ rows: file, options: { onExisting: "update" } })).json();
  assert.equal(res.updated, 1);
  const e = tables.employees[0];
  assert.equal(e.last_name, "Okoro");
  assert.equal(e.email, "ada@acme-real.com", "empty cells never clear a value");
  assert.equal(e.base_salary, 2500);
  assert.equal(tables.salary_history.length, 1);
  assert.equal(tables.salary_history[0].previous_salary, 2000);
  assert.equal(tables.salary_history[0].new_salary, 2500);
  assert.equal(tables.salary_history[0].reason, "Imported from file");
  const actions = tables.audit_log.map((a) => a.action);
  assert.ok(actions.includes("employee.update") && actions.includes("salary.add") && actions.includes("employee.import"));
});

test("an unchanged salary adds no salary history", async () => {
  await run({ rows: [{ employeeNumber: "EMP-1", firstName: "Ada", lastName: "Two", baseSalary: 2000 }], options: { onExisting: "update" } });
  assert.equal(tables.salary_history.length, 0);
});

test("onError skip imports the good rows and reports the bad ones; stop saves nothing", async () => {
  const mixed = [rows[0], { employeeNumber: "BAD", firstName: "", lastName: "x" }, rows[1]];
  const skipped = await (await run({ rows: mixed })).json();
  assert.equal(skipped.created, 2);
  assert.equal(skipped.errors, 1);
  assert.equal(skipped.rows[1].result, "error");
  assert.equal(skipped.rows[1].row, 3);
  assert.match(skipped.rows[1].errors[0], /First name is required/);

  reset();
  const stopped = await (await run({ rows: mixed, options: { onError: "stop" } })).json();
  assert.equal(stopped.stopped, true);
  assert.equal(stopped.created, 0);
  assert.equal(tables.employees.length, 1);
  assert.equal(tables.audit_log.length, 0);
  assert.match(stopped.message, /Nothing was imported/);
});

test("importing the same file twice does not duplicate anyone", async () => {
  await run({ rows });
  const again = await (await run({ rows })).json();
  assert.equal(again.created, 0);
  assert.equal(again.skipped, 2);
  assert.equal(tables.employees.length, 3);
});

test("a database failure on one row of a batch does not spoil the others", async () => {
  // EMP-12 sneaks in after the check (a second person importing at the same moment): the batch insert fails, rows are retried one by one
  const realFetch = globalThis.fetch;
  let injected = false;
  globalThis.fetch = async (input, init) => {
    if (!injected && String(input?.url ?? input).includes("/rest/v1/employees") && (init?.method ?? "GET") === "POST") {
      injected = true;
      tables.employees.push({ id: "ffffffff-0000-0000-0000-000000000001", employee_number: "EMP-12", first_name: "Late", last_name: "Bird", base_salary: 0, tax_rate: 0, is_active: true });
    }
    return realFetch(input, init);
  };
  try {
    const body = await (await run({ rows: [...rows, { employeeNumber: "EMP-12", firstName: "Eve", lastName: "Twelve" }] })).json();
    assert.equal(body.created, 2);
    assert.equal(body.errors, 1);
    assert.match(body.rows[2].errors.at(-1), /already exists/);
  } finally {
    globalThis.fetch = realFetch;
  }
});

/* ---------------- limits and safety ---------------- */

test("bad requests are refused with clear messages", async () => {
  assert.equal((await run({})).status, 400);
  assert.equal((await run({ rows: [] })).status, 400);
  assert.equal((await run({ rows: new Array(1001).fill({ employeeNumber: "x" }) })).status, 400);
  assert.equal((await run({ rows, options: { onExisting: "delete" } })).status, 400);
  assert.equal((await call("POST", "/api/employees/import", { as: ADMIN, raw: "{nope" })).status, 400);
  assert.equal((await call("POST", "/api/employees/import", { as: ADMIN, raw: JSON.stringify({ rows: [{ employeeNumber: "x".repeat(1_100_000) }] }) })).status, 413);
});

test("1000 rows are accepted; the rest of the API still has its small body limit", async () => {
  const many = Array.from({ length: 1000 }, (_, i) => ({ employeeNumber: `N-${i}`, firstName: "F", lastName: `L${i}`, baseSalary: 100 + i }));
  const res = await run({ rows: many });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).created, 1000);
  assert.equal(tables.employees.length, 1001);
  const big = await call("POST", "/api/employees", { as: ADMIN, raw: JSON.stringify({ employeeNumber: "y".repeat(300_000) }) });
  assert.equal(big.status, 413);
});

test("the import is rate limited per user, and the limit does not leak to other routes", async () => {
  process.env.RATE_LIMIT_ENABLED = "true";
  const { rateLimitConfig } = await import("./utils/rateLimit.js");
  const old = rateLimitConfig.employeeImport.max;
  rateLimitConfig.employeeImport.max = 2;
  try {
    assert.equal((await preview({ rows })).status, 200);
    assert.equal((await preview({ rows })).status, 200);
    const limited = await preview({ rows });
    assert.equal(limited.status, 429);
    assert.equal((await limited.json()).code, "RATE_LIMITED");
    assert.equal((await preview({ rows }, HR)).status, 200, "another person is not affected");
    assert.equal((await call("GET", "/api/employees", { as: ADMIN })).status, 200);
  } finally {
    rateLimitConfig.employeeImport.max = old;
    delete process.env.RATE_LIMIT_ENABLED;
  }
});

test("the audit catalog knows the import action", async () => {
  const meta = await (await call("GET", "/api/audit-log/meta", { as: ADMIN })).json();
  assert.ok(JSON.stringify(meta).includes("employee.import"));
});
