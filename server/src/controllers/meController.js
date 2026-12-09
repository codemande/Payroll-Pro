// Employee self-service: everything here is about the ONE employee linked to the signed-in login.
// The employee id always comes from req.portal (set by portalAccess from the database), never from the URL, query
// string or body, so there is no id an employee could change to reach somebody else's data.
import bcrypt from "bcryptjs";
import User from "../models/User.model.js";
import Employee from "../models/Employee.model.js";
import PortalAccount from "../models/PortalAccount.model.js";
import PayrollRun from "../models/PayrollRun.model.js";
import LeaveType from "../models/LeaveType.model.js";
import LeaveRequest from "../models/LeaveRequest.model.js";
import Attendance from "../models/Attendance.model.js";
import { sendDbError } from "../utils/httpErrors.js";
import { recordAudit, diff, employeeLabel as auditLabel } from "../utils/audit.js";
import { notifyLeaveRequested } from "../utils/notify.js";
import { validate } from "../utils/validators.js";
import { changePasswordSchema, myProfileSchema, myLeaveRequestSchema, PHONE_RE } from "../utils/schemas.js";
import { payslipSummary, payslipDetail } from "../utils/portal.js";
import { checkRequest, sendCheckError } from "./leaveController.js";
import { leaveBalance, monthRange, eachDay, isWorkingDay, isWeekend, dayOfWeek, monthDays, summariseMonth } from "../utils/attendance.js";
import { HOLIDAYS } from "../config/payroll.js";

const PERIOD_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;

const profileOf = (e) => ({
  id: e.id,
  employeeNumber: e.employeeNumber,
  firstName: e.firstName,
  lastName: e.lastName,
  email: e.email ?? null,
  phone: e.phone ?? null,
  position: e.position ? { title: e.position.title, department: e.position.department } : null,
  hireDate: e.hireDate,
  isActive: e.isActive,
});

const accountOf = (account, email) => ({
  email,
  isDemo: account.isDemo,
  mustChangePassword: account.mustChangePassword,
});

/* ---------- profile ---------- */

// GET /api/me
const getProfile = async (req, res) => {
  try {
    const { employee, account } = req.portal;
    const user = await User.findById(account.userId);
    res.json({ employee: profileOf(employee), account: accountOf(account, user?.email ?? null) });
  } catch (error) {
    sendDbError(res, error, "Failed to load your profile");
  }
};

// PUT /api/me/profile { phone }  (the only field an employee may change)
const updateProfile = async (req, res) => {
  try {
    const parsed = validate(req.body ?? {}, myProfileSchema);
    if (parsed.error) return res.status(400).json({ message: parsed.error });
    if (req.body?.phone === undefined) return res.status(400).json({ message: "Nothing to change. Send a phone number." });
    const phone = parsed.value.phone ?? null; // empty clears it
    if (phone !== null && (!PHONE_RE.test(phone) || phone.replace(/\D/g, "").length < 7)) {
      return res.status(400).json({ message: "Phone must be a valid number (digits, spaces and + - ( ) only)" });
    }
    const updated = await Employee.update(req.portal.employee.id, { phone });
    if ((req.portal.employee.phone ?? null) !== (updated.phone ?? null)) {
      await recordAudit(req, {
        action: "employee.update", entityType: "employee", entityId: updated.id, entityLabel: auditLabel(updated), employeeId: updated.id,
        summary: `${auditLabel(updated)} changed their own phone number`, changes: diff({ phone: req.portal.employee.phone ?? null }, { phone: updated.phone ?? null }),
        metadata: { via: "employee portal" },
      });
    }
    res.json({ employee: profileOf(updated) });
  } catch (error) {
    sendDbError(res, error, "Failed to update your profile");
  }
};

// POST /api/me/password { currentPassword, newPassword }  (also the way out of the forced first-login change)
const changePassword = async (req, res) => {
  try {
    const parsed = validate(req.body ?? {}, changePasswordSchema);
    if (parsed.error) return res.status(400).json({ message: parsed.error });
    const { currentPassword, newPassword } = parsed.value;
    const { account } = req.portal;

    const user = await User.findById(account.userId);
    if (!user || !(await bcrypt.compare(currentPassword, user.passwordHash))) {
      return res.status(400).json({ message: "Your current password is not correct." });
    }
    if (newPassword === currentPassword) return res.status(400).json({ message: "Choose a new password that is different from the current one." });

    await User.setPassword(user.id, await bcrypt.hash(newPassword, 10));
    await PortalAccount.update(account.id, { mustChangePassword: false, passwordChangedAt: new Date().toISOString() });
    await recordAudit(req, {
      action: "auth.password_change", entityType: "user", entityId: user.id, entityLabel: auditLabel(req.portal.employee),
      summary: `${auditLabel(req.portal.employee)} changed their own password`, metadata: { via: "employee portal" },
    });
    res.json({ message: "Password changed" });
  } catch (error) {
    sendDbError(res, error, "Failed to change the password");
  }
};

