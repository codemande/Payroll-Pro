// Emailing payslips and the email send log. The sending itself is the queue (mail/queue.js); this file decides WHO gets an
// email, records the jobs, and shows their status.
import { randomUUID } from "node:crypto";
import EmailJob, { publicJob } from "../models/EmailJob.model.js";
import PayrollRun from "../models/PayrollRun.model.js";
import Employee from "../models/Employee.model.js";
import PortalAccount from "../models/PortalAccount.model.js";
import NotificationPrefs from "../models/NotificationPrefs.model.js";
import User from "../models/User.model.js";
import Role from "../models/Role.model.js";
import { isUuid } from "../config/db.js";
import { sendDbError } from "../utils/httpErrors.js";
import { missingTable } from "../utils/missingTable.js";
import { recordAudit, maskEmail, monthLabel, employeeLabel } from "../utils/audit.js";
import { getMailer, mailConfigured, MailError } from "../mail/mailer.js";
import { dailyLimit, sender } from "../mail/config.js";
import { enqueue, startOfUtcDay } from "../mail/queue.js";
import { testEmail } from "../mail/templates.js";

const MIGRATION_MESSAGE = "Email is not set up in the database yet. Run migration 011_notifications_email.sql in Supabase.";
const fail = (res, error, fallback) => {
  if (missingTable(error)) return res.status(503).json({ message: MIGRATION_MESSAGE, code: "EMAIL_MIGRATION_MISSING" });
  return sendDbError(res, error, fallback);
};

const isViewer = async (req) => (await Role.roleOf(req.user.id).catch(() => null)) === "viewer";
const hide = (email, viewer) => (viewer && email ? maskEmail(email) : email ?? null);

// What the screens need to know about email on this server
const mailInfo = async (viewer) => {
  const mailer = getMailer();
  const from = sender();
  const info = {
    provider: mailer.name, // brevo | fake | off
    isFake: mailer.isFake,
    configured: mailConfigured(),
    senderName: from.name,
    senderEmail: mailer.isFake ? null : hide(from.email || null, viewer),
    dailyLimit: dailyLimit(),
    sentToday: 0,
    counts: { queued: 0, sending: 0, sent: 0, failed: 0 },
    available: true,
  };
  try {
    info.sentToday = await EmailJob.sentSinceAllCompanies(startOfUtcDay()); // the daily limit is shared by all companies
    info.counts = await EmailJob.countByStatus();
  } catch (error) {
    if (!missingTable(error)) throw error;
    info.available = false;
  }
  return info;
};

// GET /api/email/status
export const getStatus = async (req, res) => {
  try {
    res.json(await mailInfo(await isViewer(req)));
  } catch (error) {
    fail(res, error, "Failed to load the email status");
  }
};

const STATUSES = ["queued", "sending", "sent", "failed"];
const KINDS = ["payslip", "notification", "test"];

// GET /api/email/jobs?kind=&status=&runId=&page=&pageSize=
export const listJobs = async (req, res) => {
  try {
    const { kind, status, runId } = req.query;
    if (kind !== undefined && !KINDS.includes(kind)) return res.status(400).json({ message: `kind must be one of: ${KINDS.join(", ")}` });
    if (status !== undefined && !STATUSES.includes(status)) return res.status(400).json({ message: `status must be one of: ${STATUSES.join(", ")}` });
    if (runId !== undefined && !isUuid(runId)) return res.status(400).json({ message: "runId is not valid" });
    const page = Number(req.query.page ?? 1);
    const pageSize = Number(req.query.pageSize ?? 25);
    if (!Number.isInteger(page) || page < 1 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) return res.status(400).json({ message: "page must be 1 or more and pageSize between 1 and 100" });
    const viewer = await isViewer(req);
    const { items, total } = await EmailJob.list({ kind, status, runId, page, pageSize });
    res.json({ items: items.map((j) => ({ ...publicJob(j), toEmail: hide(j.toEmail, viewer) })), total, page, pageSize });
  } catch (error) {
    fail(res, error, "Failed to load the email log");
  }
};

// GET /api/email/jobs/:id -> one job; with the copy of the email when the fake (demo) sender sent it
export const getJob = async (req, res) => {
  try {
    const job = await EmailJob.findById(req.params.id);
    if (!job) return res.status(404).json({ message: "Email not found" });
    const viewer = await isViewer(req);
    const out = publicJob(job, { withPreview: true });
    res.json({ ...out, toEmail: hide(job.toEmail, viewer) });
  } catch (error) {
    fail(res, error, "Failed to load the email");
  }
};

