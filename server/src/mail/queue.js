// The email queue. Every email is a row in email_jobs (the outbox AND the send log, see migration 011).
//
//   enqueue(jobs)      saves the jobs as "queued" and wakes the worker
//   processQueue()     sends every job that is due, one at a time:  queued -> sending -> sent
//                      A temporary problem (network, Brevo busy) puts the job back with a delay (1 minute, then 5 minutes);
//                      after the last try, or for a permanent problem (refused key, unverified sender), it is "failed".
//                      A failed job stays in the log with its reason; the Retry button queues it again.
//   startMailWorker()  server start: put jobs stuck in "sending" (a crash) back, and check the queue every minute, so
//                      retries and jobs left over after a restart still go out (Render's free plan restarts often).
//
// The daily limit (MAIL_DAILY_LIMIT, default 300 = Brevo's free plan) is counted from the log: when it is reached the
// remaining jobs just wait in the queue until the next day (UTC).
import EmailJob from "../models/EmailJob.model.js";
import PayrollRun from "../models/PayrollRun.model.js";
import Notification from "../models/Notification.model.js";
import { getMailer, MailError } from "./mailer.js";
import { dailyLimit } from "./config.js";
import { buildPayslipPdf, payslipFileName, monthLabel } from "./payslipPdf.js";
import { payslipEmail, notificationEmail } from "./templates.js";
import { missingTable } from "../utils/missingTable.js";
import Company from "../models/Company.model.js";
import { runWithCompany } from "../config/companyContext.js";

const DEFAULT_DELAYS_MS = [60_000, 300_000]; // wait after the 1st and the 2nd failed try
const delays = () => {
  const raw = String(process.env.MAIL_RETRY_DELAYS_MS ?? "").trim();
  if (!raw) return DEFAULT_DELAYS_MS;
  return raw.split(",").map((n) => Math.max(0, Number(n) || 0));
};

export const startOfUtcDay = (now = new Date()) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString();

const autoProcess = () => {
  const v = String(process.env.MAIL_AUTO_PROCESS ?? "").trim().toLowerCase();
  if (v === "true") return true;
  if (v === "false") return false;
  return process.env.NODE_ENV !== "test"; // tests call drain() themselves so they stay deterministic
};

let lastLogAt = 0;
const logProblem = (error) => {
  if (missingTable(error)) return; // migration 011 not run yet: nothing to send, say nothing
  if (Date.now() - lastLogAt < 60_000) return;
  lastLogAt = Date.now();
  console.error("Email queue problem:", error?.message || error);
};

// Builds the actual message for a job. Throws MailError (not retryable) when the data it needs is gone.
const buildMessage = async (job) => {
  if (job.kind === "payslip") {
    const found = await PayrollRun.lockedLineFor(job.period, job.employeeId);
    if (!found) throw new MailError("The payslip for this employee was not found in the locked run.", { code: "PAYSLIP_MISSING" });
    const { run, line } = found;
    const fileName = payslipFileName(line, run.period);
    const email = payslipEmail({ name: line.employeeName, monthName: monthLabel(run.period), fileName });
    return { ...email, attachments: [{ name: fileName, content: buildPayslipPdf({ run, line }) }] };
  }
  if (job.kind === "notification") {
    const n = job.notificationId ? await Notification.findById(job.notificationId) : null;
    return { ...notificationEmail({ title: n?.title ?? job.subject, body: n?.body ?? "", link: n?.link ?? "/" }), attachments: [] };
  }
  throw new MailError(`Unknown email kind "${job.kind}".`, { code: "BAD_JOB" });
};

// Returns "sent" | "failed" | "retry" | "skipped" (somebody else had it)
const processJob = async (job) => {
  const claimed = await EmailJob.claim(job);
  if (!claimed) return "skipped";
  const mailer = getMailer();
  try {
    if (!claimed.toEmail) throw new MailError("This job has no email address.", { code: "NO_ADDRESS" });
    const message = await buildMessage(claimed);
    const result = await mailer.send({ to: { email: claimed.toEmail, name: claimed.toName }, ...message });
    await EmailJob.markSent(claimed.id, {
      provider: mailer.name,
      messageId: result?.messageId ?? null,
      // The fake sender keeps a copy so the UI can show it. The real sender never stores the body.
      preview: mailer.isFake ? { subject: message.subject, text: message.text, attachments: message.attachments.map((a) => ({ name: a.name, bytes: a.content.length })) } : null,
    });
    return "sent";
  } catch (error) {
    const reason = error instanceof MailError ? error.message : `Unexpected error: ${error?.message || error}`;
    const retryable = error instanceof MailError && error.retryable;
    if (retryable && claimed.attempts < claimed.maxAttempts) {
      const wait = delays()[claimed.attempts - 1] ?? delays().at(-1) ?? 60_000;
      await EmailJob.requeue(claimed.id, { at: new Date(Date.now() + wait), error: `Attempt ${claimed.attempts} failed: ${reason}` });
      return "retry";
    }
    await EmailJob.markFailed(claimed.id, retryable ? `Gave up after ${claimed.attempts} tries: ${reason}` : reason);
    return "failed";
  }
};

// Sends everything that is due, company by company (every job belongs to one company, and the queue code runs inside
// it). The daily limit is the mail ACCOUNT'S limit, so it is counted across all companies. Stops early when it is reached.
export const processQueue = async ({ max = 1000 } = {}) => {
  const result = { sent: 0, failed: 0, retry: 0, deferred: false };
  const limit = dailyLimit();
  let sentToday = null; // counted only when there is something to send (an idle queue costs one cheap query)
  let handled = 0;
  for (const companyId of await Company.allIds()) {
    const company = await Company.findById(companyId);
    await runWithCompany(companyId, async () => {
      while (handled < max && !result.deferred) {
        const due = await EmailJob.due(25);
        if (!due.length) break;
        sentToday ??= await EmailJob.sentSinceAllCompanies(startOfUtcDay());
        for (const job of due) {
          if (sentToday >= limit) {
            result.deferred = true;
            return;
          }
          const outcome = await processJob(job);
          handled += 1;
          if (outcome === "sent") {
            result.sent += 1;
            sentToday += 1;
          } else if (outcome === "failed") result.failed += 1;
          else if (outcome === "retry") result.retry += 1;
        }
      }
    }, company);
    if (result.deferred || handled >= max) break;
  }
  return result;
};

let running = null;
let again = false;

// Wakes the worker (does nothing when one is already running, it will pick up the new jobs). Never throws.
export const kick = () => {
  if (!autoProcess()) return;
  if (running) {
    again = true;
    return;
  }
  running = processQueue()
    .catch(logProblem)
    .finally(() => {
      running = null;
      if (again) {
        again = false;
        kick();
      }
    });
};

// Tests and scripts: wait for the worker, then send whatever is due right now.
export const drain = async () => {
  while (running) await running;
  return processQueue();
};

export const enqueue = async (jobs) => {
  const created = await EmailJob.createMany(jobs);
  kick();
  return created;
};

let timer = null;
export const startMailWorker = ({ intervalMs = 60_000 } = {}) => {
  if (timer) return;
  EmailJob.recoverStuck()
    .catch(() => {}) // migration 011 not run yet: nothing to do
    .finally(() => kick());
  timer = setInterval(() => kick(), intervalMs);
  timer.unref?.();
};
export const stopMailWorker = () => {
  clearInterval(timer);
  timer = null;
};
