import LeaveType from "../models/LeaveType.model.js";
import LeaveRequest from "../models/LeaveRequest.model.js";
import Employee from "../models/Employee.model.js";
import PayrollRun from "../models/PayrollRun.model.js";
import User from "../models/User.model.js";
import { sendDbError } from "../utils/httpErrors.js";
import { validate } from "../utils/validators.js";
import { leaveTypeSchema, leaveRequestSchema, leaveDecisionSchema } from "../utils/schemas.js";
import { isUuid } from "../config/db.js";
import { workingDaysBetween, rangesOverlap, balanceShortfall, leaveBalance, periodsBetween } from "../utils/attendance.js";

const todayStr = () => new Date().toISOString().slice(0, 10);

const person = (e) => e && { id: e.id, employeeNumber: e.employeeNumber, firstName: e.firstName, lastName: e.lastName, isActive: e.isActive };
const typeInfo = (t) => t && { id: t.id, name: t.name, isPaid: t.isPaid, defaultDays: t.defaultDays };

// Adds the employee and leave type to flat request rows.
const decorate = (requests, employees, types) => {
  const emp = new Map(employees.map((e) => [e.id, e]));
  const typ = new Map(types.map((t) => [t.id, t]));
  return requests.map((r) => ({ ...r, employee: person(emp.get(r.employeeId)), leaveType: typeInfo(typ.get(r.leaveTypeId)) }));
};

const whoDecided = async (reqUser) => (await User.findById(reqUser.id).catch(() => null))?.email ?? null;

// Months of a request that already have a LOCKED payroll run. Their payslips never change.
const lockedMonths = async (startDate, endDate) => {
  const out = [];
  for (const period of periodsBetween(startDate, endDate)) if (await PayrollRun.findLockedByPeriod(period)) out.push(period);
  return out;
};

/* ---------------- Leave types ---------------- */

const getLeaveTypes = async (req, res) => {
  try {
    res.json(await LeaveType.find());
  } catch (error) {
    sendDbError(res, error, "Failed to fetch leave types");
  }
};

const createLeaveType = async (req, res) => {
  try {
    const parsed = validate(req.body, leaveTypeSchema);
    if (parsed.error) return res.status(400).json({ message: parsed.error });
    res.status(201).json(await LeaveType.create({ isPaid: true, defaultDays: null, ...parsed.value }));
  } catch (error) {
    sendDbError(res, error, "Failed to create leave type", "A leave type with that name");
  }
};

const updateLeaveType = async (req, res) => {
  try {
    const parsed = validate(req.body, leaveTypeSchema, { partial: true });
    if (parsed.error) return res.status(400).json({ message: parsed.error });
    const type = await LeaveType.update(req.params.id, parsed.value);
    if (!type) return res.status(404).json({ message: "Leave type not found" });
    res.json(type);
  } catch (error) {
    sendDbError(res, error, "Failed to update leave type", "A leave type with that name");
  }
};

const deleteLeaveType = async (req, res) => {
  try {
    const type = await LeaveType.findById(req.params.id);
    if (!type) return res.status(404).json({ message: "Leave type not found" });
    const inUse = await LeaveType.countUsage(type.id);
    if (inUse > 0) {
      return res.status(409).json({
        message: `Cannot delete "${type.name}": it has ${inUse} leave request${inUse === 1 ? "" : "s"}. Deactivate it instead.`,
      });
    }
    await LeaveType.remove(type.id);
    res.json({ message: "Leave type deleted" });
  } catch (error) {
    sendDbError(res, error, "Failed to delete leave type");
  }
};

/* ---------------- Leave requests ---------------- */

// GET /api/leave/requests?status=&employeeId=&leaveTypeId=&from=&to=
// from/to (YYYY-MM-DD) keep requests that touch that window.
const getLeaveRequests = async (req, res) => {
  try {
    const { status, employeeId, leaveTypeId, from, to } = req.query;
    if (status !== undefined && !["pending", "approved", "rejected"].includes(status)) {
      return res.status(400).json({ message: "status must be pending, approved or rejected" });
    }
    if ((employeeId !== undefined && !isUuid(employeeId)) || (leaveTypeId !== undefined && !isUuid(leaveTypeId))) return res.json([]);
    for (const [label, v] of [["from", from], ["to", to]]) {
      if (v !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(v)) return res.status(400).json({ message: `${label} must be a date (YYYY-MM-DD)` });
    }

    const [requests, employees, types] = await Promise.all([
      LeaveRequest.find({ status, employeeId, leaveTypeId }),
      Employee.find(),
      LeaveType.find(),
    ]);
    const filtered = requests.filter((r) => (!from || r.endDate >= from) && (!to || r.startDate <= to));
    res.json(decorate(filtered, employees, types));
  } catch (error) {
    sendDbError(res, error, "Failed to fetch leave requests");
  }
};

