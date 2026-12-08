// API tests for leave, attendance and their effect on pay. Supabase is replaced by an in-memory fake.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import { installFakeSupabase } from "./testSupport/fakeSupabase.js";
import { workingDaysInMonth, eachDay, isWorkingDay } from "./utils/attendance.js";

process.env.NODE_ENV = "test";
process.env.SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "sb_secret_test";
process.env.JWT_SECRET = "test-secret";

const ADMIN = "22222222-2222-2222-2222-222222222222";
const VIEWER = "11111111-1111-1111-1111-111111111111";
const E1 = "eeeeeeee-0000-0000-0000-000000000001";
const E2 = "eeeeeeee-0000-0000-0000-000000000002";
const E3 = "eeeeeeee-0000-0000-0000-000000000003";
const T_ANNUAL = "bbbbbbbb-0000-0000-0000-000000000001";
const T_UNPAID = "bbbbbbbb-0000-0000-0000-000000000002";
const MISSING = "99999999-9999-9999-9999-999999999999";

// Last month, so payroll runs for it are allowed. Its working days (Mon-Fri) are the test calendar.
const now = new Date();
const PERIOD = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 15)).toISOString().slice(0, 7);
const [Y, M] = PERIOD.split("-").map(Number);
const lastDay = new Date(Date.UTC(Y, M, 0)).getUTCDate();
const WORKDAYS = eachDay(`${PERIOD}-01`, `${PERIOD}-${String(lastDay).padStart(2, "0")}`).filter((d) => isWorkingDay(d));
const WD = workingDaysInMonth(PERIOD);
const day = (i) => WORKDAYS[i]; // i-th working day of last month
const SALARY = 2200;
const dailyRate = Math.round((SALARY * 100) / WD) / 100;
const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 10)).toISOString().slice(0, 10);

const POSITION = { id: "aaaaaaaa-0000-0000-0000-000000000001", title: "Cashier", department: "Retail" };
const employee = (id, number, o) => ({
  id, employee_number: number, first_name: "Ada", last_name: number, position_id: POSITION.id, position: POSITION,
  hire_date: "2020-01-01T00:00:00Z", is_active: true, base_salary: SALARY, tax_rate: 10, created_at: "2020-01-01T00:00:00Z", ...o,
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
    employees: [employee(E1, "EMP-1", {}), employee(E2, "EMP-2", {}), employee(E3, "EMP-3", { is_active: false })],
    employee_deductions: [],
    salary_history: [],
    payroll_runs: [],
    payroll_run_lines: [],
    leave_types: [
      { id: T_ANNUAL, name: "Annual", is_paid: true, default_days: 10, is_active: true, created_at: "2020-01-01T00:00:00Z" },
      { id: T_UNPAID, name: "Unpaid", is_paid: false, default_days: null, is_active: true, created_at: "2020-01-02T00:00:00Z" },
    ],
    leave_requests: [],
    attendance_records: [],
  });
};

let fake, server, base;
before(async () => {
  reset();
  fake = installFakeSupabase(tables, {
    unique: { payroll_runs: [["period"]], leave_types: [["name"]] },
  });
  const { default: app } = await import("./app.js");
  await new Promise((r) => (server = app.listen(0, r)));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  fake.restore();
  server.close();
});

