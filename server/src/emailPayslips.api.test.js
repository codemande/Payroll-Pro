// API tests for emailing payslips: who may send them, what is sent (a PDF and no money figures in the body), the queue with
// its send log (sent / failed / retried), the daily limit, opt-outs and the fake (demo) sender. Supabase is the in-memory
// fake and no real email is ever sent: the mail sender is the fake one (mail/mailer.js).
import test, { before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import { installFakeSupabase } from "./testSupport/fakeSupabase.js";

process.env.NODE_ENV = "test";
process.env.SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "sb_secret_test";
process.env.JWT_SECRET = "test-secret";
process.env.MAIL_PROVIDER = "fake";
process.env.MAIL_RETRY_DELAYS_MS = "0,0"; // retries are due immediately in tests
process.env.CLIENT_URL = "https://app.example.test";
process.env.MAIL_SENDER_EMAIL = "payroll@example.test";

const ADMIN = "22222222-2222-2222-2222-222222222222";
const HR = "22222222-2222-2222-2222-222222222223";
const VIEWER = "11111111-1111-1111-1111-111111111111";
const U1 = "33333333-3333-3333-3333-333333333331"; // Ada's portal login
const U2 = "33333333-3333-3333-3333-333333333332"; // Bayo's portal login (opted out of payslip emails)
const E = (n) => `eeeeeeee-0000-0000-0000-00000000000${n}`;
const E1 = E(1); // normal
const E2 = E(2); // opted out
const E3 = E(3); // no email address
const E4 = E(4); // normal, no portal login
const E5 = E(5); // address that always fails (permanent)
const E6 = E(6); // address that fails once (temporary)
const RUN = "dddddddd-0000-0000-0000-000000000001"; // locked
const DRAFT = "dddddddd-0000-0000-0000-000000000002";
const MISSING = "99999999-9999-9999-9999-999999999999";

const POSITION = { id: "aaaaaaaa-0000-0000-0000-000000000001", title: "Cashier", department: "Retail" };
const employee = (id, number, email, o = {}) => ({
  id, employee_number: number, first_name: "Staff", last_name: number, email, phone: null, position_id: POSITION.id, position: POSITION,
  hire_date: "2020-01-01T00:00:00Z", is_active: true, base_salary: 1000, tax_rate: 10, created_at: "2020-01-01T00:00:00Z", ...o,
});
const line = (runId, empId, number, o = {}) => ({
  id: `line-${runId}-${number}`, run_id: runId, employee_id: empId, employee_number: number, employee_name: `Staff ${number}`, position_title: "Cashier", department: "Retail",
  hire_date: "2020-01-01T00:00:00Z", tax_rate: 10, gross: 1234.56, tax: 123.46, deductions: [{ name: "Pension", percentage: 5, amount: 61.73 }], total_deductions: 61.73, net: 1049.37,
  working_days: 22, unpaid_leave_days: 0, absent_days: 0, daily_rate: 0, attendance_deduction: 0, ...o,
});
const runRow = (id, period, status) => ({
  id, period, status, months_per_year: 12, employee_count: 6, total_gross: 1, total_tax: 1, total_deductions: 1, total_net: 1,
  locked_at: status === "locked" ? `${period}-28T10:00:00Z` : null, created_by_email: "boss@example.com", locked_by_email: status === "locked" ? "boss@example.com" : null,
});

const tables = {};
const reset = () => {
  for (const k of Object.keys(tables)) delete tables[k];
  Object.assign(tables, {
    users: [
      { id: ADMIN, email: "boss@example.com" },
      { id: HR, email: "hr@example.com" },
      { id: VIEWER, email: "demo@payrollpro.example" },
      { id: U1, email: "ada@example.com" },
      { id: U2, email: "bayo@example.com" },
    ],
    roles: [
      { id: "r1", user_id: ADMIN, role: "admin" },
      { id: "r2", user_id: HR, role: "hr" },
      { id: "r3", user_id: VIEWER, role: "viewer" },
      { id: "r4", user_id: U1, role: "employee" },
      { id: "r5", user_id: U2, role: "employee" },
    ],
    employees: [
      employee(E1, "EMP-1", "ada@example.com"), employee(E2, "EMP-2", "bayo@example.com"), employee(E3, "EMP-3", null),
      employee(E4, "EMP-4", "dayo@example.com"), employee(E5, "EMP-5", "nobody@fail.example"), employee(E6, "EMP-6", "maybe@flaky.example"),
    ],
    employee_accounts: [
      { id: "a1", user_id: U1, employee_id: E1, is_active: true, must_change_password: false, is_demo: false },
      { id: "a2", user_id: U2, employee_id: E2, is_active: true, must_change_password: false, is_demo: false },
    ],
    notification_preferences: [{ user_id: U2, email_notifications: true, email_payslips: false }],
    notifications: [],
    email_jobs: [],
    payroll_runs: [runRow(RUN, "2026-01", "locked"), runRow(DRAFT, "2026-02", "draft")],
    payroll_run_lines: [1, 2, 3, 4, 5, 6].map((n) => line(RUN, E(n), `EMP-${n}`)).concat([line(DRAFT, E1, "EMP-1")]),
    audit_log: [],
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
  delete process.env.MAIL_DAILY_LIMIT;
  mailerModule.resetMailer();
  mailer = mailerModule.getMailer();
  mailer.outbox.length = 0;
  mailer.flaky.clear();
});

const cookie = (id) => `token=${jwt.sign({ id }, process.env.JWT_SECRET)}`;
const call = (method, path, { as, body } = {}) =>
  fetch(base + path, { method, headers: { "Content-Type": "application/json", ...(as ? { Cookie: cookie(as) } : {}) }, body: body ? JSON.stringify(body) : undefined });
const send = (id = RUN, { as = ADMIN, body = {} } = {}) => call("POST", `/api/payroll/runs/${id}/email-payslips`, { as, body });
const status = async (id = RUN, as = ADMIN) => (await call("GET", `/api/payroll/runs/${id}/email-status`, { as })).json();
const jobsOf = () => tables.email_jobs.filter((j) => j.kind === "payslip");
const stateOf = (st, employeeId) => st.employees.find((e) => e.employeeId === employeeId);

test("logged out: every email route answers 401", async () => {
  for (const [method, path] of [
    ["GET", "/api/email/status"], ["GET", "/api/email/jobs"], ["GET", `/api/email/jobs/${MISSING}`], ["POST", `/api/email/jobs/${MISSING}/retry`], ["POST", "/api/email/test"],
    ["GET", `/api/payroll/runs/${RUN}/email-status`], ["POST", `/api/payroll/runs/${RUN}/email-payslips`],
  ]) {
    assert.equal((await call(method, path)).status, 401, `${method} ${path}`);
  }
});

test("roles: admin and HR can email payslips, the viewer is read-only, employees are refused", async () => {
  assert.equal((await send(RUN, { as: VIEWER })).status, 403);
  assert.equal((await (await send(RUN, { as: VIEWER })).json()).code, "DEMO_READ_ONLY");
  assert.equal((await send(RUN, { as: U1 })).status, 403);
  assert.equal((await call("GET", "/api/email/status", { as: U1 })).status, 403);
  assert.equal((await send(RUN, { as: HR })).status, 202);
  assert.equal(jobsOf().length > 0, true);
  // the viewer may look at the status, the HR and admin too
  assert.equal((await call("GET", `/api/payroll/runs/${RUN}/email-status`, { as: VIEWER })).status, 200);
  // only an administrator sends the test email
  assert.equal((await call("POST", "/api/email/test", { as: HR })).status, 403);
  assert.equal((await call("POST", "/api/email/test", { as: VIEWER })).status, 403);
});

test("a draft run cannot be emailed (409 RUN_NOT_LOCKED), a missing run is 404", async () => {
  const res = await send(DRAFT);
  assert.equal(res.status, 409);
  assert.equal((await res.json()).code, "RUN_NOT_LOCKED");
  assert.equal((await send(MISSING)).status, 404);
  assert.equal((await send("not-an-id")).status, 404);
  assert.equal(jobsOf().length, 0);
});

test("emailing a locked run queues one email per employee with an address, skipping opt-outs and missing addresses", async () => {
  const res = await send();
  assert.equal(res.status, 202);
  const body = await res.json();
  assert.deepEqual({ queued: body.queued, noEmail: body.noEmail, optedOut: body.optedOut, alreadySent: body.alreadySent }, { queued: 4, noEmail: 1, optedOut: 1, alreadySent: 0 });
  assert.equal(tables.email_jobs.every((j) => j.status === "queued"), true, "nothing is sent until the queue runs");
  assert.equal(mailer.outbox.length, 0);

  const before = await status();
  assert.equal(stateOf(before, E1).state, "queued");
  assert.equal(stateOf(before, E3).state, "no_email");
  assert.equal(stateOf(before, E2).state, "opted_out");

  const result = await queue.drain();
  assert.equal(result.sent, 3, "E1, E4 and the flaky one after its retry");
  const after = await status();
  assert.equal(stateOf(after, E1).state, "sent");
  assert.equal(stateOf(after, E4).state, "sent");
  assert.equal(stateOf(after, E5).state, "failed");
  assert.match(stateOf(after, E5).lastError, /fake sender was told to fail/);
  assert.equal(stateOf(after, E6).state, "sent");
  assert.equal(stateOf(after, E6).attempts, 2, "the temporary failure was retried");
  assert.deepEqual(after.summary, { total: 6, sent: 3, queued: 0, sending: 0, failed: 1, notSent: 0, noEmail: 1, optedOut: 1 });
});

test("the email has the payslip as a PDF attachment and no money figures in the words", async () => {
  await send(RUN, { body: { employeeIds: [E1] } });
  await queue.drain();
  assert.equal(mailer.outbox.length, 1);
  const mail = mailer.outbox[0];
  assert.equal(mail.to.email, "ada@example.com");
  assert.equal(mail.subject, "Your payslip for January 2026");
  assert.equal(mail.attachments.length, 1);
  assert.equal(mail.attachments[0].name, "payslip-EMP-1-2026-01.pdf");
  assert.ok(mail.attachments[0].bytes > 1500);
  assert.doesNotMatch(mail.text, /\d[\d,]*\.\d\d/, "no amounts in the body");
  assert.match(mail.text, /https:\/\/app\.example\.test\/portal\/payslips/);
  const job = jobsOf()[0];
  assert.equal(job.provider, "fake");
  assert.equal(job.preview.attachments[0].name, "payslip-EMP-1-2026-01.pdf", "the fake sender keeps a copy for the UI");
});

test("clicking again does not email twice; failed ones go again; resend sends the sent ones again", async () => {
  await send();
  await queue.drain();
  const sentBefore = mailer.outbox.length;

  const again = await (await send()).json();
  assert.equal(again.alreadySent, 3);
  assert.equal(again.queued, 1, "only the failed one is queued again");
  await queue.drain();
  assert.equal(mailer.outbox.length, sentBefore, "the failed address still fails, nobody was emailed twice");

  const resend = await (await send(RUN, { body: { resend: true } })).json();
  assert.equal(resend.queued, 4);
  await queue.drain();
  assert.equal(mailer.outbox.length, sentBefore + 2 + 1, "E1, E4 and E6 (flaky, already used its failure) again");
});

test("a double click cannot queue the same payslip twice while it is waiting", async () => {
  await send();
  const second = await (await send()).json();
  assert.equal(second.queued, 0);
  assert.equal(second.alreadyQueued, 4);
  assert.equal(jobsOf().length, 4);
});

test("choosing employees only emails those (and refuses bad input)", async () => {
  assert.equal((await send(RUN, { body: { employeeIds: [] } })).status, 400);
  assert.equal((await send(RUN, { body: { employeeIds: ["nope"] } })).status, 400);
  assert.equal((await send(RUN, { body: { resend: "yes" } })).status, 400);
  assert.equal((await send(RUN, { body: { employeeIds: [MISSING] } })).status, 404);
  const res = await (await send(RUN, { body: { employeeIds: [E4] } })).json();
  assert.equal(res.queued, 1);
  assert.deepEqual(jobsOf().map((j) => j.employee_id), [E4]);
});

test("a failed email can be retried from the log, and only failed ones", async () => {
  await send(RUN, { body: { employeeIds: [E5, E1] } });
  await queue.drain();
  const failed = tables.email_jobs.find((j) => j.employee_id === E5);
  const sent = tables.email_jobs.find((j) => j.employee_id === E1);
  assert.equal(failed.status, "failed");
  assert.equal((await call("POST", `/api/email/jobs/${sent.id}/retry`, { as: ADMIN })).status, 409);
  assert.equal((await call("POST", `/api/email/jobs/${MISSING}/retry`, { as: ADMIN })).status, 404);
  assert.equal((await call("POST", `/api/email/jobs/${failed.id}/retry`, { as: VIEWER })).status, 403);
  const res = await call("POST", `/api/email/jobs/${failed.id}/retry`, { as: HR });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).status, "queued");
  assert.equal(failed.attempts, 0);
  await queue.drain();
  assert.equal(failed.status, "failed", "it fails again for the same reason");
  assert.ok(tables.audit_log.some((a) => a.action === "email.retry"));
});

