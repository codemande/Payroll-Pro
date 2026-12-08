// API tests for list search / filters / sorting / pagination and for the bulk actions.
// Supabase is replaced by an in-memory fake (testSupport/fakeSupabase.js).
import test, { before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import { installFakeSupabase } from "./testSupport/fakeSupabase.js";
import { eachDay, isWorkingDay } from "./utils/attendance.js";

process.env.NODE_ENV = "test";
process.env.SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "sb_secret_test";
process.env.JWT_SECRET = "test-secret";

const ADMIN = "22222222-2222-2222-2222-222222222222";
const VIEWER = "11111111-1111-1111-1111-111111111111";
const id = (prefix, n) => `${prefix}-0000-0000-0000-${String(n).padStart(12, "0")}`;
const E = (n) => id("eeeeeeee", n);
const P = (n) => id("aaaaaaaa", n);
const DT = (n) => id("dddddddd", n);
const LT = (n) => id("bbbbbbbb", n);
const LR = (n) => id("cccccccc", n);
const RUN = (n) => id("ffffffff", n);
const MISSING = "99999999-9999-9999-9999-999999999999";

// Last month's working days are the calendar for leave requests
const now = new Date();
const PERIOD = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 15)).toISOString().slice(0, 7);
const [Y, M] = PERIOD.split("-").map(Number);
const WORKDAYS = eachDay(`${PERIOD}-01`, `${PERIOD}-${String(new Date(Date.UTC(Y, M, 0)).getUTCDate()).padStart(2, "0")}`).filter((d) => isWorkingDay(d));
const day = (i) => WORKDAYS[i];

const employee = (n, first, last, o = {}) => ({
  id: E(n), employee_number: `EMP-${n}`, first_name: first, last_name: last, email: `${first.toLowerCase()}@example.com`,
  position_id: P(1), hire_date: "2020-01-01T00:00:00Z", is_active: true, base_salary: 1000, tax_rate: 10,
  created_at: `2020-01-0${n}T00:00:00Z`, ...o,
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
    positions: [
      { id: P(1), title: "Cashier", department: "Retail", created_at: "2020-01-01T00:00:00Z" },
      { id: P(2), title: "Manager", department: "Admin", created_at: "2020-01-02T00:00:00Z" },
      { id: P(3), title: "Cleaner", department: "Retail", created_at: "2020-01-03T00:00:00Z" },
    ],
    employees: [
      employee(1, "Ada", "Lovelace", { base_salary: 1000 }),
      employee(2, "Bola", "Zed", { position_id: P(2), base_salary: 3000, hire_date: "2021-06-01T00:00:00Z" }),
      employee(3, "Chidi", "Zed", { is_active: false, base_salary: 2000, hire_date: "2019-03-01T00:00:00Z" }),
      employee(4, "Dayo", "Eze", { position_id: null, base_salary: 500, hire_date: "2022-02-02T00:00:00Z" }),
    ],
    deduction_types: [
      { id: DT(1), name: "Pension", description: "Retirement", default_percentage: 8, is_active: true, created_at: "2020-01-01T00:00:00Z" },
      { id: DT(2), name: "Housing", description: "Rent help", default_percentage: 2.5, is_active: true, created_at: "2020-01-02T00:00:00Z" },
      { id: DT(3), name: "Old levy", description: null, default_percentage: 1, is_active: false, created_at: "2020-01-03T00:00:00Z" },
    ],
    employee_deductions: [
      { id: "d1", employee_id: E(1), deduction_type_id: DT(1), percentage: 5, start_date: "2020-01-01T00:00:00Z", end_date: null, is_active: true, created_at: "2020-01-01T00:00:00Z" },
      { id: "d2", employee_id: E(1), deduction_type_id: DT(2), percentage: 2, start_date: "2021-01-01T00:00:00Z", end_date: "2021-12-31T00:00:00Z", is_active: true, created_at: "2021-01-01T00:00:00Z" },
      { id: "d3", employee_id: E(1), deduction_type_id: DT(3), percentage: 1, start_date: "2022-01-01T00:00:00Z", end_date: null, is_active: false, created_at: "2022-01-01T00:00:00Z" },
    ],
    salary_history: [
      { id: "s1", employee_id: E(1), previous_salary: 800, new_salary: 900, effective_date: "2020-06-01T00:00:00Z", reason: "Promotion", created_at: "2020-06-01T00:00:00Z" },
      { id: "s2", employee_id: E(1), previous_salary: 900, new_salary: 1000, effective_date: "2021-06-01T00:00:00Z", reason: "Yearly raise", created_at: "2021-06-01T00:00:00Z" },
      { id: "s3", employee_id: E(1), previous_salary: 1000, new_salary: 1000, effective_date: "2022-06-01T00:00:00Z", reason: null, created_at: "2022-06-01T00:00:00Z" },
    ],
    leave_types: [
      { id: LT(1), name: "Annual", is_paid: true, default_days: 10, is_active: true, created_at: "2020-01-01T00:00:00Z" },
      { id: LT(2), name: "Unpaid", is_paid: false, default_days: null, is_active: true, created_at: "2020-01-02T00:00:00Z" },
      { id: LT(3), name: "Sick", is_paid: true, default_days: 5, is_active: false, created_at: "2020-01-03T00:00:00Z" },
    ],
    leave_requests: [],
    attendance_records: [],
    payroll_runs: [],
    payroll_run_lines: [],
  });
};