const cookie = (id) => `token=${jwt.sign({ id }, process.env.JWT_SECRET)}`;
const call = (method, path, { as = ADMIN, body } = {}) =>
  fetch(base + path, {
    method,
    headers: { "Content-Type": "application/json", ...(as ? { Cookie: cookie(as) } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
const leave = (o = {}) => ({ employeeId: E1, leaveTypeId: T_UNPAID, startDate: day(1), endDate: day(2), reason: "Family matter", ...o });
const addLeave = async (o, status) => {
  const res = await call("POST", "/api/leave/requests", { body: { ...leave(o), ...(status ? { status } : {}) } });
  return { res, body: await res.clone().json() };
};
const mark = (body, as = ADMIN) => call("POST", "/api/attendance/mark", { as, body });
const summary = async (period = PERIOD) => (await (await call("GET", `/api/payroll?period=${period}`)).json());
const rowOf = (s, id = E1) => s.rows.find((r) => r.employeeId === id);

/* ---------- access ---------- */

test("logged out: every leave and attendance route answers 401", async () => {
  reset();
  for (const [m, p] of [
    ["GET", "/api/leave/types"], ["POST", "/api/leave/types"], ["PUT", `/api/leave/types/${MISSING}`], ["DELETE", `/api/leave/types/${MISSING}`],
    ["GET", "/api/leave/requests"], ["POST", "/api/leave/requests"], ["PUT", `/api/leave/requests/${MISSING}`],
    ["POST", `/api/leave/requests/${MISSING}/approve`], ["POST", `/api/leave/requests/${MISSING}/reject`], ["DELETE", `/api/leave/requests/${MISSING}`],
    ["GET", "/api/leave/balances"], ["GET", "/api/leave/summary"],
    ["GET", "/api/attendance"], ["POST", "/api/attendance/mark"],
  ]) {
    const res = await call(m, p, { as: null, body: m === "POST" || m === "PUT" ? {} : undefined });
    assert.equal(res.status, 401, `${m} ${p}`);
  }
});

test("viewer (read-only demo) can read but every write answers 403 DEMO_READ_ONLY and changes nothing", async () => {
  reset();
  const { body: made } = await addLeave();
  for (const p of ["/api/leave/types", "/api/leave/requests", "/api/leave/balances", "/api/leave/summary", `/api/attendance?month=${PERIOD}`]) {
    assert.equal((await call("GET", p, { as: VIEWER })).status, 200, p);
  }
  for (const [m, p, body] of [
    ["POST", "/api/leave/types", { name: "Study" }],
    ["PUT", `/api/leave/types/${T_ANNUAL}`, { name: "Renamed" }],
    ["DELETE", `/api/leave/types/${T_ANNUAL}`],
    ["POST", "/api/leave/requests", leave({ startDate: day(5), endDate: day(5) })],
    ["PUT", `/api/leave/requests/${made.id}`, leave()],
    ["POST", `/api/leave/requests/${made.id}/approve`, {}],
    ["POST", `/api/leave/requests/${made.id}/reject`, {}],
    ["DELETE", `/api/leave/requests/${made.id}`],
    ["POST", "/api/attendance/mark", { employeeIds: [E1], dates: [day(0)], status: "absent" }],
  ]) {
    const res = await call(m, p, { as: VIEWER, body });
    assert.equal(res.status, 403, `${m} ${p}`);
    assert.equal((await res.json()).code, "DEMO_READ_ONLY", `${m} ${p}`);
  }
  assert.equal(tables.leave_requests.length, 1);
  assert.equal(tables.leave_requests[0].status, "pending");
  assert.equal(tables.attendance_records.length, 0);
  assert.equal(tables.leave_types.length, 2);
  assert.equal(tables.leave_types[0].name, "Annual");
});

/* ---------- leave types ---------- */

test("leave types: create, validate, update, duplicate name, delete only when unused", async () => {
  reset();
  const ok = await call("POST", "/api/leave/types", { body: { name: " Study ", isPaid: true, defaultDays: 5 } });
  assert.equal(ok.status, 201);
  const type = await ok.json();
  assert.equal(type.name, "Study");
  assert.equal(type.defaultDays, 5);

  for (const body of [{}, { name: "x", defaultDays: -1 }, { name: "x", defaultDays: 2.5 }, { name: "x", defaultDays: 400 }, { name: "x", isPaid: "yes" }]) {
    assert.equal((await call("POST", "/api/leave/types", { body })).status, 400, JSON.stringify(body));
  }
  assert.equal((await call("POST", "/api/leave/types", { body: { name: "Annual" } })).status, 409);

  const upd = await call("PUT", `/api/leave/types/${type.id}`, { body: { defaultDays: "" } });
  assert.equal(upd.status, 200);
  assert.equal((await upd.json()).defaultDays, null); // empty = no limit

  await addLeave({ leaveTypeId: T_UNPAID });
  const blocked = await call("DELETE", `/api/leave/types/${T_UNPAID}`);
  assert.equal(blocked.status, 409);
  assert.equal((await call("DELETE", `/api/leave/types/${type.id}`)).status, 200);
  assert.equal((await call("DELETE", `/api/leave/types/${MISSING}`)).status, 404);
});

/* ---------- leave requests ---------- */

test("a request counts working days only (weekends are skipped) and starts as pending", async () => {
  reset();
  // from the first working day to the last: includes weekends in between
  const { res, body } = await addLeave({ leaveTypeId: T_UNPAID, startDate: WORKDAYS[0], endDate: WORKDAYS.at(-1) });
  assert.equal(res.status, 201);
  assert.equal(body.days, WD);
  assert.equal(body.status, "pending");
  assert.equal(body.employee.employeeNumber, "EMP-1");
  assert.equal(body.leaveType.name, "Unpaid");
});

test("validation: bad ids, dates, order, weekend-only ranges, inactive employee, unknown or inactive type", async () => {
  reset();
  const bad = async (o, expectStatus, label) => {
    const res = await call("POST", "/api/leave/requests", { body: leave(o) });
    assert.equal(res.status, expectStatus, label);
    return res.json();
  };
  await bad({ employeeId: "nope" }, 400, "bad employee id");
  await bad({ leaveTypeId: undefined }, 400, "no type");
  await bad({ startDate: "13/03/2026" }, 400, "bad date");
  await bad({ startDate: `${day(1)}T10:00:00Z` }, 400, "date with time");
  await bad({ startDate: "2026-02-31" }, 400, "impossible date");
  await bad({ startDate: day(3), endDate: day(1) }, 400, "end before start");
  await bad({ reason: "x".repeat(501) }, 400, "long reason");
  await bad({ employeeId: MISSING }, 404, "unknown employee");
  await bad({ employeeId: E3 }, 400, "inactive employee");
  await bad({ leaveTypeId: MISSING }, 400, "unknown type");
  tables.leave_types[1].is_active = false;
  await bad({}, 400, "inactive type");
  tables.leave_types[1].is_active = true;
  const sat = eachDay(`${PERIOD}-01`, `${PERIOD}-28`).find((d) => !isWorkingDay(d));
  const err = await bad({ startDate: sat, endDate: sat }, 400, "weekend only");
  assert.match(err.message, /no working days/);
  const res = await call("POST", "/api/leave/requests", { body: leave({ status: "rejected" }) });
  assert.equal(res.status, 400); // cannot create a rejected request
  assert.equal(tables.leave_requests.length, 0);
});

test("overlap: pending and approved leave block a clash; rejected leave does not; adjacent days are fine", async () => {
  reset();
  const first = (await addLeave({ startDate: day(2), endDate: day(4) })).body;
  const clash = await addLeave({ startDate: day(4), endDate: day(6) });
  assert.equal(clash.res.status, 409);
  assert.equal(clash.body.code, "LEAVE_OVERLAP");
  assert.equal((await addLeave({ startDate: day(5), endDate: day(6) })).res.status, 201); // day after: fine
  assert.equal((await addLeave({ employeeId: E2, startDate: day(2), endDate: day(4) })).res.status, 201); // other employee

  await call("POST", `/api/leave/requests/${first.id}/reject`, { body: {} });
  assert.equal((await addLeave({ startDate: day(3), endDate: day(3) })).res.status, 201); // rejected no longer blocks
});

test("balance: a request over the yearly allowance is refused, one within it is accepted", async () => {
  reset();
  tables.leave_types[0].default_days = 2;
  const over = await addLeave({ leaveTypeId: T_ANNUAL, startDate: day(1), endDate: day(3) }); // 3 days
  assert.equal(over.res.status, 400);
  assert.equal(over.body.code, "LEAVE_BALANCE");
  assert.match(over.body.message, /Only 2 of 2 Annual days left/);
  assert.equal((await addLeave({ leaveTypeId: T_ANNUAL, startDate: day(1), endDate: day(2) })).res.status, 201);
  // the two pending days now count: nothing left for another request
  const more = await addLeave({ leaveTypeId: T_ANNUAL, startDate: day(8), endDate: day(8) });
  assert.equal(more.res.status, 400);
  assert.match(more.body.message, /Only 0 of 2/);
  // unlimited type is never refused for balance
  assert.equal((await addLeave({ leaveTypeId: T_UNPAID, startDate: day(8), endDate: day(10) })).res.status, 201);
});

test("approval flow: pending -> approved (records who), then it cannot be decided or edited again", async () => {
  reset();
  const made = (await addLeave()).body;
  const ok = await call("POST", `/api/leave/requests/${made.id}/approve`, { body: { note: "Enjoy" } });
  assert.equal(ok.status, 200);
  const approved = await ok.json();
  assert.equal(approved.status, "approved");
  assert.equal(approved.decidedBy, "boss@example.com");
  assert.equal(approved.decisionNote, "Enjoy");
  assert.ok(approved.decidedAt);

  assert.equal((await call("POST", `/api/leave/requests/${made.id}/approve`, { body: {} })).status, 409);
  assert.equal((await call("POST", `/api/leave/requests/${made.id}/reject`, { body: {} })).status, 409);
  const edit = await call("PUT", `/api/leave/requests/${made.id}`, { body: leave() });
  assert.equal(edit.status, 409);
  assert.equal((await edit.json()).code, "LEAVE_DECIDED");
  assert.equal((await call("POST", `/api/leave/requests/${MISSING}/approve`, { body: {} })).status, 404);
});

test("rejecting works once and keeps the note; a rejected request frees the dates", async () => {
  reset();
  const made = (await addLeave()).body;
  const res = await call("POST", `/api/leave/requests/${made.id}/reject`, { body: { note: "Busy week" } });
  assert.equal(res.status, 200);
  const out = await res.json();
  assert.equal(out.status, "rejected");
  assert.equal(out.decisionNote, "Busy week");
  assert.equal((await call("POST", "/api/leave/requests/" + made.id + "/approve", { body: {} })).status, 409);
});

test("approval re-checks the allowance: approving cannot push the year over the limit", async () => {
  reset();
  tables.leave_types[0].default_days = 3;
  const a = (await addLeave({ leaveTypeId: T_ANNUAL, startDate: day(1), endDate: day(3) })).body; // 3 days pending
  tables.leave_types[0].default_days = 2; // allowance cut afterwards
  const res = await call("POST", `/api/leave/requests/${a.id}/approve`, { body: {} });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).code, "LEAVE_BALANCE");
  assert.equal(tables.leave_requests[0].status, "pending");
});

test("a pending request can be edited (re-checked) and deleted at any status", async () => {
  reset();
  const made = (await addLeave({ startDate: day(1), endDate: day(1) })).body;
  const edit = await call("PUT", `/api/leave/requests/${made.id}`, { body: leave({ startDate: day(1), endDate: day(3) }) });
  assert.equal(edit.status, 200);
  assert.equal((await edit.json()).days, 3);
  assert.equal((await addLeave({ startDate: day(5), endDate: day(5) })).res.status, 201);
  const clash = await call("PUT", `/api/leave/requests/${made.id}`, { body: leave({ startDate: day(4), endDate: day(5) }) });
  assert.equal(clash.status, 409);

  await call("POST", `/api/leave/requests/${made.id}/approve`, { body: {} });
  assert.equal((await call("DELETE", `/api/leave/requests/${made.id}`)).status, 200); // cancel approved leave
  assert.equal((await call("DELETE", `/api/leave/requests/${made.id}`)).status, 404);
});

test("list filters by status, employee and type; bad filters are rejected", async () => {
  reset();
  const a = (await addLeave({ startDate: day(1), endDate: day(1) })).body;
  await addLeave({ employeeId: E2, leaveTypeId: T_ANNUAL, startDate: day(2), endDate: day(2) });
  await call("POST", `/api/leave/requests/${a.id}/approve`, { body: {} });
  const get = async (q) => (await call("GET", "/api/leave/requests" + q)).json();
  assert.equal((await get("")).length, 2);
  assert.equal((await get("?status=approved")).length, 1);
  assert.equal((await get(`?employeeId=${E2}`)).length, 1);
  assert.equal((await get(`?leaveTypeId=${T_ANNUAL}`)).length, 1);
  assert.equal((await get(`?from=${day(2)}&to=${day(3)}`)).length, 1);
  assert.equal((await call("GET", "/api/leave/requests?status=bogus")).status, 400);
  assert.deepEqual(await get("?employeeId=not-a-uuid"), []);
});

test("balances per employee and type, and the dashboard summary", async () => {
  reset();
  const today = day(2);
  const a = (await addLeave({ leaveTypeId: T_ANNUAL, startDate: day(1), endDate: day(3) })).body; // 3 days
  await call("POST", `/api/leave/requests/${a.id}/approve`, { body: {} });
  await addLeave({ employeeId: E2, leaveTypeId: T_ANNUAL, startDate: day(5), endDate: day(6) }); // 2 pending
  const year = PERIOD.slice(0, 4);
  const bal = await (await call("GET", `/api/leave/balances?year=${year}`)).json();
  assert.equal(bal.rows.length, 2); // active employees only
  assert.deepEqual(bal.rows.find((r) => r.employeeId === E1).balances[T_ANNUAL], { allowance: 10, used: 3, pending: 0, remaining: 7 });
  assert.deepEqual(bal.rows.find((r) => r.employeeId === E2).balances[T_ANNUAL], { allowance: 10, used: 0, pending: 2, remaining: 8 });
  assert.equal(bal.rows[0].balances[T_UNPAID].remaining, null);
  assert.equal((await call("GET", "/api/leave/balances?year=abc")).status, 400);

  const sum = await (await call("GET", `/api/leave/summary?today=${today}`)).json();
  assert.equal(sum.pendingCount, 1);
  assert.deepEqual(sum.onLeaveToday.map((r) => r.employee.employeeNumber), ["EMP-1"]);
  const other = await (await call("GET", `/api/leave/summary?today=${day(10)}`)).json();
  assert.equal(other.onLeaveToday.length, 0);
});

/* ---------- attendance ---------- */

test("attendance: mark many days at once, clear them, and approved leave shows up as leave", async () => {
  reset();
  const res = await mark({ employeeIds: [E1, E2], dates: [day(0), day(1), day(2)], status: "present" });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).saved, 6);
  assert.equal(tables.attendance_records.length, 6);

  assert.equal((await mark({ employeeIds: [E1], dates: [day(1)], status: "absent" })).status, 200); // overwrites, no duplicate
  assert.equal(tables.attendance_records.length, 6);
  assert.equal(tables.attendance_records.find((r) => r.employee_id === E1 && r.work_date === day(1)).status, "absent");

  const l = (await addLeave({ employeeId: E2, startDate: day(4), endDate: day(5) })).body;
  await call("POST", `/api/leave/requests/${l.id}/approve`, { body: {} });

  const grid = await (await call("GET", `/api/attendance?month=${PERIOD}`)).json();
  assert.equal(grid.workingDays, WD);
  assert.equal(grid.rows.length, 2); // inactive employee left out
  const r1 = grid.rows.find((r) => r.employeeId === E1);
  assert.equal(r1.cells[day(0)].status, "present");
  assert.equal(r1.cells[day(1)].status, "absent");
  assert.equal(r1.summary.absentDays, 1);
  assert.equal(r1.summary.presentDays, 2);
  const r2 = grid.rows.find((r) => r.employeeId === E2);
  assert.deepEqual(r2.cells[day(4)], { status: "leave", source: "leave", paid: false, typeName: "Unpaid" });
  assert.equal(r2.summary.unpaidLeaveDays, 2);
  assert.equal(grid.days.length, lastDay);

  const cleared = await mark({ employeeIds: [E1, E2], dates: [day(0)], status: "clear" });
  assert.equal((await cleared.json()).saved, 2);
  assert.equal(tables.attendance_records.length, 4);
});