test("sending is audited once per click, with the counts", async () => {
  await send();
  const entries = tables.audit_log.filter((a) => a.action === "email.payslips_send");
  assert.equal(entries.length, 1);
  assert.equal(entries[0].entity_type, "payroll_run");
  assert.equal(entries[0].metadata.queued, 4);
  assert.equal(entries[0].metadata.noEmail, 1);
  assert.match(entries[0].summary, /Queued 4 payslip emails for January 2026/);
  assert.doesNotMatch(JSON.stringify(entries[0]), /ada@example\.com/, "no addresses in the audit log");
});

test("the email log lists jobs with filters; the viewer sees masked addresses", async () => {
  await send();
  await queue.drain();
  const all = await (await call("GET", "/api/email/jobs", { as: ADMIN })).json();
  assert.equal(all.total, 4, "E1, E4, E5 and the flaky E6 (its retry reuses the same row)");
  assert.equal(all.items[0].preview, undefined, "lists never carry the email copy");
  const failed = await (await call("GET", "/api/email/jobs?status=failed", { as: ADMIN })).json();
  assert.equal(failed.total, 1);
  const byRun = await (await call("GET", `/api/email/jobs?runId=${RUN}&kind=payslip&page=1&pageSize=2`, { as: HR })).json();
  assert.equal(byRun.items.length, 2);
  assert.equal(byRun.total, 4);
  for (const bad of ["status=nope", "kind=x", "runId=1", "page=0", "pageSize=1000"]) assert.equal((await call("GET", `/api/email/jobs?${bad}`, { as: ADMIN })).status, 400, bad);

  const viewerList = await (await call("GET", "/api/email/jobs", { as: VIEWER })).json();
  assert.ok(viewerList.items.every((j) => !j.toEmail.includes("example.com") || j.toEmail.includes("***")));
  const viewerStatus = await status(RUN, VIEWER);
  assert.ok(viewerStatus.employees.filter((e) => e.email).every((e) => e.email.includes("***")));

  const one = await (await call("GET", `/api/email/jobs/${tables.email_jobs.find((j) => j.status === "sent").id}`, { as: ADMIN })).json();
  assert.match(one.preview.text, /payslip/);
  assert.equal((await call("GET", `/api/email/jobs/${MISSING}`, { as: ADMIN })).status, 404);
});