// POST /api/email/jobs/:id/retry -> failed -> queued again
export const retryJob = async (req, res) => {
  try {
    if (!mailConfigured()) return res.status(503).json({ message: "Email is not set up on this server.", code: "EMAIL_NOT_CONFIGURED" });
    const job = await EmailJob.findById(req.params.id);
    if (!job) return res.status(404).json({ message: "Email not found" });
    if (job.status !== "failed") return res.status(409).json({ message: `Only failed emails can be retried. This one is ${job.status}.`, code: "JOB_NOT_FAILED" });
    const retried = await EmailJob.retryFailed(job.id);
    if (!retried) return res.status(409).json({ message: "This email was just retried by somebody else.", code: "JOB_NOT_FAILED" });
    await recordAudit(req, {
      action: "email.retry", entityType: "email", entityId: job.id, entityLabel: job.subject, employeeId: job.employeeId,
      summary: `Queued a failed email again: ${job.subject}`, metadata: { kind: job.kind, period: job.period },
    });
    await enqueue([]); // wake the worker
    res.json(publicJob(retried));
  } catch (error) {
    fail(res, error, "Failed to retry the email");
  }
};

// POST /api/email/test -> sends a test email to the signed-in administrator's own address right now (not queued), so the
// Brevo key and verified sender can be checked. Answers 502 with Brevo's reason when it fails.
export const sendTest = async (req, res) => {
  try {
    if (!mailConfigured()) {
      return res.status(503).json({ message: getMailer().name === "brevo" ? "BREVO_API_KEY and MAIL_SENDER_EMAIL must both be set on the server." : "Email is not set up on this server. Set BREVO_API_KEY and MAIL_SENDER_EMAIL.", code: "EMAIL_NOT_CONFIGURED" });
    }
    const user = await User.findById(req.user.id);
    if (!user?.email) return res.status(400).json({ message: "Your login has no email address." });
    const mailer = getMailer();
    const message = testEmail({ requestedBy: user.email });
    try {
      const result = await mailer.send({ to: { email: user.email }, ...message, attachments: [] });
      await recordAudit(req, { action: "email.test", entityType: "email", entityLabel: "Test email", summary: `Sent a test email to ${user.email}${mailer.isFake ? " (test mode: nothing was delivered)" : ""}`, metadata: { provider: mailer.name } });
      res.json({ ok: true, provider: mailer.name, isFake: mailer.isFake, to: user.email, messageId: result?.messageId ?? null, ...(mailer.isFake ? { preview: { subject: message.subject, text: message.text } } : {}) });
    } catch (error) {
      const reason = error instanceof MailError ? error.message : `Unexpected error: ${error?.message || error}`;
      await recordAudit(req, { action: "email.test", entityType: "email", entityLabel: "Test email", summary: `Test email to ${user.email} failed: ${reason}`, metadata: { provider: mailer.name, failed: true } });
      res.status(502).json({ message: reason, code: error?.code ?? "MAIL_FAILED" });
    }
  } catch (error) {
    fail(res, error, "Failed to send the test email");
  }
};

/* ---------------- payslip emails of one payroll run ---------------- */

const ACTIVE = ["queued", "sending"];

// Latest job per employee (jobs come oldest first)
const latestByEmployee = (jobs) => {
  const out = new Map();
  for (const j of jobs) out.set(j.employeeId, j);
  return out;
};

// Works out, for every payslip line of the run, what would happen / happened.
const planRun = async (run, { only = null } = {}) => {
  let lines = await PayrollRun.lines(run.id);
  if (only) lines = lines.filter((l) => only.has(l.employeeId));
  const [employees, jobs] = await Promise.all([Employee.find(), EmailJob.forRun(run.id)]);
  const emails = new Map(employees.map((e) => [e.id, e]));
  const accounts = await PortalAccount.byEmployees(lines.map((l) => l.employeeId));
  const prefs = await NotificationPrefs.getMany([...accounts.values()].map((a) => a.userId));
  const latest = latestByEmployee(jobs);
  return lines.map((line) => {
    const employee = emails.get(line.employeeId);
    const email = employee?.email || null;
    const account = accounts.get(line.employeeId);
    const optedOut = account ? prefs.get(account.userId)?.emailPayslips === false : false;
    const job = latest.get(line.employeeId) ?? null;
    let state;
    if (!email) state = "no_email";
    else if (optedOut) state = "opted_out";
    else if (job) state = job.status; // queued | sending | sent | failed
    else state = "not_sent";
    return { line, employee, email, optedOut, job, state };
  });
};

const countStates = (plan) => {
  const c = { total: plan.length, sent: 0, queued: 0, sending: 0, failed: 0, notSent: 0, noEmail: 0, optedOut: 0 };
  for (const p of plan) {
    if (p.state === "no_email") c.noEmail += 1;
    else if (p.state === "opted_out") c.optedOut += 1;
    else if (p.state === "not_sent") c.notSent += 1;
    else c[p.state] += 1;
  }
  return c;
};