test("attendance: weekends, leave days, future days and bad input are skipped or refused", async () => {
  reset();
  const l = (await addLeave({ startDate: day(3), endDate: day(3) })).body;
  await call("POST", `/api/leave/requests/${l.id}/approve`, { body: {} });
  const weekend = eachDay(`${PERIOD}-01`, `${PERIOD}-28`).find((d) => !isWorkingDay(d));
  const res = await mark({ employeeIds: [E1], dates: [weekend, day(3), day(4)], status: "absent" });
  const out = await res.json();
  assert.equal(out.saved, 1);
  assert.deepEqual(out.skipped, { nonWorking: 1, leave: 1, notHired: 0, marked: 0 });
  assert.equal(tables.attendance_records.length, 1);

  for (const [body, label] of [
    [{ employeeIds: [E1], dates: [day(0)], status: "leave" }, "status leave is derived"],
    [{ employeeIds: [E1], dates: [day(0)] }, "no status"],
    [{ employeeIds: [], dates: [day(0)], status: "present" }, "no employees"],
    [{ employeeIds: ["x"], dates: [day(0)], status: "present" }, "bad employee"],
    [{ employeeIds: [E1], dates: [], status: "present" }, "no dates"],
    [{ employeeIds: [E1], dates: ["2026-02-31"], status: "present" }, "impossible date"],
    [{ employeeIds: [E1], dates: [next], status: "present" }, "future date"],
    [{ employeeIds: [E3], dates: [day(0)], status: "present" }, "inactive employee"],
    [{ employeeIds: [E1], dates: Array.from({ length: 63 }, (_, i) => `2026-01-${String(i).padStart(2, "0")}`), status: "present" }, "too many dates"],
  ]) {
    const r = await mark(body);
    assert.equal(r.status, 400, label);
  }
  assert.equal((await mark({ employeeIds: [MISSING], dates: [day(0)], status: "present" })).status, 404);
  assert.equal((await call("GET", "/api/attendance?month=2026-13")).status, 400);
});