let fake, server, base;
before(async () => {
  reset();
  fake = installFakeSupabase(tables, { unique: { payroll_runs: [["period"]], leave_types: [["name"]] } });
  const { default: app } = await import("./app.js");
  await new Promise((r) => (server = app.listen(0, r)));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  fake.restore();
  server.close();
});
beforeEach(reset);

const cookie = (userId) => `token=${jwt.sign({ id: userId }, process.env.JWT_SECRET)}`;
const call = (method, path, { as = ADMIN, body } = {}) =>
  fetch(base + path, {
    method,
    headers: { "Content-Type": "application/json", ...(as ? { Cookie: cookie(as) } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
const get = async (path, as = ADMIN) => {
  const res = await call("GET", path, { as });
  return { status: res.status, body: await res.json() };
};
const post = async (path, body, as = ADMIN) => {
  const res = await call("POST", path, { as, body });
  return { status: res.status, body: await res.json() };
};
const numbers = (list) => list.map((e) => e.employeeNumber);

/* ======================= lists ======================= */

test("every list route answers 401 when logged out", async () => {
  for (const p of [
    "/api/employees?page=1", "/api/positions?page=1", "/api/deduction-types?page=1", "/api/leave/types?page=1",
    "/api/leave/requests?page=1", "/api/leave/balances?page=1", "/api/payroll/runs?page=1", `/api/payroll/runs/${RUN(1)}/lines`,
    `/api/employees/${E(1)}/deductions?page=1`, `/api/employees/${E(1)}/salary-history?page=1`,
  ]) {
    assert.equal((await call("GET", p, { as: null })).status, 401, p);
  }
});

test("employees: without paging params the whole list is still a plain array (dropdowns, dashboards, exports)", async () => {
  const { status, body } = await get("/api/employees");
  assert.equal(status, 200);
  assert.ok(Array.isArray(body));
  assert.equal(body.length, 4);
});

test("employees: search matches name, number, email and position, every word must match", async () => {
  assert.deepEqual(numbers((await get("/api/employees?q=zed")).body), ["EMP-2", "EMP-3"]);
  assert.deepEqual(numbers((await get("/api/employees?q=emp-4")).body), ["EMP-4"]);
  assert.deepEqual(numbers((await get("/api/employees?q=ada@example")).body), ["EMP-1"]);
  assert.deepEqual(numbers((await get("/api/employees?q=manager")).body), ["EMP-2"]);
  assert.deepEqual(numbers((await get("/api/employees?q=bola zed")).body), ["EMP-2"]);
  assert.deepEqual((await get("/api/employees?q=bola+nobody")).body, []);
});

test("employees: filters by status, position, department and hire dates", async () => {
  assert.deepEqual(numbers((await get("/api/employees?status=inactive")).body), ["EMP-3"]);
  assert.deepEqual(numbers((await get("/api/employees?status=active&positionId=" + P(1))).body), ["EMP-1"]);
  assert.deepEqual(numbers((await get("/api/employees?department=retail")).body), ["EMP-1", "EMP-3"]);
  assert.deepEqual(numbers((await get("/api/employees?hiredFrom=2021-01-01&hiredTo=2021-12-31")).body), ["EMP-2"]);
  assert.deepEqual((await get("/api/employees?positionId=not-a-uuid")).body, []);
  assert.equal((await get("/api/employees?status=maybe")).status, 400);
  assert.equal((await get("/api/employees?hiredFrom=yesterday")).status, 400);
});

test("employees: sorting by several keys, both directions, employees without a position last", async () => {
  assert.deepEqual(numbers((await get("/api/employees?sort=salary&dir=desc")).body), ["EMP-2", "EMP-3", "EMP-1", "EMP-4"]);
  assert.deepEqual(numbers((await get("/api/employees?sort=salary")).body), ["EMP-4", "EMP-1", "EMP-3", "EMP-2"]);
  assert.deepEqual(numbers((await get("/api/employees?sort=name")).body), ["EMP-1", "EMP-2", "EMP-3", "EMP-4"]); // by the name as shown: Ada, Bola, Chidi, Dayo
  assert.deepEqual(numbers((await get("/api/employees?sort=position&dir=asc")).body), ["EMP-1", "EMP-3", "EMP-2", "EMP-4"]);
  assert.deepEqual(numbers((await get("/api/employees?sort=position&dir=desc")).body), ["EMP-2", "EMP-1", "EMP-3", "EMP-4"]);
  assert.deepEqual(numbers((await get("/api/employees?sort=hireDate")).body), ["EMP-3", "EMP-1", "EMP-2", "EMP-4"]);
  assert.equal((await get("/api/employees?sort=password")).status, 400);
});

test("employees: pagination envelope, bounds and caps", async () => {
  const first = (await get("/api/employees?page=1&pageSize=3")).body;
  assert.deepEqual({ ...first, items: numbers(first.items) }, { items: ["EMP-1", "EMP-2", "EMP-3"], total: 4, page: 1, pageSize: 3, pages: 2 });
  const second = (await get("/api/employees?page=2&pageSize=3")).body;
  assert.deepEqual(numbers(second.items), ["EMP-4"]);
  const beyond = (await get("/api/employees?page=50&pageSize=3")).body;
  assert.equal(beyond.page, 2);
  assert.deepEqual(numbers(beyond.items), ["EMP-4"]);
  const filtered = (await get("/api/employees?q=zzz&page=1")).body;
  assert.deepEqual(filtered, { items: [], total: 0, page: 1, pageSize: 20, pages: 1 });
  for (const q of ["page=0", "page=-2", "page=abc", "pageSize=0", "pageSize=101", "pageSize=1e3", "page=1&pageSize=nope", "q=a&q=b"]) {
    assert.equal((await get("/api/employees?" + q)).status, 400, q);
  }
  assert.equal((await get("/api/employees?pageSize=100")).status, 200);
});

test("viewer (read-only demo) can search, filter, sort and page every list", async () => {
  for (const p of ["/api/employees?q=ada&page=1", "/api/positions?q=cash&page=1", "/api/deduction-types?status=active&page=1", "/api/leave/types?page=1", "/api/leave/requests?page=1", "/api/leave/balances?page=1", "/api/payroll/runs?page=1"]) {
    assert.equal((await get(p, VIEWER)).status, 200, p);
  }
});

test("positions: employeeCount on every row, search, department filter, in-use filter, sort by count", async () => {
  const all = (await get("/api/positions")).body;
  assert.deepEqual(Object.fromEntries(all.map((p) => [p.title, p.employeeCount])), { Cashier: 2, Manager: 1, Cleaner: 0 });
  assert.deepEqual((await get("/api/positions?q=retail")).body.map((p) => p.title), ["Cashier", "Cleaner"]);
  assert.deepEqual((await get("/api/positions?department=admin")).body.map((p) => p.title), ["Manager"]);
  assert.deepEqual((await get("/api/positions?inUse=no")).body.map((p) => p.title), ["Cleaner"]);
  assert.deepEqual((await get("/api/positions?sort=employees&dir=desc")).body.map((p) => p.title), ["Cashier", "Manager", "Cleaner"]);
  const paged = (await get("/api/positions?page=1&pageSize=2")).body;
  assert.deepEqual({ total: paged.total, pages: paged.pages, titles: paged.items.map((p) => p.title) }, { total: 3, pages: 2, titles: ["Cashier", "Cleaner"] });
});

test("deduction types: usageCount, status filter, search by description, sort by rate", async () => {
  const all = (await get("/api/deduction-types")).body;
  assert.deepEqual(Object.fromEntries(all.map((t) => [t.name, t.usageCount])), { Pension: 1, Housing: 1, "Old levy": 1 });
  assert.deepEqual((await get("/api/deduction-types?status=inactive")).body.map((t) => t.name), ["Old levy"]);
  assert.deepEqual((await get("/api/deduction-types?q=rent")).body.map((t) => t.name), ["Housing"]);
  assert.deepEqual((await get("/api/deduction-types?sort=rate&dir=desc")).body.map((t) => t.name), ["Pension", "Housing", "Old levy"]);
});

test("leave types: search, paid and status filters, 'no limit' sorts last", async () => {
  assert.deepEqual((await get("/api/leave/types?paid=no")).body.map((t) => t.name), ["Unpaid"]);
  assert.deepEqual((await get("/api/leave/types?status=inactive")).body.map((t) => t.name), ["Sick"]);
  assert.deepEqual((await get("/api/leave/types?sort=allowance")).body.map((t) => t.name), ["Sick", "Annual", "Unpaid"]);
  assert.deepEqual((await get("/api/leave/types?sort=allowance&dir=desc")).body.map((t) => t.name), ["Annual", "Sick", "Unpaid"]);
});

const addRequests = () => {
  tables.leave_requests.push(
    { id: LR(1), employee_id: E(1), leave_type_id: LT(1), start_date: day(0), end_date: day(1), days: 2, reason: "Wedding", status: "pending", created_at: "2020-01-01T00:00:00Z" },
    { id: LR(2), employee_id: E(2), leave_type_id: LT(2), start_date: day(3), end_date: day(3), days: 1, reason: null, status: "approved", created_at: "2020-01-02T00:00:00Z" },
    { id: LR(3), employee_id: E(1), leave_type_id: LT(2), start_date: day(5), end_date: day(6), days: 2, reason: "Errand", status: "rejected", created_at: "2020-01-03T00:00:00Z" },
  );
};

test("leave requests: old filters still work, plus q, sort and paging", async () => {
  addRequests();
  assert.equal((await get("/api/leave/requests")).body.length, 3);
  assert.deepEqual((await get("/api/leave/requests?status=pending")).body.map((r) => r.id), [LR(1)]);
  assert.deepEqual((await get(`/api/leave/requests?employeeId=${E(2)}`)).body.map((r) => r.id), [LR(2)]);
  assert.deepEqual((await get("/api/leave/requests?employeeId=not-a-uuid")).body, []);
  assert.equal((await get("/api/leave/requests?status=bogus")).status, 400);
  assert.deepEqual((await get("/api/leave/requests?q=wedding")).body.map((r) => r.id), [LR(1)]);
  assert.deepEqual((await get("/api/leave/requests?q=bola")).body.map((r) => r.id), [LR(2)]);
  assert.deepEqual((await get("/api/leave/requests?q=unpaid")).body.map((r) => r.id).sort(), [LR(2), LR(3)]);
  assert.deepEqual((await get("/api/leave/requests?sort=days&dir=desc")).body.map((r) => r.id), [LR(3), LR(1), LR(2)]); // equal days keep the default order
  const page = (await get("/api/leave/requests?page=2&pageSize=2")).body;
  assert.equal(page.total, 3);
  assert.equal(page.items.length, 1);
  assert.equal(page.items[0].employee.firstName !== undefined, true);
});

test("leave balances: plain rows by default, paged items with the same year and types", async () => {
  const plain = (await get(`/api/leave/balances?year=${Y}`)).body;
  assert.equal(plain.rows.length, 3); // active employees only
  const paged = (await get(`/api/leave/balances?year=${Y}&page=1&pageSize=2&sort=name&dir=desc`)).body;
  assert.equal(paged.year, Y);
  assert.equal(paged.total, 3);
  assert.equal(paged.items.length, 2);
  assert.equal(paged.rows, undefined);
  assert.deepEqual((await get(`/api/leave/balances?year=${Y}&q=bola`)).body.rows.map((r) => r.employeeNumber), ["EMP-2"]);
  assert.equal((await get("/api/leave/balances?year=1999")).status, 400);
});

test("leave balances: low filter lists people with an exhausted allowance", async () => {
  tables.leave_requests.push({ id: LR(1), employee_id: E(2), leave_type_id: LT(1), start_date: day(0), end_date: day(11), days: 12, status: "approved", created_at: "2020-01-01T00:00:00Z" });
  const low = (await get(`/api/leave/balances?year=${Y}&low=yes`)).body.rows;
  assert.deepEqual(low.map((r) => r.employeeNumber), ["EMP-2"]);
});

test("employee deductions: status filter, search, sort and paging", async () => {
  const path = `/api/employees/${E(1)}/deductions`;
  assert.equal((await get(path)).body.length, 3);
  assert.deepEqual((await get(`${path}?status=active`)).body.map((d) => d.deductionType.name), ["Pension"]);
  assert.deepEqual((await get(`${path}?status=ended&sort=name`)).body.map((d) => d.deductionType.name), ["Housing", "Old levy"]);
  assert.deepEqual((await get(`${path}?q=pens`)).body.map((d) => d.deductionType.name), ["Pension"]);
  assert.deepEqual((await get(`${path}?sort=rate&dir=desc`)).body.map((d) => d.percentage), [5, 2, 1]);
  const page = (await get(`${path}?page=2&pageSize=2`)).body;
  assert.deepEqual({ total: page.total, items: page.items.length }, { total: 3, items: 1 });
  assert.deepEqual((await get(`/api/employees/not-a-uuid/deductions?page=1`)).body, { items: [], total: 0, page: 1, pageSize: 20, pages: 1 });
});

test("salary history: date range, reason search, sort and paging", async () => {
  const path = `/api/employees/${E(1)}/salary-history`;
  assert.deepEqual((await get(path)).body.map((h) => h.id), ["s3", "s2", "s1"]); // newest first, as before
  assert.deepEqual((await get(`${path}?from=2021-01-01&to=2021-12-31`)).body.map((h) => h.id), ["s2"]);
  assert.deepEqual((await get(`${path}?q=promotion`)).body.map((h) => h.id), ["s1"]);
  assert.deepEqual((await get(`${path}?sort=salary&dir=asc`)).body.map((h) => h.id), ["s1", "s3", "s2"]); // equal salaries keep newest first
  assert.equal((await get(`${path}?from=2021-02-30`)).status, 400);
  const page = (await get(`${path}?page=1&pageSize=2`)).body;
  assert.deepEqual({ total: page.total, ids: page.items.map((h) => h.id) }, { total: 3, ids: ["s3", "s2"] });
});

const run = (n, period, status, o = {}) => ({
  id: RUN(n), period, status, months_per_year: 12, employee_count: 2, total_gross: 1000 * n, total_tax: 100, total_deductions: 50,
  total_net: 900 * n, skipped_inactive: 0, skipped_not_hired: 0, created_by_email: "boss@example.com", created_at: `2026-0${n}-28T00:00:00Z`,
  locked_at: status === "locked" ? "2026-01-30T00:00:00Z" : null, ...o,
});
const line = (runId, n, o = {}) => ({
  id: `line-${runId}-${n}`, run_id: runId, employee_id: E(n), employee_number: `EMP-${n}`, employee_name: `Person ${n}`, position_title: n === 1 ? "Cashier" : "Manager",
  department: "Retail", tax_rate: 10, gross: 1000 * n, working_days: 22, unpaid_leave_days: 0, absent_days: 0, daily_rate: 0, attendance_deduction: 0,
  tax: 100 * n, deductions: [], total_deductions: 10 * n, net: 890 * n, ...o,
});
const addRuns = () => {
  tables.payroll_runs.push(run(1, "2026-01", "locked"), run(2, "2026-02", "draft"), run(3, "2026-03", "draft"));
  tables.payroll_run_lines.push(line(RUN(1), 1), line(RUN(1), 2, { attendance_deduction: 50 }), line(RUN(2), 1), line(RUN(2), 2));
};

test("payroll runs: status and month filters, search by month name, sort, paging", async () => {
  addRuns();
  assert.equal((await get("/api/payroll/runs")).body.length, 3);
  assert.deepEqual((await get("/api/payroll/runs?status=locked")).body.map((r) => r.period), ["2026-01"]);
  assert.deepEqual((await get("/api/payroll/runs?from=2026-02&to=2026-03&sort=period&dir=asc")).body.map((r) => r.period), ["2026-02", "2026-03"]);
  assert.deepEqual((await get("/api/payroll/runs?q=february")).body.map((r) => r.period), ["2026-02"]);
  assert.deepEqual((await get("/api/payroll/runs?sort=net&dir=desc")).body.map((r) => r.period), ["2026-03", "2026-02", "2026-01"]);
  assert.equal((await get("/api/payroll/runs?from=2026-13")).status, 400);
  const page = (await get("/api/payroll/runs?page=1&pageSize=2")).body;
  assert.deepEqual({ total: page.total, periods: page.items.map((r) => r.period) }, { total: 3, periods: ["2026-03", "2026-02"] });
});

test("payroll run lines: search, position and absence filters, sort, paging; unknown run is 404", async () => {
  addRuns();
  const path = `/api/payroll/runs/${RUN(1)}/lines`;
  const all = (await get(path)).body;
  assert.equal(all.run.status, "locked");
  assert.equal(all.lines.length, 2);
  assert.deepEqual((await get(`${path}?q=person 2`)).body.lines.map((l) => l.employeeNumber), ["EMP-2"]);
  assert.deepEqual((await get(`${path}?absence=yes`)).body.lines.map((l) => l.employeeNumber), ["EMP-2"]);
  assert.deepEqual((await get(`${path}?position=cashier`)).body.lines.map((l) => l.employeeNumber), ["EMP-1"]);
  assert.deepEqual((await get(`${path}?sort=net&dir=desc`)).body.lines.map((l) => l.employeeNumber), ["EMP-2", "EMP-1"]);
  const page = (await get(`${path}?page=2&pageSize=1`)).body;
  assert.deepEqual({ total: page.total, page: page.page, items: page.items.map((l) => l.employeeNumber) }, { total: 2, page: 2, items: ["EMP-2"] });
  assert.equal((await get(`/api/payroll/runs/${MISSING}/lines`)).status, 404);
  assert.equal((await get(`/api/payroll/runs/${RUN(1)}`)).body.lines.length, 2); // the full run (payslips, CSV) is unchanged
});

/* ======================= bulk: access and validation ======================= */

const BULK_ROUTES = [
  "/api/employees/bulk", "/api/positions/bulk", "/api/deduction-types/bulk", "/api/leave/requests/bulk", "/api/payroll/runs/bulk",
];

test("bulk routes: 401 logged out, 403 DEMO_READ_ONLY for the viewer (and nothing changes)", async () => {
  addRuns();
  addRequests();
  const before = JSON.stringify(tables);
  for (const p of BULK_ROUTES) {
    assert.equal((await call("POST", p, { as: null, body: { action: "delete", ids: [E(1)] } })).status, 401, p);
    const res = await post(p, { action: "delete", ids: [E(3)] }, VIEWER);
    assert.equal(res.status, 403, p);
    assert.equal(res.body.code, "DEMO_READ_ONLY", p);
  }
  assert.equal(JSON.stringify(tables), before);
});

test("bulk routes: malformed requests are rejected with 400 and change nothing", async () => {
  const before = JSON.stringify(tables);
  for (const [p, action, badFilter] of [
    ["/api/employees/bulk", "delete", { status: "weird" }], ["/api/positions/bulk", "delete", { inUse: "weird" }], ["/api/deduction-types/bulk", "delete", { status: "weird" }],
    ["/api/leave/requests/bulk", "approve", { status: "weird" }], ["/api/payroll/runs/bulk", "delete", { status: "weird" }],
  ]) {
    assert.equal((await post(p, {})).status, 400, `${p} empty`);
    assert.equal((await post(p, { action: "explode", ids: [E(1)] })).status, 400, `${p} action`);
    assert.equal((await post(p, { action, ids: [] })).status, 400, `${p} no ids`);
    assert.equal((await post(p, { action, ids: ["nope"] })).status, 400, `${p} bad id`);
    assert.equal((await post(p, { action, ids: [E(1)], matching: {} })).status, 400, `${p} both`);
    assert.equal((await post(p, { action, ids: Array.from({ length: 501 }, (_, i) => E(i + 1)) })).status, 400, `${p} too many`);
    assert.equal((await post(p, { action, matching: badFilter })).status, 400, `${p} bad filter`);
    assert.equal((await post(p, { action, matching: { statuz: "active" } })).status, 400, `${p} misspelt filter`);
    assert.equal((await post(p, { action, matching: "everything" })).status, 400, `${p} matching not an object`);
  }
  assert.equal(JSON.stringify(tables), before);
});

/* ======================= bulk: employees ======================= */

test("employees bulk deactivate: partial skip, one summary, database updated", async () => {
  const { status, body } = await post("/api/employees/bulk", { action: "deactivate", ids: [E(1), E(3), E(2), MISSING] });
  assert.equal(status, 200);
  assert.deepEqual(body.succeeded.map((s) => s.id).sort(), [E(1), E(2)].sort());
  assert.deepEqual(body.skipped.map((s) => [s.id, s.code]).sort(), [[E(3), "NO_CHANGE"], [MISSING, "NOT_FOUND"]].sort());
  assert.equal(body.requested, 4);
  assert.match(body.message, /Deactivated 2 employees, skipped 2/);
  assert.deepEqual(tables.employees.map((e) => e.is_active), [false, false, false, true]);
});

test("employees bulk reactivate", async () => {
  const { body } = await post("/api/employees/bulk", { action: "reactivate", ids: [E(3), E(1)] });
  assert.deepEqual(body.succeeded.map((s) => s.id), [E(3)]);
  assert.deepEqual(body.skipped.map((s) => s.reason), ["Already active"]);
  assert.equal(tables.employees.find((e) => e.id === E(3)).is_active, true);
});

test("employees bulk delete: only inactive ones are deleted, active ones are skipped and kept", async () => {
  const { body } = await post("/api/employees/bulk", { action: "delete", ids: [E(1), E(3)] });
  assert.deepEqual(body.succeeded.map((s) => s.id), [E(3)]);
  assert.equal(body.skipped[0].code, "ACTIVE");
  assert.deepEqual(tables.employees.map((e) => e.id), [E(1), E(2), E(4)]);
});

test("employees bulk 'select all matching' resolves the rows on the server from the filters", async () => {
  const { body } = await post("/api/employees/bulk", { action: "deactivate", matching: { q: "zed", status: "active" } });
  assert.deepEqual(body.succeeded.map((s) => s.id), [E(2)]);
  assert.deepEqual(tables.employees.map((e) => e.is_active), [true, false, false, true]);
  // a filter that matches nothing is a clean no-op
  const none = await post("/api/employees/bulk", { action: "delete", matching: { q: "nobody" } });
  assert.equal(none.status, 200);
  assert.deepEqual([none.body.succeeded.length, none.body.skipped.length], [0, 0]);
});

test("employees bulk never touches payroll runs (locked snapshots survive an employee delete)", async () => {
  addRuns();
  const before = JSON.stringify([tables.payroll_runs, tables.payroll_run_lines]);
  await post("/api/employees/bulk", { action: "delete", ids: [E(3)] });
  assert.equal(JSON.stringify([tables.payroll_runs, tables.payroll_run_lines]), before);
});

/* ======================= bulk: positions and deduction types ======================= */

test("positions bulk delete: in-use positions are skipped with the reason, the rest are deleted", async () => {
  const { status, body } = await post("/api/positions/bulk", { action: "delete", ids: [P(1), P(2), P(3)] });
  assert.equal(status, 200);
  assert.deepEqual(body.succeeded.map((s) => s.label), ["Cleaner"]);
  assert.deepEqual(body.skipped.map((s) => [s.label, s.code]).sort(), [["Cashier", "IN_USE"], ["Manager", "IN_USE"]]);
  assert.match(body.skipped.find((s) => s.label === "Cashier").reason, /still has 2 employees \(including inactive ones\)/);
  assert.deepEqual(tables.positions.map((p) => p.title), ["Cashier", "Manager"]);
});

test("positions bulk delete with 'matching' honours the in-use protection too", async () => {
  const { body } = await post("/api/positions/bulk", { action: "delete", matching: { department: "Retail" } });
  assert.deepEqual(body.succeeded.map((s) => s.label), ["Cleaner"]);
  assert.deepEqual(body.skipped.map((s) => s.label), ["Cashier"]);
});

test("deduction types bulk delete: used types are skipped, unused ones deleted", async () => {
  tables.employee_deductions = tables.employee_deductions.filter((d) => d.deduction_type_id !== DT(3)); // Old levy becomes unused
  const { body } = await post("/api/deduction-types/bulk", { action: "delete", ids: [DT(1), DT(2), DT(3)] });
  assert.deepEqual(body.succeeded.map((s) => s.label), ["Old levy"]);
  assert.deepEqual(body.skipped.map((s) => s.label).sort(), ["Housing", "Pension"]);
  assert.match(body.skipped[0].reason, /used by 1 employee deduction/);
  assert.deepEqual(tables.deduction_types.map((t) => t.name), ["Pension", "Housing"]);
});

/* ======================= bulk: leave requests ======================= */

test("leave bulk approve: per-row checks, skipped rows carry their reason, the rest are approved", async () => {
  tables.leave_requests.push(
    { id: LR(1), employee_id: E(1), leave_type_id: LT(1), start_date: day(0), end_date: day(1), days: 2, status: "pending", created_at: "2020-01-01T00:00:00Z" },
    { id: LR(2), employee_id: E(2), leave_type_id: LT(2), start_date: day(3), end_date: day(4), days: 2, status: "approved", created_at: "2020-01-02T00:00:00Z" },
    { id: LR(3), employee_id: E(2), leave_type_id: LT(2), start_date: day(4), end_date: day(5), days: 2, status: "pending", created_at: "2020-01-03T00:00:00Z" }, // overlaps approved LR(2)
    { id: LR(4), employee_id: E(4), leave_type_id: LT(1), start_date: day(4), end_date: day(4), days: 1, status: "rejected", created_at: "2020-01-04T00:00:00Z" },
    { id: LR(5), employee_id: E(4), leave_type_id: LT(2), start_date: day(7), end_date: day(7), days: 1, status: "pending", created_at: "2020-01-05T00:00:00Z" },
  );
  const { status, body } = await post("/api/leave/requests/bulk", { action: "approve", ids: [LR(1), LR(3), LR(4), LR(5)] });
  assert.equal(status, 200);
  assert.deepEqual(body.succeeded.map((s) => s.id), [LR(1), LR(5)]);
  assert.deepEqual(body.skipped.map((s) => [s.id, s.code]), [[LR(3), "LEAVE_OVERLAP"], [LR(4), "LEAVE_DECIDED"]]);
  assert.match(body.message, /Approved 2 requests, skipped 2/);
  assert.deepEqual(tables.leave_requests.map((r) => r.status), ["approved", "approved", "pending", "rejected", "approved"]);
  assert.equal(tables.leave_requests[0].decided_by_email, "boss@example.com");
  assert.deepEqual(body.lockedMonths, []);
});

test("leave bulk approve respects the yearly allowance", async () => {
  tables.leave_requests.push(
    { id: LR(1), employee_id: E(2), leave_type_id: LT(1), start_date: day(0), end_date: day(8), days: 9, status: "approved", created_at: "2020-01-01T00:00:00Z" },
    { id: LR(2), employee_id: E(2), leave_type_id: LT(1), start_date: day(10), end_date: day(11), days: 2, status: "pending", created_at: "2020-01-02T00:00:00Z" },
  );
  const { body } = await post("/api/leave/requests/bulk", { action: "approve", ids: [LR(2)] });
  assert.deepEqual(body.skipped.map((s) => s.code), ["LEAVE_BALANCE"]);
  assert.match(body.skipped[0].reason, /only 1 of 10 Annual days left/);
  assert.equal(tables.leave_requests[1].status, "pending");
});

test("leave bulk reject with a note, and 'matching' for every pending request", async () => {
  addRequests();
  const { body } = await post("/api/leave/requests/bulk", { action: "reject", matching: { status: "pending" }, note: "Busy month" });
  assert.deepEqual(body.succeeded.map((s) => s.id), [LR(1)]);
  const row = tables.leave_requests.find((r) => r.id === LR(1));
  assert.deepEqual([row.status, row.decision_note], ["rejected", "Busy month"]);
  assert.equal((await post("/api/leave/requests/bulk", { action: "reject", ids: [LR(2)], note: "x".repeat(501) })).status, 400);
});

test("leave bulk approve reports months whose payroll is already locked (their payslips do not change)", async () => {
  addRuns();
  tables.payroll_runs.push(run(4, PERIOD, "locked"));
  tables.leave_requests.push({ id: LR(1), employee_id: E(1), leave_type_id: LT(2), start_date: day(0), end_date: day(0), days: 1, status: "pending", created_at: "2020-01-01T00:00:00Z" });
  const linesBefore = JSON.stringify(tables.payroll_run_lines);
  const { body } = await post("/api/leave/requests/bulk", { action: "approve", ids: [LR(1)] });
  assert.deepEqual(body.lockedMonths, [PERIOD]);
  assert.equal(JSON.stringify(tables.payroll_run_lines), linesBefore);
  assert.equal(tables.payroll_runs.find((r) => r.id === RUN(4)).status, "locked");
});

/* ======================= bulk: payroll runs ======================= */

test("payroll runs bulk delete: drafts are deleted, a locked run is skipped and stays intact with its lines", async () => {
  addRuns();
  const { status, body } = await post("/api/payroll/runs/bulk", { action: "delete", ids: [RUN(1), RUN(2), RUN(3)] });
  assert.equal(status, 200);
  assert.deepEqual(body.succeeded.map((s) => s.id), [RUN(2), RUN(3)]);
  assert.deepEqual(body.skipped.map((s) => [s.id, s.code]), [[RUN(1), "RUN_LOCKED"]]);
  assert.deepEqual(tables.payroll_runs.map((r) => r.id), [RUN(1)]);
  assert.equal(tables.payroll_run_lines.filter((l) => l.run_id === RUN(1)).length, 2);
});

test("payroll runs bulk delete with only locked runs changes nothing", async () => {
  addRuns();
  const before = JSON.stringify([tables.payroll_runs, tables.payroll_run_lines]);
  const { status, body } = await post("/api/payroll/runs/bulk", { action: "delete", matching: { status: "locked" } });
  assert.equal(status, 200);
  assert.equal(body.succeeded.length, 0);
  assert.match(body.message, /Nothing changed/);
  assert.equal(JSON.stringify([tables.payroll_runs, tables.payroll_run_lines]), before);
});
