import Attendance from "../models/Attendance.model.js";
import Employee from "../models/Employee.model.js";
import LeaveRequest from "../models/LeaveRequest.model.js";
import LeaveType from "../models/LeaveType.model.js";
import PayrollRun from "../models/PayrollRun.model.js";
import { sendDbError } from "../utils/httpErrors.js";
import { validate } from "../utils/validators.js";
import { isUuid } from "../config/db.js";
import { HOLIDAYS } from "../config/payroll.js";
import { recordAudit, employeeLabel as auditLabel } from "../utils/audit.js";
import { monthRange, eachDay, isWorkingDay, isWeekend, dayOfWeek, monthDays, summariseMonth, ATTENDANCE_STATUSES } from "../utils/attendance.js";

const PERIOD_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;
const MAX_EMPLOYEES = 500;
const MAX_DATES = 62;

const byNumber = (a, b) => String(a.employeeNumber).localeCompare(String(b.employeeNumber), undefined, { numeric: true });

// GET /api/attendance?month=YYYY-MM -> the month's register: one row per employee, one cell per working day
// that has something recorded (approved leave shows as "leave" automatically).
const getMonthAttendance = async (req, res) => {
  try {
    const month = req.query.month ?? new Date().toISOString().slice(0, 7);
    if (!PERIOD_RE.test(month)) return res.status(400).json({ message: "month must be in YYYY-MM format" });
    const { from, to } = monthRange(month);

    const [employees, types, leave, records, lockedRun] = await Promise.all([
      Employee.find(),
      LeaveType.find(),
      LeaveRequest.findApprovedOverlapping(from, to),
      Attendance.findInRange(from, to),
      PayrollRun.findLockedByPeriod(month),
    ]);
    const typeBy = new Map(types.map((t) => [t.id, t]));
    const leaveBy = new Map();
    for (const l of leave) {
      const t = typeBy.get(l.leaveTypeId);
      (leaveBy.get(l.employeeId) ?? leaveBy.set(l.employeeId, []).get(l.employeeId)).push({
        startDate: l.startDate, endDate: l.endDate, paid: t?.isPaid !== false, typeName: t?.name ?? null,
      });
    }
    const recordsBy = new Map();
    for (const r of records) (recordsBy.get(r.employeeId) ?? recordsBy.set(r.employeeId, []).get(r.employeeId)).push(r);

    const rows = employees
      .filter((e) => e.isActive !== false && (!e.hireDate || e.hireDate.slice(0, 10) <= to))
      .sort(byNumber)
      .map((e) => {
        const input = { period: month, leave: leaveBy.get(e.id) || [], records: recordsBy.get(e.id) || [] };
        const { days } = monthDays(input);
        return {
          employeeId: e.id,
          employeeNumber: e.employeeNumber,
          name: `${e.firstName || ""} ${e.lastName || ""}`.trim(),
          hireDate: e.hireDate,
          cells: Object.fromEntries(days),
          summary: summariseMonth(input),
        };
      });

    res.json({
      month,
      locked: Boolean(lockedRun),
      workingDays: rows[0]?.summary.workingDays ?? summariseMonth({ period: month }).workingDays,
      days: eachDay(from, to).map((date) => ({
        date,
        weekday: dayOfWeek(date),
        weekend: isWeekend(date),
        holiday: HOLIDAYS.has(date),
        working: isWorkingDay(date),
      })),
      rows,
    });
  } catch (error) {
    sendDbError(res, error, "Failed to load attendance");
  }
};

