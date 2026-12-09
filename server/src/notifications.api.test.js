// API tests for notifications (the bell) and notification emails: who is told about what, privacy between logins,
// read/unread, the per-login email opt-out, and the read-only demo accounts. No real email is ever sent (fake sender).
import test, { before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import { installFakeSupabase } from "./testSupport/fakeSupabase.js";

process.env.NODE_ENV = "test";
process.env.SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "sb_secret_test";
process.env.JWT_SECRET = "test-secret";
process.env.MAIL_PROVIDER = "fake";
process.env.MAIL_RETRY_DELAYS_MS = "0,0";
process.env.CLIENT_URL = "https://app.example.test";

const ADMIN = "22222222-2222-2222-2222-222222222222";
const ADMIN2 = "22222222-2222-2222-2222-222222222224";
const HR = "22222222-2222-2222-2222-222222222223";
const OFFHR = "22222222-2222-2222-2222-222222222225"; // deactivated HR
const VIEWER = "11111111-1111-1111-1111-111111111111";
const U1 = "33333333-3333-3333-3333-333333333331"; // Ada
const U2 = "33333333-3333-3333-3333-333333333332"; // Bayo (email notifications off)
const UDEMO = "33333333-3333-3333-3333-333333333339";
const E1 = "eeeeeeee-0000-0000-0000-000000000001";
const E2 = "eeeeeeee-0000-0000-0000-000000000002";
const E4 = "eeeeeeee-0000-0000-0000-000000000004";
const MISSING = "99999999-9999-9999-9999-999999999999";
const DRAFT = "dddddddd-0000-0000-0000-000000000002";

const POSITION = { id: "aaaaaaaa-0000-0000-0000-000000000001", title: "Cashier", department: "Retail" };
const employee = (id, number, email) => ({
  id, employee_number: number, first_name: "Staff", last_name: number, email, phone: null, position_id: POSITION.id, position: POSITION,
  hire_date: "2020-01-01T00:00:00Z", is_active: true, base_salary: 1000, tax_rate: 10, created_at: "2020-01-01T00:00:00Z",
});
const line = (runId, empId, number) => ({
  id: `line-${runId}-${number}`, run_id: runId, employee_id: empId, employee_number: number, employee_name: `Staff ${number}`, position_title: "Cashier", department: "Retail",
  hire_date: "2020-01-01T00:00:00Z", tax_rate: 10, gross: 1000, tax: 100, deductions: [], total_deductions: 0, net: 900, working_days: 22, unpaid_leave_days: 0, absent_days: 0, daily_rate: 0, attendance_deduction: 0,
});

const addDaysStr = (s, n) => new Date(Date.parse(`${s}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const nextMonday = (from) => { let d = from; while (new Date(`${d}T00:00:00Z`).getUTCDay() !== 1) d = addDaysStr(d, 1); return d; };
const START = nextMonday(addDaysStr(new Date().toISOString().slice(0, 10), 40));
const END = addDaysStr(START, 2);
const TYPE = "bbbbbbbb-0000-0000-0000-000000000001";

const tables = {};
const reset = () => {
  for (const k of Object.keys(tables)) delete tables[k];
  Object.assign(tables, {
    users: [
      { id: ADMIN, email: "boss@example.com" }, { id: ADMIN2, email: "boss2@example.com" }, { id: HR, email: "hr@example.com" }, { id: OFFHR, email: "offhr@example.com" },
      { id: VIEWER, email: "demo@payrollpro.example" }, { id: U1, email: "ada@example.com" }, { id: U2, email: "bayo@example.com" }, { id: UDEMO, email: "demo.employee@payrollpro.example" },
    ],
    roles: [
      { id: "r1", user_id: ADMIN, role: "admin" }, { id: "r1b", user_id: ADMIN2, role: "admin" }, { id: "r2", user_id: HR, role: "hr" }, { id: "r2b", user_id: OFFHR, role: "hr" },
      { id: "r3", user_id: VIEWER, role: "viewer" }, { id: "r4", user_id: U1, role: "employee" }, { id: "r5", user_id: U2, role: "employee" }, { id: "r6", user_id: UDEMO, role: "employee" },
    ],
    staff_accounts: [{ id: "s1", user_id: OFFHR, is_active: false, must_change_password: false }],
    employees: [employee(E1, "EMP-1", "ada.work@example.com"), employee(E2, "EMP-2", "bayo.work@example.com"), employee(E4, "EMP-4", "dayo@example.com")],
    employee_accounts: [
      { id: "a1", user_id: U1, employee_id: E1, is_active: true, must_change_password: false, is_demo: false },
      { id: "a2", user_id: U2, employee_id: E2, is_active: true, must_change_password: false, is_demo: false },
      { id: "a4", user_id: UDEMO, employee_id: E4, is_active: true, must_change_password: false, is_demo: true },
    ],
    notification_preferences: [{ user_id: U2, email_notifications: false, email_payslips: true }],
    notifications: [], email_jobs: [], audit_log: [], employee_deductions: [], salary_history: [], attendance_records: [], leave_requests: [],
    leave_types: [{ id: TYPE, name: "Annual Leave", is_paid: true, default_days: 20, is_active: true, created_at: "2026-01-01T00:00:00Z" }],
    positions: [POSITION],
    payroll_runs: [
      { id: DRAFT, period: "2026-02", status: "draft", months_per_year: 12, employee_count: 3, total_gross: 1, total_tax: 1, total_deductions: 1, total_net: 1, created_by_email: "boss@example.com" },
    ],
    payroll_run_lines: [line(DRAFT, E1, "EMP-1"), line(DRAFT, E2, "EMP-2"), line(DRAFT, E4, "EMP-4")],
  });
};

let fake, server, base, mailer, queue, mailerModule;
before(async () => {
  reset();
  fake = installFakeSupabase(tables, { unique: { payroll_runs: [["period"]], users: [["email"]] } });
  const { default: app } = await import("./app.js");
  mailerModule = await import("./mail/mailer.js");
  queue = await import("./mail/queue.js");
  await new Promise((r) => (server = app.listen(0, r)));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  fake.restore();
  server.close();
});
beforeEach(() => {
  reset();
  process.env.MAIL_PROVIDER = "fake";
  mailerModule.resetMailer();
  mailer = mailerModule.getMailer();
  mailer.outbox.length = 0;
});

const cookie = (id) => `token=${jwt.sign({ id }, process.env.JWT_SECRET)}`;
const call = (method, path, { as, body } = {}) =>
  fetch(base + path, { method, headers: { "Content-Type": "application/json", ...(as ? { Cookie: cookie(as) } : {}) }, body: body ? JSON.stringify(body) : undefined });
const mine = async (as, query = "") => (await call("GET", `/api/notifications${query}`, { as })).json();
const kindsFor = (userId) => tables.notifications.filter((n) => n.user_id === userId).map((n) => n.kind);
const requestLeave = (as = U1) => call("POST", "/api/me/leave/requests", { as, body: { leaveTypeId: TYPE, startDate: START, endDate: END, reason: "Holiday" } });

test("logged out: every notification route answers 401", async () => {
  for (const [method, path] of [["GET", "/api/notifications"], ["GET", "/api/notifications/unread-count"], ["GET", "/api/notifications/preferences"], ["PUT", "/api/notifications/preferences"], ["POST", "/api/notifications/read-all"], ["POST", `/api/notifications/${MISSING}/read`]]) {
    assert.equal((await call(method, path)).status, 401, `${method} ${path}`);
  }
});

test("a leave request in the portal tells every active admin and HR login, nobody else", async () => {
  assert.equal((await requestLeave()).status, 201);
  assert.deepEqual(kindsFor(ADMIN), ["leave_requested"]);
  assert.deepEqual(kindsFor(ADMIN2), ["leave_requested"]);
  assert.deepEqual(kindsFor(HR), ["leave_requested"]);
  assert.deepEqual(kindsFor(OFFHR), [], "a deactivated login is not told");
  assert.deepEqual(kindsFor(VIEWER), [], "the demo viewer only sees seeded notifications");
  assert.deepEqual(kindsFor(U1), [], "the employee is not told about their own request");
  assert.deepEqual(kindsFor(U2), []);
  const n = tables.notifications.find((x) => x.user_id === ADMIN);
  assert.equal(n.title, "New leave request from Staff EMP-1");
  assert.match(n.body, /Annual Leave/);
  assert.equal(n.link, "/leave");
  assert.equal(n.read_at, null);
});

test("approving or rejecting tells the employee, with the note; the rest of the company is not told", async () => {
  const created = await (await requestLeave()).json();
  tables.notifications.length = 0;
  const res = await call("POST", `/api/leave/requests/${created.id}/approve`, { as: ADMIN, body: { note: "Enjoy" } });
  assert.equal(res.status, 200);
  assert.deepEqual(kindsFor(U1), ["leave_decided"]);
  const n = tables.notifications.find((x) => x.user_id === U1);
  assert.equal(n.title, "Your leave was approved");
  assert.match(n.body, /Note: Enjoy/);
  assert.equal(n.link, "/portal/leave");
  assert.equal(tables.notifications.length, 1);

  const second = await (await requestLeave(U2)).json();
  tables.notifications.length = 0;
  await call("POST", `/api/leave/requests/${second.id}/reject`, { as: HR, body: {} });
  assert.equal(tables.notifications.find((x) => x.user_id === U2).title, "Your leave request was not approved");
});

test("bulk approval tells each employee once", async () => {
  const a = await (await requestLeave(U1)).json();
  const b = await (await requestLeave(U2)).json();
  tables.notifications.length = 0;
  const res = await call("POST", "/api/leave/requests/bulk", { as: ADMIN, body: { action: "approve", ids: [a.id, b.id] } });
  assert.equal(res.status, 200);
  assert.deepEqual(kindsFor(U1), ["leave_decided"]);
  assert.deepEqual(kindsFor(U2), ["leave_decided"]);
});

test("notification emails: sent to people who have not opted out, with a link, never to the opted-out", async () => {
  await requestLeave();
  const created = await (await requestLeave(U2)).json();
  await queue.drain();
  const staffMails = mailer.outbox.filter((m) => /New leave request/.test(m.subject));
  // two requests were made (Ada's and Bayo's), so each of the three staff logins got two emails
  const perPerson = Object.fromEntries(["boss@example.com", "boss2@example.com", "hr@example.com"].map((e) => [e, staffMails.filter((m) => m.to.email === e).length]));
  assert.deepEqual(perPerson, { "boss@example.com": 2, "boss2@example.com": 2, "hr@example.com": 2 });
  assert.equal(staffMails.length, 6);
  assert.match(staffMails[0].text, /https:\/\/app\.example\.test\/leave/);

  mailer.outbox.length = 0;
  await call("POST", `/api/leave/requests/${created.id}/approve`, { as: ADMIN, body: {} });
  await queue.drain();
  assert.equal(mailer.outbox.length, 0, "Bayo turned notification emails off: the bell still shows it, no email");
  assert.deepEqual(kindsFor(U2).filter((k) => k === "leave_decided"), ["leave_decided"]);

  // Ada has them on: the email goes to the address on her employee record
  const mine1 = tables.leave_requests.find((r) => r.employee_id === E1);
  await call("POST", `/api/leave/requests/${mine1.id}/approve`, { as: ADMIN, body: {} });
  await queue.drain();
  assert.equal(mailer.outbox.length, 1);
  assert.equal(mailer.outbox[0].to.email, "ada.work@example.com");
  assert.equal(mailer.outbox[0].subject, "Your leave was approved");
});

test("a staff login can opt out of notification emails too", async () => {
  await call("PUT", "/api/notifications/preferences", { as: HR, body: { emailNotifications: false } });
  await requestLeave();
  await queue.drain();
  assert.equal(mailer.outbox.some((m) => m.to.email === "hr@example.com"), false);
  assert.deepEqual(kindsFor(HR), ["leave_requested"], "still in the bell");
});

test("locking a payroll run tells the other admins and HR, and tells employees their payslip is ready", async () => {
  const res = await call("POST", `/api/payroll/runs/${DRAFT}/lock`, { as: ADMIN });
  assert.equal(res.status, 200);
  assert.deepEqual(kindsFor(ADMIN), [], "the person who locked it is not told");
  assert.deepEqual(kindsFor(ADMIN2), ["run_locked"]);
  assert.deepEqual(kindsFor(HR), ["run_locked"]);
  assert.deepEqual(kindsFor(U1), ["payslip_ready"]);
  assert.deepEqual(kindsFor(U2), ["payslip_ready"]);
  assert.deepEqual(kindsFor(UDEMO), [], "the demo employee gets none");
  const n = tables.notifications.find((x) => x.user_id === U1);
  assert.equal(n.title, "Your payslip for February 2026 is ready");
  assert.equal(n.link, "/portal/payslips");
  assert.equal(tables.notifications.find((x) => x.user_id === HR).link, `/payroll-runs/${DRAFT}`);
  await queue.drain();
  assert.equal(mailer.outbox.some((m) => /payslip for February/.test(m.subject)), false, "payslip_ready is in-app only: the payslip email is the email");
  assert.ok(mailer.outbox.some((m) => m.to.email === "hr@example.com" && /was locked/.test(m.subject)));
});

test("the list, unread count, mark read and mark all read work on the login's own messages only", async () => {
  await requestLeave();
  await requestLeave(U2);
  const list = await mine(ADMIN);
  assert.equal(list.total, 2);
  assert.equal(list.unread, 2);
  assert.equal(list.available, true);
  assert.equal((await (await call("GET", "/api/notifications/unread-count", { as: ADMIN })).json()).count, 2);
  assert.equal((await (await call("GET", "/api/notifications/unread-count", { as: U1 })).json()).count, 0);

  const first = list.items[0];
  const read = await call("POST", `/api/notifications/${first.id}/read`, { as: ADMIN });
  assert.equal(read.status, 200);
  const readBody = await read.json();
  assert.ok(readBody.readAt);
  assert.equal(readBody.unread, 1);
  assert.equal((await mine(ADMIN, "?unread=true")).total, 1);

  // somebody else's notification looks like a missing one and is untouched
  assert.equal((await call("POST", `/api/notifications/${first.id}/read`, { as: HR })).status, 404);
  assert.equal((await call("POST", `/api/notifications/${MISSING}/read`, { as: ADMIN })).status, 404);
  assert.equal((await call("POST", "/api/notifications/not-an-id/read", { as: ADMIN })).status, 404);
  assert.equal(tables.notifications.filter((n) => n.user_id === HR && n.read_at).length, 0);

  const all = await (await call("POST", "/api/notifications/read-all", { as: ADMIN })).json();
  assert.equal(all.marked, 1);
  assert.equal((await mine(ADMIN)).unread, 0);
  assert.equal((await mine(HR)).unread, 2, "HR's own messages are untouched");
});

test("lists are newest first and page", async () => {
  tables.notifications.push(...[1, 2, 3].map((n) => ({ id: `00000000-0000-0000-0000-00000000000${n}`, user_id: U1, kind: "payslip_ready", title: `n${n}`, body: null, link: null, read_at: null, created_at: `2026-01-0${n}T00:00:00.000Z` })));
  const page1 = await mine(U1, "?pageSize=2");
  assert.deepEqual(page1.items.map((n) => n.title), ["n3", "n2"]);
  assert.equal(page1.total, 3);
  assert.deepEqual((await mine(U1, "?pageSize=2&page=2")).items.map((n) => n.title), ["n1"]);
  for (const bad of ["page=0", "pageSize=0", "pageSize=51", "page=x", "unread=maybe"]) assert.equal((await call("GET", `/api/notifications?${bad}`, { as: U1 })).status, 400, bad);
});

test("preferences: defaults are on, a change is saved, bad input is refused, and the change is audited", async () => {
  assert.deepEqual(await (await call("GET", "/api/notifications/preferences", { as: U1 })).json(), { emailNotifications: true, emailPayslips: true });
  const res = await call("PUT", "/api/notifications/preferences", { as: U1, body: { emailPayslips: false } });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { emailNotifications: true, emailPayslips: false });
  assert.deepEqual(await (await call("GET", "/api/notifications/preferences", { as: U1 })).json(), { emailNotifications: true, emailPayslips: false });
  assert.equal((await call("PUT", "/api/notifications/preferences", { as: U1, body: {} })).status, 400);
  assert.equal((await call("PUT", "/api/notifications/preferences", { as: U1, body: { emailPayslips: "no" } })).status, 400);
  const audit = tables.audit_log.filter((a) => a.action === "notification.preferences");
  assert.equal(audit.length, 1);
  assert.match(audit[0].summary, /payslip emails off/);
  // saving the same value again changes nothing and logs nothing
  await call("PUT", "/api/notifications/preferences", { as: U1, body: { emailPayslips: false } });
  assert.equal(tables.audit_log.filter((a) => a.action === "notification.preferences").length, 1);
});

test("an employee's payslip opt-out is respected by the payslip email", async () => {
  tables.payroll_runs[0].status = "locked";
  tables.payroll_runs[0].locked_at = "2026-03-01T00:00:00Z";
  await call("PUT", "/api/notifications/preferences", { as: U1, body: { emailPayslips: false } });
  const res = await call("POST", `/api/payroll/runs/${DRAFT}/email-payslips`, { as: ADMIN, body: {} });
  const body = await res.json();
  assert.equal(body.optedOut, 1);
  assert.equal(body.queued, 2);
});

test("the demo viewer and the demo employee can read their bell but not change anything", async () => {
  tables.notifications.push({ id: "00000000-0000-0000-0000-0000000000a1", user_id: VIEWER, kind: "run_locked", title: "Seeded", body: null, link: null, read_at: null, created_at: "2026-01-01T00:00:00.000Z" });
  tables.notifications.push({ id: "00000000-0000-0000-0000-0000000000a2", user_id: UDEMO, kind: "payslip_ready", title: "Seeded", body: null, link: null, read_at: null, created_at: "2026-01-01T00:00:00.000Z" });
  for (const [as, id] of [[VIEWER, "00000000-0000-0000-0000-0000000000a1"], [UDEMO, "00000000-0000-0000-0000-0000000000a2"]]) {
    assert.equal((await mine(as)).unread, 1);
    for (const [method, path, body] of [["POST", `/api/notifications/${id}/read`], ["POST", "/api/notifications/read-all"], ["PUT", "/api/notifications/preferences", { emailNotifications: false }]]) {
      const res = await call(method, path, { as, body });
      assert.equal(res.status, 403, `${method} ${path}`);
      assert.equal((await res.json()).code, "DEMO_READ_ONLY");
    }
  }
  assert.equal(tables.notifications.filter((n) => n.read_at).length, 0);
});

test("deactivated logins and logins without a role are refused; employees with a temporary password too", async () => {
  assert.equal((await call("GET", "/api/notifications", { as: OFFHR })).status, 403);
  assert.equal((await (await call("GET", "/api/notifications", { as: OFFHR })).json()).code, "ACCOUNT_DISABLED");
  assert.equal((await call("GET", "/api/notifications", { as: MISSING })).status, 403);
  tables.employee_accounts[0].must_change_password = true;
  assert.equal((await (await call("GET", "/api/notifications", { as: U1 })).json()).code, "PASSWORD_CHANGE_REQUIRED");
  tables.employee_accounts[0].must_change_password = false;
  tables.employee_accounts[0].is_active = false;
  assert.equal((await (await call("GET", "/api/notifications", { as: U1 })).json()).code, "ACCOUNT_DISABLED");
});

test("a failing notification never breaks the action that caused it", async () => {
  const realFetch = globalThis.fetch;
  // simulate a database error on the notifications table only
  globalThis.fetch = async (input, init) => {
    if (String(input?.url ?? input).includes("/rest/v1/notifications")) return new Response(JSON.stringify({ code: "XX000", message: "boom" }), { status: 500, headers: { "Content-Type": "application/json" } });
    return realFetch(input, init);
  };
  try {
    const res = await requestLeave();
    assert.equal(res.status, 201, "the leave request still succeeds");
  } finally {
    globalThis.fetch = realFetch;
  }
});