// Shared by create and edit: checks the dates, the employee, the type, overlaps and the allowance.
// Returns { error: {status, message, code?} } or { value } with the working days.
const checkRequest = async (fields, { excludeId } = {}) => {
  const { employeeId, leaveTypeId, startDate, endDate } = fields;
  if (endDate < startDate) return { error: { status: 400, message: "End date cannot be before the start date" } };

  const employee = await Employee.findById(employeeId);
  if (!employee) return { error: { status: 404, message: "Employee not found" } };
  if (employee.isActive === false) return { error: { status: 400, message: "This employee is inactive. Leave cannot be recorded for them." } };

  const type = await LeaveType.findById(leaveTypeId);
  if (!type) return { error: { status: 400, message: "That leave type does not exist" } };
  if (type.isActive === false) return { error: { status: 400, message: `"${type.name}" is inactive and cannot be used` } };

  const days = workingDaysBetween(startDate, endDate);
  if (days < 1) return { error: { status: 400, message: "Those dates have no working days (weekends and public holidays do not count)" } };

  const others = (await LeaveRequest.find({ employeeId })).filter((r) => r.id !== excludeId && r.status !== "rejected");
  const clash = others.find((r) => rangesOverlap(r, { startDate, endDate }));
  if (clash) {
    return {
      error: {
        status: 409,
        code: "LEAVE_OVERLAP",
        message: `Overlaps ${clash.status} leave from ${clash.startDate} to ${clash.endDate}. Change the dates or remove that request first.`,
      },
    };
  }

  const short = balanceShortfall(type, { ...fields, id: excludeId }, others, { countPending: true });
  if (short) {
    return {
      error: {
        status: 400,
        code: "LEAVE_BALANCE",
        message: `Only ${short.available} of ${short.allowance} ${type.name} days left for ${short.year}, but this request needs more.`,
      },
    };
  }
  return { value: { employee, type, days } };
};

const sendCheckError = (res, error) => res.status(error.status).json({ message: error.message, ...(error.code ? { code: error.code } : {}) });

// POST /api/leave/requests  (the admin records a request on the employee's behalf)
// Optional "status": "approved" records leave that is already agreed (it skips the pending step).
const createLeaveRequest = async (req, res) => {
  try {
    const parsed = validate(req.body, leaveRequestSchema);
    if (parsed.error) return res.status(400).json({ message: parsed.error });
    const status = req.body?.status ?? "pending";
    if (!["pending", "approved"].includes(status)) return res.status(400).json({ message: "status must be pending or approved" });

    const checked = await checkRequest(parsed.value);
    if (checked.error) return sendCheckError(res, checked.error);

    const created = await LeaveRequest.create({
      ...parsed.value,
      days: checked.value.days,
      status,
      decidedBy: status === "approved" ? await whoDecided(req.user) : undefined,
    });
    const [item] = decorate([created], [checked.value.employee], [checked.value.type]);
    res.status(201).json({ ...item, lockedMonths: status === "approved" ? await lockedMonths(created.startDate, created.endDate) : [] });
  } catch (error) {
    sendDbError(res, error, "Failed to create the leave request");
  }
};

// PUT /api/leave/requests/:id  (pending requests only)
const updateLeaveRequest = async (req, res) => {
  try {
    const existing = await LeaveRequest.findById(req.params.id);
    if (!existing) return res.status(404).json({ message: "Leave request not found" });
    if (existing.status !== "pending") {
      return res.status(409).json({ message: `Only pending requests can be edited. This one is ${existing.status}.`, code: "LEAVE_DECIDED" });
    }
    const parsed = validate({ employeeId: existing.employeeId, ...req.body }, leaveRequestSchema);
    if (parsed.error) return res.status(400).json({ message: parsed.error });
    const fields = { ...parsed.value, employeeId: existing.employeeId }; // the employee cannot be changed

    const checked = await checkRequest(fields, { excludeId: existing.id });
    if (checked.error) return sendCheckError(res, checked.error);

    const updated = await LeaveRequest.updatePending(existing.id, { ...fields, days: checked.value.days });
    if (!updated) return res.status(409).json({ message: "This request was just decided. Reload the page.", code: "LEAVE_DECIDED" });
    res.json(decorate([updated], [checked.value.employee], [checked.value.type])[0]);
  } catch (error) {
    sendDbError(res, error, "Failed to update the leave request");
  }
};