// POST /api/attendance/mark  { employeeIds: [uuid], dates: ["YYYY-MM-DD"], status: "present" | "absent" | "late" | "clear" }
// Weekends, public holidays, days of approved leave, days before hire and future days are skipped (and counted).
const markAttendance = async (req, res) => {
  try {
    const body = req.body ?? {};
    const { employeeIds, dates, status } = body;
    const onlyEmpty = body.onlyEmpty === true; // fill blanks only: never overwrite a mark that is already there
    if (body.onlyEmpty !== undefined && typeof body.onlyEmpty !== "boolean") return res.status(400).json({ message: "onlyEmpty must be true or false" });
    if (onlyEmpty && status === "clear") return res.status(400).json({ message: "onlyEmpty cannot be used with clear" });
    if (![...ATTENDANCE_STATUSES, "clear"].includes(status)) {
      return res.status(400).json({ message: `status must be one of: ${[...ATTENDANCE_STATUSES, "clear"].join(", ")}` });
    }
    if (!Array.isArray(employeeIds) || employeeIds.length === 0) return res.status(400).json({ message: "Choose at least one employee" });
    if (employeeIds.length > MAX_EMPLOYEES) return res.status(400).json({ message: `You can mark at most ${MAX_EMPLOYEES} employees at once` });
    if (!employeeIds.every(isUuid)) return res.status(400).json({ message: "One of the employees is not valid" });
    if (!Array.isArray(dates) || dates.length === 0) return res.status(400).json({ message: "Choose at least one date" });
    if (dates.length > MAX_DATES) return res.status(400).json({ message: `You can mark at most ${MAX_DATES} days at once` });
    for (const d of dates) {
      const v = validate({ date: d }, { date: { type: "date", label: "Date", required: true, dateOnly: true } });
      if (v.error) return res.status(400).json({ message: v.error });
    }

    const today = new Date().toISOString().slice(0, 10);
    if (dates.some((d) => d > today)) return res.status(400).json({ message: "You cannot mark attendance for a future date" });

    const ids = [...new Set(employeeIds)];
    const uniqueDates = [...new Set(dates)].sort();

    const periods = [...new Set(uniqueDates.map((d) => d.slice(0, 7)))];
    for (const p of periods) {
      if (await PayrollRun.findLockedByPeriod(p)) {
        return res.status(409).json({ message: `Payroll for ${p} is locked, so its attendance can no longer be changed.`, code: "PERIOD_LOCKED" });
      }
    }

    const all = await Employee.find();
    const emp = new Map(all.map((e) => [e.id, e]));
    if (ids.some((id) => !emp.has(id))) return res.status(404).json({ message: "Employee not found" });
    if (ids.some((id) => emp.get(id).isActive === false)) return res.status(400).json({ message: "An inactive employee cannot be marked" });

    const leave = await LeaveRequest.findApprovedOverlapping(uniqueDates[0], uniqueDates.at(-1));
    const onLeave = (employeeId, date) => leave.some((l) => l.employeeId === employeeId && l.startDate <= date && date <= l.endDate);

    const marked = onlyEmpty
      ? new Set((await Attendance.findInRange(uniqueDates[0], uniqueDates.at(-1))).map((r) => `${r.employeeId}|${r.date}`))
      : new Set();
    const skipped = { nonWorking: 0, leave: 0, notHired: 0, marked: 0 };
    const pairs = [];
    for (const employeeId of ids) {
      for (const date of uniqueDates) {
        if (!isWorkingDay(date)) skipped.nonWorking++;
        else if (emp.get(employeeId).hireDate && emp.get(employeeId).hireDate.slice(0, 10) > date) skipped.notHired++;
        else if (onLeave(employeeId, date)) skipped.leave++;
        else if (marked.has(`${employeeId}|${date}`)) skipped.marked++;
        else pairs.push({ employeeId, date });
      }
    }

    if (pairs.length > 0) {
      if (status === "clear") await Attendance.clear(pairs);
      else await Attendance.mark(pairs, status);
    }
    if (pairs.length > 0) {
      const who = ids.length === 1 ? emp.get(ids[0]) : null;
      const range = uniqueDates.length === 1 ? uniqueDates[0] : `${uniqueDates[0]} to ${uniqueDates.at(-1)}`;
      await recordAudit(req, {
        action: "attendance.mark", entityType: "attendance", entityLabel: who ? auditLabel(who) : `${ids.length} employees`, employeeId: who?.id ?? null,
        summary: `${status === "clear" ? "Cleared attendance" : `Marked ${status}`} for ${who ? auditLabel(who) : `${ids.length} employees`}, ${range} (${pairs.length} day${pairs.length === 1 ? "" : "s"})`,
        metadata: { status, saved: pairs.length, employees: ids.length, from: uniqueDates[0], to: uniqueDates.at(-1), onlyEmpty },
      });
    }
    res.json({ status, saved: pairs.length, skipped });
  } catch (error) {
    sendDbError(res, error, "Failed to save attendance");
  }
};

export { getMonthAttendance, markAttendance };