test("status shows the sender mode: the fake sender says nothing is delivered", async () => {
  const s = await (await call("GET", "/api/email/status", { as: ADMIN })).json();
  assert.equal(s.provider, "fake");
  assert.equal(s.isFake, true);
  assert.equal(s.configured, true);
  assert.equal(s.dailyLimit, 300);
  assert.equal(s.available, true);
});

test("not set up: sending is refused with a clear message and nothing is queued", async () => {
  process.env.MAIL_PROVIDER = "off";
  mailerModule.resetMailer();
  const res = await send();
  assert.equal(res.status, 503);
  assert.equal((await res.json()).code, "EMAIL_NOT_CONFIGURED");
  assert.equal(tables.email_jobs.length, 0);
  const s = await (await call("GET", "/api/email/status", { as: ADMIN })).json();
  assert.equal(s.provider, "off");
  assert.equal(s.configured, false);
  assert.equal((await call("POST", "/api/email/test", { as: ADMIN })).status, 503);
});

test("the daily limit holds back the rest, which waits in the queue", async () => {
  process.env.MAIL_DAILY_LIMIT = "2";
  await send();
  const result = await queue.drain();
  assert.equal(result.sent, 2);
  assert.equal(result.deferred, true);
  const st = await status();
  assert.equal(st.summary.sent, 2);
  assert.equal(st.summary.queued + st.summary.failed >= 1, true);
  const s = await (await call("GET", "/api/email/status", { as: ADMIN })).json();
  assert.equal(s.sentToday, 2);
  assert.equal(s.dailyLimit, 2);
  // tomorrow: yesterday's sends no longer count
  for (const j of tables.email_jobs) if (j.sent_at) j.sent_at = "2020-01-01T00:00:00.000Z";
  const next = await queue.drain();
  assert.ok(next.sent >= 1);
});