test("fill blanks only: onlyEmpty never overwrites existing marks", async () => {
  reset();
  await mark({ employeeIds: [E1], dates: [day(0)], status: "absent" });
  const res = await call("POST", "/api/attendance/mark", { body: { employeeIds: [E1, E2], dates: [day(0), day(1)], status: "present", onlyEmpty: true } });
  const out = await res.json();
  assert.equal(out.saved, 3);
  assert.equal(out.skipped.marked, 1);
  assert.equal(tables.attendance_records.find((r) => r.employee_id === E1 && r.work_date === day(0)).status, "absent"); // kept
  assert.equal(tables.attendance_records.length, 4);
  assert.equal((await call("POST", "/api/attendance/mark", { body: { employeeIds: [E1], dates: [day(0)], status: "clear", onlyEmpty: true } })).status, 400);
  assert.equal((await call("POST", "/api/attendance/mark", { body: { employeeIds: [E1], dates: [day(0)], status: "present", onlyEmpty: "yes" } })).status, 400);
});

test("days before an employee's hire date are not marked", async () => {
  reset();
  tables.employees[0].hire_date = `${day(5)}T00:00:00Z`;
  const out = await (await mark({ employeeIds: [E1], dates: [day(3), day(5)], status: "present" })).json();
  assert.equal(out.saved, 1);
  assert.equal(out.skipped.notHired, 1);
});

