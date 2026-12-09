// Notifications: in-app messages (the bell) and, optionally, the same message by email.
//
// notify() never throws and never blocks the action that caused it: if migration 011 has not been run, or the database
// hiccups, the leave request / payroll lock still succeeds and the problem is logged once a minute.
//
// Who gets what:
//   leave_requested  admins and HR     an employee asked for leave in the portal         (email: yes)
//   leave_decided    the employee      their request was approved or rejected             (email: yes)
//   run_locked       admins and HR     a payroll run was locked (not the person who did it) (email: yes)
//   payslip_ready    each employee     their payslip for a locked run is available         (email: no, the payslip email is the email)
// An email goes out only for logins that have not turned "email notifications" off, to the address of the login (staff)
// or the address on the employee record (employees with a portal login: they are the ones who can opt out).
import Notification from "../models/Notification.model.js";
import NotificationPrefs from "../models/NotificationPrefs.model.js";
import StaffAccount from "../models/StaffAccount.model.js";
import PortalAccount from "../models/PortalAccount.model.js";
import Employee from "../models/Employee.model.js";
import User from "../models/User.model.js";
import { enqueue } from "../mail/queue.js";
import { mailConfigured } from "../mail/mailer.js";
import { missingTable } from "./missingTable.js";
import { monthLabel } from "./audit.js";

let lastErrorAt = 0;
const logFailure = (error) => {
  if (missingTable(error) || Date.now() - lastErrorAt < 60_000) return;
  lastErrorAt = Date.now();
  console.error("Notification failed:", error?.message || error);
};

// recipients: [{ userId, email, name }]. message: { kind, title, body, link, entityType, entityId }.
export const notifyRecipients = async (recipients, message, { email = false } = {}) => {
  try {
    const list = recipients.filter((r) => r?.userId);
    if (!list.length) return [];
    const created = await Notification.createMany(list.map((r) => ({ userId: r.userId, ...message })));
    if (email && mailConfigured()) {
      const prefs = await NotificationPrefs.getMany(list.map((r) => r.userId));
      const jobs = [];
      for (const n of created) {
        const r = list.find((x) => x.userId === n.userId);
        if (!r?.email || prefs.get(n.userId)?.emailNotifications === false) continue;
        jobs.push({ kind: "notification", userId: r.userId, notificationId: n.id, toEmail: r.email, toName: r.name ?? null, subject: n.title });
      }
      if (jobs.length) await enqueue(jobs);
    }
    return created;
  } catch (error) {
    logFailure(error);
    return [];
  }
};

/* ---------- who to tell ---------- */

// Active admins and HR (minus one login, usually the one who just acted)
export const staffRecipients = async ({ roles = ["admin", "hr"], exceptUserId = null } = {}) => {
  const staff = await StaffAccount.list();
  return staff.filter((s) => roles.includes(s.role) && s.isActive && s.id !== exceptUserId).map((s) => ({ userId: s.id, email: s.email, name: s.fullName }));
};

// The portal login of an employee, if they have an active one. email = the address on the employee record, else the login's.
export const employeeRecipient = async (employeeId) => {
  const account = await PortalAccount.findByEmployee(employeeId);
  if (!account || !account.isActive || account.isDemo) return null;
  const [employee, user] = await Promise.all([Employee.findById(employeeId), User.findById(account.userId)]);
  return { userId: account.userId, email: employee?.email || user?.email || null, name: employee ? `${employee.firstName} ${employee.lastName}`.trim() : null };
};

/* ---------- the events ---------- */

const days = (n) => `${n} day${n === 1 ? "" : "s"}`;

export const notifyLeaveRequested = async ({ employeeName, typeName, startDate, endDate, daysCount, requestId }) => {
  try {
    await notifyRecipients(
      await staffRecipients(),
      { kind: "leave_requested", title: `New leave request from ${employeeName}`, body: `${employeeName} asked for ${typeName}, ${startDate} to ${endDate} (${days(daysCount)}). It is waiting for a decision.`, link: "/leave", entityType: "leave_request", entityId: requestId },
      { email: true }
    );
  } catch (error) {
    logFailure(error);
  }
};

export const notifyLeaveDecided = async ({ employeeId, status, typeName, startDate, endDate, daysCount, requestId, note }) => {
  try {
    const to = await employeeRecipient(employeeId);
    if (!to) return;
    const approved = status === "approved";
    await notifyRecipients(
      [to],
      {
        kind: "leave_decided", title: approved ? "Your leave was approved" : "Your leave request was not approved",
        body: `${typeName}, ${startDate} to ${endDate} (${days(daysCount)}) was ${approved ? "approved" : "rejected"}.${note ? ` Note: ${note}` : ""}`,
        link: "/portal/leave", entityType: "leave_request", entityId: requestId,
      },
      { email: true }
    );
  } catch (error) {
    logFailure(error);
  }
};

export const notifyRunLocked = async ({ run, actorUserId, actorEmail }) => {
  try {
    const month = monthLabel(run.period);
    const link = `/payroll-runs/${run.id}`;
    await notifyRecipients(
      await staffRecipients({ exceptUserId: actorUserId }),
      { kind: "run_locked", title: `Payroll for ${month} was locked`, body: `${run.employeeCount ?? "All"} payslips are now final${actorEmail ? ` (locked by ${actorEmail})` : ""}. You can email them to employees from the run page.`, link, entityType: "payroll_run", entityId: run.id },
      { email: true }
    );
    // every employee with a portal login: their payslip is ready (in-app only, the payslip email is the email)
    const accounts = await PortalAccount.listActive();
    if (accounts.length) {
      await notifyRecipients(accounts.map((a) => ({ userId: a.userId })), { kind: "payslip_ready", title: `Your payslip for ${month} is ready`, body: "Open it in the employee portal to read or download it.", link: "/portal/payslips", entityType: "payroll_run", entityId: run.id });
    }
  } catch (error) {
    logFailure(error);
  }
};