test("a permanent provider error fails at once, a temporary one is retried and then given up on", async () => {
  const errors = [];
  const attempts = { n: 0 };
  mailerModule.setMailer({
    name: "brevo", isFake: false,
    async send() {
      attempts.n += 1;
      throw new mailerModule.MailError(errors[0].message, errors[0]);
    },
  });
  errors.push({ message: "Brevo refused the API key.", retryable: false, code: "BREVO_AUTH" });
  await send(RUN, { body: { employeeIds: [E1] } });
  await queue.drain();
  assert.equal(attempts.n, 1, "not retried");
  assert.equal(tables.email_jobs[0].status, "failed");
  assert.match(tables.email_jobs[0].last_error, /refused the API key/);

  reset();
  attempts.n = 0;
  errors[0] = { message: "Brevo is busy.", retryable: true, code: "BREVO_DOWN" };
  await send(RUN, { body: { employeeIds: [E1] } });
  await queue.drain();
  assert.equal(attempts.n, 3, "three tries");
  assert.equal(tables.email_jobs[0].status, "failed");
  assert.match(tables.email_jobs[0].last_error, /Gave up after 3 tries/);
  assert.equal(tables.email_jobs[0].provider, null);
  assert.equal(tables.email_jobs[0].preview, null, "the real sender never stores the email copy");
});

