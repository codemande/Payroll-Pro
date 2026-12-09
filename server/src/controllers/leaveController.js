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
import { parseListQuery, runList } from "../utils/listQuery.js";
import { leaveTypeSpec, leaveRequestSpec, leaveBalanceSpec } from "../utils/listSpecs.js";
import { parseBulkRequest, selectTargets, bulkResult } from "../utils/bulk.js";
import { recordAudit, diff, snap, fieldList, employeeLabel as auditLabel, newBatchId } from "../utils/audit.js";
import { notifyLeaveDecided } from "../utils/notify.js";

// One audit entry for a leave request, always filed under the employee it is about.
const leaveEntry = (action, verb, request, employee, type, extra = {}) => ({
  action, entityType: "leave_request", entityId: request.id, entityLabel: `${type?.name ?? "Leave"}, ${request.startDate} to ${request.endDate}`, employeeId: request.employeeId,
  summary: `${verb} ${type?.name ?? "leave"} for ${auditLabel(employee) ?? "an employee"}, ${request.startDate} to ${request.endDate} (${request.days} day${request.days === 1 ? "" : "s"})`,
  ...extra,
});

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

// Plain list for dropdowns; q / status / paid / sort / page for the Leave types tab.
const getLeaveTypes = async (req, res) => {
  try {
    const parsed = parseListQuery(req.query, leaveTypeSpec);
    if (parsed.error) return res.status(400).json({ message: parsed.error });
    res.json(runList(await LeaveType.find(), parsed.value, leaveTypeSpec));
  } catch (error) {
    sendDbError(res, error, "Failed to fetch leave types");
  }
};

const createLeaveType = async (req, res) => {
  try {
    const parsed = validate(req.body, leaveTypeSchema);
    if (parsed.error) return res.status(400).json({ message: parsed.error });
    const created = await LeaveType.create({ isPaid: true, defaultDays: null, ...parsed.value });
    await recordAudit(req, {
      action: "leave_type.create", entityType: "leave_type", entityId: created.id, entityLabel: created.name,
      summary: `Added leave type ${created.name}`, changes: diff(null, snap.leaveType(created)),
    });
    res.status(201).json(created);
  } catch (error) {
    sendDbError(res, error, "Failed to create leave type", "A leave type with that name");
  }
};

const updateLeaveType = async (req, res) => {
  try {
    const parsed = validate(req.body, leaveTypeSchema, { partial: true });
    if (parsed.error) return res.status(400).json({ message: parsed.error });
    const before = await LeaveType.findById(req.params.id);
    const type = await LeaveType.update(req.params.id, parsed.value);
    if (!type) return res.status(404).json({ message: "Leave type not found" });
    const changes = diff(snap.leaveType(before), snap.leaveType(type));
    if (Object.keys(changes).length > 0) {
      await recordAudit(req, {
        action: "leave_type.update", entityType: "leave_type", entityId: type.id, entityLabel: type.name,
        summary: `Edited leave type ${type.name}: ${fieldList(changes)}`, changes,
      });
    }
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
    await recordAudit(req, {
      action: "leave_type.delete", entityType: "leave_type", entityId: type.id, entityLabel: type.name,
      summary: `Deleted leave type ${type.name}`, changes: diff(snap.leaveType(type), null),
    });
    res.json({ message: "Leave type deleted" });
  } catch (error) {
    sendDbError(res, error, "Failed to delete leave type");
  }
};

/* ---------------- Leave requests ---------------- */