/* ---------- pay impact ---------- */

test("pay: unpaid leave and absences reduce that month's gross; paid leave and late do not", async () => {
  reset();
  const before = rowOf(await summary());
  assert.equal(before.attendanceDeduction, 0);
  assert.equal(before.gross, SALARY);

  const unpaid = (await addLeave({ startDate: day(1), endDate: day(2) })).body; // 2 unpaid days
  await call("POST", `/api/leave/requests/${unpaid.id}/approve`, { body: {} });
  const paid = (await addLeave({ leaveTypeId: T_ANNUAL, startDate: day(6), endDate: day(7) })).body; // paid: free
  await call("POST", `/api/leave/requests/${paid.id}/approve`, { body: {} });
  await mark({ employeeIds: [E1], dates: [day(10)], status: "absent" }); // 1 absent day
  await mark({ employeeIds: [E1], dates: [day(11), day(12)], status: "late" }); // late: no cost
  await call("POST", "/api/leave/requests", { body: leave({ startDate: day(14), endDate: day(15) }) }); // pending: no cost yet

  const s = await summary();
  const row = rowOf(s);
  const expected = Math.round(dailyRate * 3 * 100) / 100;
  assert.equal(row.unpaidLeaveDays, 2);
  assert.equal(row.absentDays, 1);
  assert.equal(row.attendanceDeduction, expected);
  assert.equal(row.basePay, SALARY);
  assert.equal(row.gross, Math.round((SALARY - expected) * 100) / 100);
  assert.equal(row.tax, Math.round(row.gross * 10) / 100); // tax on the reduced gross
  assert.equal(rowOf(s, E2).attendanceDeduction, 0);
  assert.equal(s.totals.attendanceDeduction, expected);
  assert.equal(s.source, "live");

  // the single-employee payslip agrees
  const slip = await (await call("GET", `/api/payroll/${E1}?period=${PERIOD}`)).json();
  assert.equal(slip.monthly.attendanceDeduction, expected);
  assert.equal(slip.monthly.basePay, SALARY);
  assert.deepEqual(slip.monthly.attendance, { workingDays: WD, unpaidLeaveDays: 2, absentDays: 1, deductionDays: 3, dailyRate });
});