test("an unexpected crash while building the email fails the job instead of killing the worker", async () => {
  await send(RUN, { body: { employeeIds: [E1, E4] } });
  tables.payroll_run_lines = tables.payroll_run_lines.filter((l) => l.employee_id !== E1); // the stored line vanished
  await queue.drain();
  const e1 = tables.email_jobs.find((j) => j.employee_id === E1);
  assert.equal(e1.status, "failed");
  assert.match(e1.last_error, /payslip for this employee was not found/);
  assert.equal(tables.email_jobs.find((j) => j.employee_id === E4).status, "sent", "the others still went out");
});

test("jobs stuck in 'sending' after a crash are put back in the queue", async () => {
  await send(RUN, { body: { employeeIds: [E1] } });
  Object.assign(tables.email_jobs[0], { status: "sending", updated_at: "2020-01-01T00:00:00.000Z" });
  const EmailJob = (await import("./models/EmailJob.model.js")).default;
  assert.equal(await EmailJob.recoverStuck(), 1);
  await queue.drain();
  assert.equal(tables.email_jobs[0].status, "sent");
});

test("test email: goes to the administrator's own address; failures come back as 502 with the reason", async () => {
  const ok = await call("POST", "/api/email/test", { as: ADMIN });
  assert.equal(ok.status, 200);
  const body = await ok.json();
  assert.equal(body.to, "boss@example.com");
  assert.equal(body.isFake, true);
  assert.equal(mailer.outbox.at(-1).to.email, "boss@example.com");
  assert.ok(tables.audit_log.some((a) => a.action === "email.test"));

  mailerModule.setMailer({ name: "brevo", isFake: false, async send() { throw new mailerModule.MailError("Brevo refused the request: sender not valid.", { code: "BREVO_FORBIDDEN" }); } });
  process.env.BREVO_API_KEY = "xkeysib-test";
  const bad = await call("POST", "/api/email/test", { as: ADMIN });
  assert.equal(bad.status, 502);
  assert.match((await bad.json()).message, /sender not valid/);
  delete process.env.BREVO_API_KEY;
});