const decide = (status) => async (req, res) => {
  try {
    const parsed = validate(req.body ?? {}, leaveDecisionSchema);
    if (parsed.error) return res.status(400).json({ message: parsed.error });

    const existing = await LeaveRequest.findById(req.params.id);
    if (!existing) return res.status(404).json({ message: "Leave request not found" });
    if (existing.status !== "pending") {
      return res.status(409).json({ message: `This request is already ${existing.status}.`, code: "LEAVE_DECIDED" });
    }

    const [employee, type] = await Promise.all([Employee.findById(existing.employeeId), LeaveType.findById(existing.leaveTypeId)]);

    if (status === "approved") {
      // Re-check against what is approved now (not other pending requests).
      const others = (await LeaveRequest.find({ employeeId: existing.employeeId })).filter((r) => r.id !== existing.id && r.status !== "rejected");
      if (others.some((r) => rangesOverlap(r, existing))) {
        return res.status(409).json({ message: "This request now overlaps other leave for the same employee.", code: "LEAVE_OVERLAP" });
      }
      const short = type && balanceShortfall(type, existing, others, { countPending: false });
      if (short) {
        return res.status(400).json({
          code: "LEAVE_BALANCE",
          message: `Cannot approve: only ${short.available} of ${short.allowance} ${type.name} days left for ${short.year}.`,
        });
      }
    }

    const decided = await LeaveRequest.decide(existing.id, status, { by: await whoDecided(req.user), note: parsed.value.note });
    if (!decided) return res.status(409).json({ message: "This request was just decided. Reload the page.", code: "LEAVE_DECIDED" });
    const out = decorate([decided], employee ? [employee] : [], type ? [type] : [])[0];
    res.json({ ...out, lockedMonths: status === "approved" ? await lockedMonths(decided.startDate, decided.endDate) : [] });
  } catch (error) {
    sendDbError(res, error, "Failed to update the leave request");
  }
};

const approveLeaveRequest = decide("approved");
const rejectLeaveRequest = decide("rejected");

// DELETE /api/leave/requests/:id  (cancels leave at any status; locked payroll runs are not touched)
const deleteLeaveRequest = async (req, res) => {
  try {
    if (!(await LeaveRequest.remove(req.params.id))) return res.status(404).json({ message: "Leave request not found" });
    res.json({ message: "Leave request deleted" });
  } catch (error) {
    sendDbError(res, error, "Failed to delete the leave request");
  }
};

/* ---------------- Balances and summary ---------------- */

// GET /api/leave/balances?year=2026[&employeeId=...]
// One row per active employee, one balance per leave type: { allowance, used, pending, remaining }.
const getLeaveBalances = async (req, res) => {
  try {
    const year = req.query.year === undefined ? new Date().getUTCFullYear() : Number(req.query.year);
    if (!Number.isInteger(year) || year < 2000 || year > 2100) return res.status(400).json({ message: "year must be a 4-digit year" });
    if (req.query.employeeId !== undefined && !isUuid(req.query.employeeId)) return res.json({ year, types: [], rows: [] });

    const [employees, types, requests] = await Promise.all([Employee.find(), LeaveType.find(), LeaveRequest.find({ employeeId: req.query.employeeId })]);
    const byEmployee = new Map();
    for (const r of requests) (byEmployee.get(r.employeeId) ?? byEmployee.set(r.employeeId, []).get(r.employeeId)).push(r);

    const activeTypes = types.filter((t) => t.isActive);
    const rows = employees
      .filter((e) => (req.query.employeeId ? e.id === req.query.employeeId : e.isActive))
      .map((e) => ({
        employeeId: e.id,
        employeeNumber: e.employeeNumber,
        name: `${e.firstName || ""} ${e.lastName || ""}`.trim(),
        balances: Object.fromEntries(activeTypes.map((t) => [t.id, leaveBalance(t, byEmployee.get(e.id) || [], year)])),
      }))
      .sort((a, b) => String(a.employeeNumber).localeCompare(String(b.employeeNumber), undefined, { numeric: true }));

    res.json({ year, types: activeTypes, rows });
  } catch (error) {
    sendDbError(res, error, "Failed to calculate leave balances");
  }
};

// GET /api/leave/summary -> numbers for the dashboard card
const getLeaveSummary = async (req, res) => {
  try {
    const today = req.query.today ?? todayStr();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) return res.status(400).json({ message: "today must be a date (YYYY-MM-DD)" });

    const [requests, employees, types] = await Promise.all([LeaveRequest.find(), Employee.find(), LeaveType.find()]);
    const pending = requests.filter((r) => r.status === "pending");
    const onLeave = requests.filter((r) => r.status === "approved" && r.startDate <= today && today <= r.endDate);
    const active = new Set(employees.filter((e) => e.isActive).map((e) => e.id));

    res.json({
      today,
      pendingCount: pending.length,
      pending: decorate(pending.sort((a, b) => a.startDate.localeCompare(b.startDate)).slice(0, 5), employees, types),
      onLeaveToday: decorate(onLeave.filter((r) => active.has(r.employeeId)), employees, types).sort((a, b) =>
        String(a.employee?.employeeNumber).localeCompare(String(b.employee?.employeeNumber), undefined, { numeric: true })
      ),
    });
  } catch (error) {
    sendDbError(res, error, "Failed to load the leave summary");
  }
};

export {
  getLeaveTypes, createLeaveType, updateLeaveType, deleteLeaveType,
  getLeaveRequests, createLeaveRequest, updateLeaveRequest, approveLeaveRequest, rejectLeaveRequest, deleteLeaveRequest,
  getLeaveBalances, getLeaveSummary,
};