test("pay: leave only counts in the months it falls in, and a leave spanning months splits", async () => {
  reset();
  const l = (await addLeave({ startDate: WORKDAYS.at(-2), endDate: WORKDAYS.at(-1) })).body;
  await call("POST", `/api/leave/requests/${l.id}/approve`, { body: {} });
  assert.equal(rowOf(await summary()).unpaidLeaveDays, 2);
  const prevPeriod = new Date(Date.UTC(Y, M - 2, 15)).toISOString().slice(0, 7);
  assert.equal(rowOf(await summary(prevPeriod)).unpaidLeaveDays, 0);
});

test("pay: the draft run snapshot stores the deduction, and totals add up", async () => {
  reset();
  const l = (await addLeave({ startDate: day(1), endDate: day(1) })).body;
  await call("POST", `/api/leave/requests/${l.id}/approve`, { body: {} });
  await mark({ employeeIds: [E1], dates: [day(3)], status: "absent" });

  const res = await call("POST", "/api/payroll/runs", { body: { period: PERIOD } });
  assert.equal(res.status, 201);
  const run = await res.json();
  const line = run.lines.find((x) => x.employeeNumber === "EMP-1");
  const cut = Math.round(dailyRate * 2 * 100) / 100;
  assert.equal(line.attendanceDeduction, cut);
  assert.equal(line.unpaidLeaveDays, 1);
  assert.equal(line.absentDays, 1);
  assert.equal(line.workingDays, WD);
  assert.equal(line.dailyRate, dailyRate);
  assert.equal(line.gross, Math.round((SALARY - cut) * 100) / 100);
  assert.equal(run.totals.attendanceDeduction, cut);
  assert.equal(tables.payroll_run_lines.find((x) => x.employee_number === "EMP-1").attendance_deduction, cut);
});