/* ---------- payslips (locked payroll runs only) ---------- */

// GET /api/me/payslips -> one summary per locked month that includes this employee, newest first
const listPayslips = async (req, res) => {
  try {
    const rows = await PayrollRun.lockedLinesForEmployee(req.portal.employee.id);
    res.json({ payslips: rows.map(payslipSummary) });
  } catch (error) {
    sendDbError(res, error, "Failed to load your payslips");
  }
};

// GET /api/me/payslips/:period (YYYY-MM) -> the stored snapshot for the PDF. 404 unless that month is locked AND has a line for this employee.
const getPayslip = async (req, res) => {
  try {
    if (!PERIOD_RE.test(req.params.period)) return res.status(400).json({ message: "period must be in YYYY-MM format" });
    const found = await PayrollRun.lockedLineFor(req.params.period, req.portal.employee.id);
    if (!found) return res.status(404).json({ message: "No final payslip for that month." });
    res.json(payslipDetail(found));
  } catch (error) {
    sendDbError(res, error, "Failed to load the payslip");
  }
};

/* ---------- leave ---------- */

const typeInfo = (t) => t && { id: t.id, name: t.name, isPaid: t.isPaid, defaultDays: t.defaultDays };

// What an employee sees of a request (not the admin's email address)
const requestOf = (r, typeById) => ({
  id: r.id,
  leaveTypeId: r.leaveTypeId,
  leaveType: typeInfo(typeById.get(r.leaveTypeId)) ?? null,
  startDate: r.startDate,
  endDate: r.endDate,
  days: r.days,
  reason: r.reason,
  status: r.status,
  decidedAt: r.decidedAt,
  decisionNote: r.decisionNote,
  createdAt: r.createdAt,
});

// GET /api/me/leave/types -> active leave types for the request form
const listLeaveTypes = async (req, res) => {
  try {
    res.json((await LeaveType.find()).filter((t) => t.isActive).map(typeInfo));
  } catch (error) {
    sendDbError(res, error, "Failed to load leave types");
  }
};

// GET /api/me/leave/balances?year=2026 -> { year, balances: [{ leaveType, allowance, used, pending, remaining }] }
const getBalances = async (req, res) => {
  try {
    const year = req.query.year === undefined ? new Date().getUTCFullYear() : Number(req.query.year);
    if (!Number.isInteger(year) || year < 2000 || year > 2100) return res.status(400).json({ message: "year must be a 4-digit year" });
    const [types, requests] = await Promise.all([LeaveType.find(), LeaveRequest.find({ employeeId: req.portal.employee.id })]);
    res.json({
      year,
      balances: types.filter((t) => t.isActive).map((t) => ({ leaveType: typeInfo(t), ...leaveBalance(t, requests, year) })),
    });
  } catch (error) {
    sendDbError(res, error, "Failed to calculate your leave balances");
  }
};

// GET /api/me/leave/requests -> this employee's requests, newest first
const listLeaveRequests = async (req, res) => {
  try {
    const [types, requests] = await Promise.all([LeaveType.find(), LeaveRequest.find({ employeeId: req.portal.employee.id })]);
    const typeById = new Map(types.map((t) => [t.id, t]));
    res.json({ requests: requests.map((r) => requestOf(r, typeById)) });
  } catch (error) {
    sendDbError(res, error, "Failed to load your leave requests");
  }
};