// GET /api/leave/requests?status=&employeeId=&leaveTypeId=&from=&to=&q=&sort=&dir=&page=&pageSize=
// from/to (YYYY-MM-DD) keep requests that touch that window. Without page/pageSize every match is returned as an array.
const getLeaveRequests = async (req, res) => {
  try {
    const parsed = parseListQuery(req.query, leaveRequestSpec);
    if (parsed.error) return res.status(400).json({ message: parsed.error });

    const [requests, employees, types] = await Promise.all([LeaveRequest.find(), Employee.find(), LeaveType.find()]);
    res.json(runList(decorate(requests, employees, types), parsed.value, leaveRequestSpec));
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
    await recordAudit(req, leaveEntry("leave_request.create", status === "approved" ? "Recorded approved" : "Added", created, checked.value.employee, checked.value.type, {
      changes: diff(null, snap.leaveRequest(created)),
    }));
    if (status === "approved") {
      await notifyLeaveDecided({ employeeId: created.employeeId, status, typeName: checked.value.type.name, startDate: created.startDate, endDate: created.endDate, daysCount: created.days, requestId: created.id });
    }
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
    const changes = diff(snap.leaveRequest(existing), snap.leaveRequest(updated));
    if (Object.keys(changes).length > 0) {
      await recordAudit(req, leaveEntry("leave_request.update", "Edited", updated, checked.value.employee, checked.value.type, { changes }));
    }
    res.json(decorate([updated], [checked.value.employee], [checked.value.type])[0]);
  } catch (error) {
    sendDbError(res, error, "Failed to update the leave request");
  }
};

// The checks before approving a pending request: it must not overlap other leave for the same employee and must
// fit the yearly allowance (counting only approved leave). `others` = that employee's other non-rejected requests.
// Returns null when it can be approved, otherwise { status, message, code }.
const approvalProblem = (request, type, others) => {
  if (others.some((r) => rangesOverlap(r, request))) {
    return { status: 409, message: "This request now overlaps other leave for the same employee.", code: "LEAVE_OVERLAP" };
  }
  const short = type && balanceShortfall(type, request, others, { countPending: false });
  if (short) {
    return {
      status: 400,
      code: "LEAVE_BALANCE",
      message: `Cannot approve: only ${short.available} of ${short.allowance} ${type.name} days left for ${short.year}.`,
    };
  }
  return null;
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
      const problem = approvalProblem(existing, type, others);
      if (problem) return sendCheckError(res, problem);
    }

    const decided = await LeaveRequest.decide(existing.id, status, { by: await whoDecided(req.user), note: parsed.value.note });
    if (!decided) return res.status(409).json({ message: "This request was just decided. Reload the page.", code: "LEAVE_DECIDED" });
    const out = decorate([decided], employee ? [employee] : [], type ? [type] : [])[0];
    await recordAudit(req, leaveEntry(status === "approved" ? "leave_request.approve" : "leave_request.reject", status === "approved" ? "Approved" : "Rejected", decided, employee, type, {
      changes: { status: { from: "pending", to: status } }, metadata: parsed.value.note ? { note: parsed.value.note } : null,
    }));
    await notifyLeaveDecided({ employeeId: decided.employeeId, status, typeName: type?.name ?? "Leave", startDate: decided.startDate, endDate: decided.endDate, daysCount: decided.days, requestId: decided.id, note: parsed.value.note });
    res.json({ ...out, lockedMonths: status === "approved" ? await lockedMonths(decided.startDate, decided.endDate) : [] });
  } catch (error) {
    sendDbError(res, error, "Failed to update the leave request");
  }
};

const approveLeaveRequest = decide("approved");
const rejectLeaveRequest = decide("rejected");