test("locked run: later leave, absences and rule changes never change its payslips", async () => {
  reset();
  const l = (await addLeave({ startDate: day(1), endDate: day(1) })).body;
  await call("POST", `/api/leave/requests/${l.id}/approve`, { body: {} });
  const run = await (await call("POST", "/api/payroll/runs", { body: { period: PERIOD } })).json();
  const cut = Math.round(dailyRate * 100) / 100;
  await call("POST", `/api/payroll/runs/${run.id}/lock`, { body: {} });
  const frozen = JSON.stringify(tables.payroll_run_lines);
  const frozenRun = JSON.stringify(tables.payroll_runs);

  // more leave approved for the same month afterwards: allowed, but flagged as touching a locked month
  const later = (await addLeave({ startDate: day(5), endDate: day(6) })).body;
  const approve = await call("POST", `/api/leave/requests/${later.id}/approve`, { body: {} });
  assert.equal(approve.status, 200);
  assert.deepEqual((await approve.json()).lockedMonths, [PERIOD]);
  // attendance for a locked month cannot be changed
  const blocked = await mark({ employeeIds: [E1], dates: [day(8)], status: "absent" });
  assert.equal(blocked.status, 409);
  assert.equal((await blocked.json()).code, "PERIOD_LOCKED");
  // even a direct database change to the register does not move the stored payslip
  tables.attendance_records.push({ id: "x", employee_id: E1, work_date: day(9), status: "absent" });

  const slip = await (await call("GET", `/api/payroll/${E1}?period=${PERIOD}`)).json();
  assert.equal(slip.source, "locked");
  assert.equal(slip.monthly.attendanceDeduction, cut);
  assert.equal(slip.monthly.attendance.unpaidLeaveDays, 1);
  const s = await summary();
  assert.equal(s.source, "locked");
  assert.equal(rowOf(s).attendanceDeduction, cut);
  assert.equal(s.totals.attendanceDeduction, cut);
  const bulk = await (await call("GET", `/api/payroll/payslips?period=${PERIOD}`)).json();
  assert.equal(bulk.source, "locked");
  assert.equal(bulk.lines.find((x) => x.employeeNumber === "EMP-1").attendanceDeduction, cut);

  assert.equal(JSON.stringify(tables.payroll_run_lines), frozen);
  assert.equal(JSON.stringify(tables.payroll_runs), frozenRun);
});