const findRun = async (id) => (isUuid(id) ? PayrollRun.findById(id) : null);

// GET /api/payroll/runs/:id/email-status
export const payslipEmailStatus = async (req, res) => {
  try {
    const run = await findRun(req.params.id);
    if (!run) return res.status(404).json({ message: "Payroll run not found" });
    const viewer = await isViewer(req);
    const info = await mailInfo(viewer);
    if (run.status !== "locked") return res.json({ run: { id: run.id, period: run.period, status: run.status }, mail: info, summary: null, employees: [] });
    const plan = await planRun(run);
    res.json({
      run: { id: run.id, period: run.period, status: run.status },
      mail: info,
      summary: countStates(plan),
      employees: plan.map((p) => ({
        employeeId: p.line.employeeId,
        employeeNumber: p.line.employeeNumber,
        employeeName: p.line.employeeName,
        email: hide(p.email, viewer),
        state: p.state,
        jobId: p.job?.id ?? null,
        attempts: p.job?.attempts ?? 0,
        lastError: p.job?.lastError ?? null,
        sentAt: p.job?.sentAt ?? null,
        provider: p.job?.provider ?? null,
      })),
    });
  } catch (error) {
    fail(res, error, "Failed to load the payslip email status");
  }
};

// POST /api/payroll/runs/:id/email-payslips { employeeIds?: [uuid], resend?: boolean }
// Queues one email per employee that has an address, has not opted out, and has not been sent this payslip yet
// (failed ones are queued again; resend: true also re-sends the ones already sent). Locked runs only.
export const emailPayslips = async (req, res) => {
  try {
    const run = await findRun(req.params.id);
    if (!run) return res.status(404).json({ message: "Payroll run not found" });
    if (run.status !== "locked") return res.status(409).json({ message: "Only locked payroll runs can be emailed. Lock the run first.", code: "RUN_NOT_LOCKED" });
    if (!mailConfigured()) {
      return res.status(503).json({ message: "Email is not set up on this server. Set BREVO_API_KEY and MAIL_SENDER_EMAIL (see the README), then try again.", code: "EMAIL_NOT_CONFIGURED" });
    }
    const body = req.body ?? {};
    if (body.resend !== undefined && typeof body.resend !== "boolean") return res.status(400).json({ message: "resend must be true or false" });
    let only = null;
    if (body.employeeIds !== undefined) {
      if (!Array.isArray(body.employeeIds) || body.employeeIds.length === 0 || body.employeeIds.length > 2000 || !body.employeeIds.every(isUuid)) {
        return res.status(400).json({ message: "employeeIds must be a list of employee ids (1 to 2000)" });
      }
      only = new Set(body.employeeIds);
    }
    const resend = body.resend === true;

    const plan = await planRun(run, { only });
    if (only && plan.length === 0) return res.status(404).json({ message: "None of those employees are in this payroll run." });
    const batchId = randomUUID();
    const result = { queued: 0, alreadySent: 0, alreadyQueued: 0, noEmail: 0, optedOut: 0 };
    const jobs = [];
    for (const p of plan) {
      if (p.state === "no_email") result.noEmail += 1;
      else if (p.state === "opted_out") result.optedOut += 1;
      else if (ACTIVE.includes(p.state)) result.alreadyQueued += 1;
      else if (p.state === "sent" && !resend) result.alreadySent += 1;
      else {
        result.queued += 1;
        jobs.push({
          kind: "payslip", runId: run.id, period: run.period, employeeId: p.line.employeeId, toEmail: p.email, toName: p.line.employeeName,
          subject: `Your payslip for ${monthLabel(run.period)}`, batchId, queuedBy: (await User.findById(req.user.id).catch(() => null))?.email ?? null,
        });
      }
    }
    if (jobs.length === 0) return res.json({ ...result, batchId: null, message: "Nothing to send." });

    try {
      await enqueue(jobs);
    } catch (error) {
      if (error?.code === "23505") return res.status(409).json({ message: "These payslips are already being sent. Wait a moment and reload.", code: "ALREADY_QUEUED" });
      throw error;
    }
    await recordAudit(req, {
      action: "email.payslips_send", entityType: "payroll_run", entityId: run.id, entityLabel: monthLabel(run.period),
      summary: `Queued ${result.queued} payslip email${result.queued === 1 ? "" : "s"} for ${monthLabel(run.period)}${resend ? " (including ones already sent)" : ""}`,
      metadata: { period: run.period, batchId, resend, provider: getMailer().name, ...result },
    });
    res.status(202).json({ ...result, batchId, message: `Queued ${result.queued} email${result.queued === 1 ? "" : "s"}.` });
  } catch (error) {
    fail(res, error, "Failed to email the payslips");
  }
};