// POST /api/leave/requests/bulk { action: "approve" | "reject", ids | matching, note? }
// Each request goes through exactly the checks of a single approve/reject (still pending? overlap? allowance?).
// Requests that fail a check are skipped with the reason; the others are decided. Rows are decided one by one
// and reported one by one (a decision on one employee never depends on another's), and requests are decided in the
// order given, so two overlapping requests for the same person cannot both be approved.
const bulkLeaveRequests = async (req, res) => {
  try {
    const request = parseBulkRequest(req.body, { actions: ["approve", "reject"], spec: leaveRequestSpec });
    if (request.error) return res.status(400).json({ message: request.error });
    const note = validate({ note: req.body.note }, leaveDecisionSchema);
    if (note.error) return res.status(400).json({ message: note.error });
    const status = request.action === "approve" ? "approved" : "rejected";

    const [requests, employees, types] = await Promise.all([LeaveRequest.find(), Employee.find(), LeaveType.find()]);
    const picked = selectTargets(decorate(requests, employees, types), request.target, leaveRequestSpec);
    if (picked.error) return res.status(400).json({ message: picked.error });

    const by = await whoDecided(req.user);
    const live = requests.map((r) => ({ ...r })); // the state other requests are checked against, updated as we go
    const typeById = new Map(types.map((t) => [t.id, t]));
    const succeeded = [];
    const skipped = [];
    const locked = new Set();
    const decidedRows = [];

    for (const r of picked.rows) {
      const label = `${r.employee ? `${r.employee.firstName} ${r.employee.lastName}` : "Deleted employee"}, ${r.startDate} to ${r.endDate}`;
      const skip = (reason, code) => skipped.push({ id: r.id, label, reason, code });

      if (r.status !== "pending") {
        skip(`Already ${r.status}`, "LEAVE_DECIDED");
        continue;
      }
      if (status === "approved") {
        const others = live.filter((x) => x.employeeId === r.employeeId && x.id !== r.id && x.status !== "rejected");
        const problem = approvalProblem(r, typeById.get(r.leaveTypeId), others);
        if (problem) {
          skip(problem.message, problem.code);
          continue;
        }
      }
      const decided = await LeaveRequest.decide(r.id, status, { by, note: note.value.note });
      if (!decided) {
        skip("It was just decided by someone else", "LEAVE_DECIDED");
        continue;
      }
      live.find((x) => x.id === r.id).status = status;
      succeeded.push({ id: r.id, label });
      decidedRows.push({ decided, employee: r.employee, type: typeById.get(r.leaveTypeId) });
      if (status === "approved") for (const month of await lockedMonths(decided.startDate, decided.endDate)) locked.add(month);
    }

    const batchId = newBatchId();
    await recordAudit(
      req,
      decidedRows.map(({ decided, employee, type }) =>
        leaveEntry(status === "approved" ? "leave_request.approve" : "leave_request.reject", `${status === "approved" ? "Approved" : "Rejected"} (bulk action)`, decided, employee, type, {
          changes: { status: { from: "pending", to: status } }, metadata: { bulk: true, batchId, ...(note.value.note ? { note: note.value.note } : {}) },
        })
      )
    );
    for (const { decided, type } of decidedRows) {
      await notifyLeaveDecided({ employeeId: decided.employeeId, status, typeName: type?.name ?? "Leave", startDate: decided.startDate, endDate: decided.endDate, daysCount: decided.days, requestId: decided.id, note: note.value.note });
    }

    res.json(
      bulkResult({
        action: request.action,
        requested: picked.rows.length,
        succeeded,
        skipped,
        missing: picked.missing,
        verb: status === "approved" ? "Approved" : "Rejected",
        noun: "request",
        nouns: "requests",
        // Months that already have a locked payroll run keep their payslips; the client mentions this.
        extra: { lockedMonths: [...locked].sort() },
      })
    );
  } catch (error) {
    sendDbError(res, error, "Failed to update the selected leave requests");
  }
};

// DELETE /api/leave/requests/:id  (cancels leave at any status; locked payroll runs are not touched)
const deleteLeaveRequest = async (req, res) => {
  try {
    const existing = await LeaveRequest.findById(req.params.id);
    if (!(await LeaveRequest.remove(req.params.id))) return res.status(404).json({ message: "Leave request not found" });
    if (existing) {
      const [employee, type] = await Promise.all([Employee.findById(existing.employeeId), LeaveType.findById(existing.leaveTypeId)]);
      await recordAudit(req, leaveEntry("leave_request.delete", "Deleted", existing, employee, type, { changes: diff(snap.leaveRequest(existing), null) }));
    }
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

    const parsed = parseListQuery(req.query, leaveBalanceSpec);
    if (parsed.error) return res.status(400).json({ message: parsed.error });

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

    // Plain: { year, types, rows } (all rows). With page/pageSize: { year, types, items, total, page, pageSize, pages }.
    const listed = runList(rows, parsed.value, leaveBalanceSpec);
    res.json(Array.isArray(listed) ? { year, types: activeTypes, rows: listed } : { year, types: activeTypes, ...listed });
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
  checkRequest, sendCheckError, // also used by the employee portal (controllers/meController.js)
  getLeaveTypes, createLeaveType, updateLeaveType, deleteLeaveType,
  getLeaveRequests, createLeaveRequest, updateLeaveRequest, approveLeaveRequest, rejectLeaveRequest, deleteLeaveRequest,
  getLeaveBalances, getLeaveSummary, bulkLeaveRequests,
};