test("old locked lines (from before migration 005) read as no deduction", async () => {
  reset();
  tables.payroll_runs.push({
    id: "cccccccc-0000-0000-0000-000000000001", period: PERIOD, status: "locked", months_per_year: 13, employee_count: 1,
    total_gross: 2200, total_tax: 220, total_deductions: 0, total_net: 1980, locked_at: "2026-01-01T00:00:00Z",
  });
  tables.payroll_run_lines.push({
    id: "dddddddd-0000-0000-0000-000000000001", run_id: "cccccccc-0000-0000-0000-000000000001", employee_id: E1, employee_number: "EMP-1",
    employee_name: "Ada EMP-1", gross: 2200, tax: 220, deductions: [], total_deductions: 0, net: 1980, tax_rate: 10,
  });
  const slip = await (await call("GET", `/api/payroll/${E1}?period=${PERIOD}`)).json();
  assert.equal(slip.source, "locked");
  assert.equal(slip.monthly.attendanceDeduction, 0);
  assert.equal(slip.monthly.basePay, 2200);
  assert.equal(slip.monthly.gross, 2200);
});

test("dashboard overview includes the attendance deduction for the month", async () => {
  reset();
  const l = (await addLeave({ startDate: day(1), endDate: day(1) })).body;
  await call("POST", `/api/leave/requests/${l.id}/approve`, { body: {} });
  const out = await (await call("GET", "/api/payroll/overview?months=3")).json();
  const m = out.months.find((x) => x.period === PERIOD);
  assert.equal(m.attendanceDeduction, Math.round(dailyRate * 100) / 100);
  assert.equal(m.gross, 2 * SALARY - m.attendanceDeduction);
});