// POST /api/me/leave/requests { leaveTypeId, startDate, endDate, reason? }
// Always created as "pending" for the signed-in employee. Same checks as the admin side: dates, working days,
// overlap with other leave, yearly allowance. Any employeeId or status in the body is ignored.
const createLeaveRequest = async (req, res) => {
  try {
    const parsed = validate(req.body ?? {}, myLeaveRequestSchema);
    if (parsed.error) return res.status(400).json({ message: parsed.error });
    const fields = { ...parsed.value, employeeId: req.portal.employee.id };

    const checked = await checkRequest(fields);
    if (checked.error) return sendCheckError(res, checked.error);

    const created = await LeaveRequest.create({ ...fields, days: checked.value.days, status: "pending" });
    await recordAudit(req, {
      action: "leave_request.create", entityType: "leave_request", entityId: created.id, entityLabel: `${checked.value.type.name}, ${created.startDate} to ${created.endDate}`, employeeId: created.employeeId,
      summary: `${auditLabel(req.portal.employee)} requested ${checked.value.type.name}, ${created.startDate} to ${created.endDate} (${created.days} day${created.days === 1 ? "" : "s"})`,
      changes: { startDate: { to: created.startDate }, endDate: { to: created.endDate }, days: { to: created.days }, status: { to: "pending" } }, metadata: { via: "employee portal" },
    });
    await notifyLeaveRequested({ employeeName: auditLabel(req.portal.employee).replace(/ \(#.*\)$/, ""), typeName: checked.value.type.name, startDate: created.startDate, endDate: created.endDate, daysCount: created.days, requestId: created.id });
    res.status(201).json(requestOf(created, new Map([[checked.value.type.id, checked.value.type]])));
  } catch (error) {
    sendDbError(res, error, "Failed to submit your leave request");
  }
};

// DELETE /api/me/leave/requests/:id -> cancel your own request while it is still pending
const cancelLeaveRequest = async (req, res) => {
  try {
    const employeeId = req.portal.employee.id;
    const existing = await LeaveRequest.findById(req.params.id);
    // Somebody else's request looks exactly like a missing one
    if (!existing || existing.employeeId !== employeeId) return res.status(404).json({ message: "Leave request not found" });
    if (existing.status !== "pending") {
      return res.status(409).json({ message: `Only pending requests can be cancelled. This one is ${existing.status}.`, code: "LEAVE_DECIDED" });
    }
    if (!(await LeaveRequest.removePending(existing.id, employeeId))) {
      return res.status(409).json({ message: "This request was just decided. Reload the page.", code: "LEAVE_DECIDED" });
    }
    const type = await LeaveType.findById(existing.leaveTypeId);
    await recordAudit(req, {
      action: "leave_request.cancel", entityType: "leave_request", entityId: existing.id, entityLabel: `${type?.name ?? "Leave"}, ${existing.startDate} to ${existing.endDate}`, employeeId,
      summary: `${auditLabel(req.portal.employee)} cancelled their ${type?.name ?? "leave"} request, ${existing.startDate} to ${existing.endDate}`, metadata: { via: "employee portal" },
    });
    res.json({ message: "Leave request cancelled" });
  } catch (error) {
    sendDbError(res, error, "Failed to cancel the leave request");
  }
};

/* ---------- attendance ---------- */

// GET /api/me/attendance?month=YYYY-MM -> your own register for the month
const getAttendance = async (req, res) => {
  try {
    const month = req.query.month ?? new Date().toISOString().slice(0, 7);
    if (!PERIOD_RE.test(month)) return res.status(400).json({ message: "month must be in YYYY-MM format" });
    const { from, to } = monthRange(month);
    const employee = req.portal.employee;

    const [types, leave, records, lockedRun] = await Promise.all([
      LeaveType.find(),
      LeaveRequest.findApprovedOverlapping(from, to, { employeeId: employee.id }),
      Attendance.findInRange(from, to, { employeeId: employee.id }),
      PayrollRun.findLockedByPeriod(month),
    ]);
    const typeBy = new Map(types.map((t) => [t.id, t]));
    const input = {
      period: month,
      leave: leave.map((l) => ({ startDate: l.startDate, endDate: l.endDate, paid: typeBy.get(l.leaveTypeId)?.isPaid !== false, typeName: typeBy.get(l.leaveTypeId)?.name ?? null })),
      records,
    };
    const { days } = monthDays(input);

    res.json({
      month,
      locked: Boolean(lockedRun),
      hireDate: employee.hireDate,
      workingDays: summariseMonth(input).workingDays,
      days: eachDay(from, to).map((date) => ({
        date,
        weekday: dayOfWeek(date),
        weekend: isWeekend(date),
        holiday: HOLIDAYS.has(date),
        working: isWorkingDay(date),
      })),
      cells: Object.fromEntries(days),
      summary: summariseMonth(input),
    });
  } catch (error) {
    sendDbError(res, error, "Failed to load your attendance");
  }
};

export {
  getProfile, updateProfile, changePassword,
  listPayslips, getPayslip,
  listLeaveTypes, getBalances, listLeaveRequests, createLeaveRequest, cancelLeaveRequest,
  getAttendance,
};
