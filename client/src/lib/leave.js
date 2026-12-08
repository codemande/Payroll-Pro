// Small pure helpers for the Leave and Attendance screens (no React), so they can be unit tested.
// Dates are plain "YYYY-MM-DD" strings and are handled in UTC, so time zones never move a day.

const DAY_MS = 86400000;
const toMs = (s) => Date.parse(`${s}T00:00:00Z`);
const toStr = (ms) => new Date(ms).toISOString().slice(0, 10);

export const currentMonth = (now = new Date()) => now.toISOString().slice(0, 7);
export const today = (now = new Date()) => now.toISOString().slice(0, 10);

// "2026-03", +1 -> "2026-04"
export const shiftMonth = (period, delta) => {
  const [y, m] = period.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + delta, 1)).toISOString().slice(0, 7);
};

export const fmtDate = (s) =>
  s ? new Date(toMs(String(s).slice(0, 10))).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "";

// "5 Mar 2026" or "5 Mar - 9 Mar 2026"
export const fmtRange = (start, end) => {
  if (!start) return "";
  if (!end || start === end) return fmtDate(start);
  const a = fmtDate(start);
  const b = fmtDate(end);
  return start.slice(0, 4) === end.slice(0, 4) ? `${a.replace(/ \d{4}$/, "")} - ${b}` : `${a} - ${b}`;
};

export const isWeekend = (s) => {
  const d = new Date(toMs(s)).getUTCDay();
  return d === 0 || d === 6;
};

// Mon-Fri days between two dates. The server also skips public holidays, so this is an estimate for the form.
export const weekdaysBetween = (start, end) => {
  if (!start || !end || end < start) return 0;
  let n = 0;
  for (let ms = toMs(start); ms <= toMs(end); ms += DAY_MS) if (!isWeekend(toStr(ms))) n++;
  return n;
};

export const requestStatus = {
  pending: { label: "Pending", badge: "badge-accent" },
  approved: { label: "Approved", badge: "badge-success" },
  rejected: { label: "Rejected", badge: "badge-danger" },
};

// What a register cell can hold. "leave" is never set by hand: approved leave fills it in.
export const cellStatus = {
  present: { letter: "P", label: "Present" },
  late: { letter: "L", label: "Late" },
  absent: { letter: "A", label: "Absent" },
  leave: { letter: "V", label: "On leave" },
};

// Allowance text for a balance: { allowance, used, pending, remaining }
export const balanceText = (b) => {
  if (!b || b.allowance === null) return "No limit";
  return `${b.remaining} of ${b.allowance} left`;
};

const blank = (v) => v === undefined || v === null || String(v).trim() === "";
const validDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && toStr(toMs(s)) === s;

// Mirrors the server's rules (server/src/utils/schemas.js + leaveController). "" means fine.
export const validateLeaveRequest = (f) => {
  if (blank(f.employeeId)) return "Employee is required";
  if (blank(f.leaveTypeId)) return "Leave type is required";
  if (blank(f.startDate)) return "Start date is required";
  if (blank(f.endDate)) return "End date is required";
  if (!validDate(f.startDate)) return "Start date is not a valid date";
  if (!validDate(f.endDate)) return "End date is not a valid date";
  if (f.endDate < f.startDate) return "End date cannot be before the start date";
  if (weekdaysBetween(f.startDate, f.endDate) < 1) return "Those dates have no working days (weekends do not count)";
  if (!blank(f.reason) && String(f.reason).trim().length > 500) return "Reason must be at most 500 characters";
  return "";
};

export const validateLeaveType = (f) => {
  if (blank(f.name)) return "Name is required";
  if (String(f.name).trim().length > 100) return "Name must be at most 100 characters";
  if (!blank(f.defaultDays)) {
    const n = Number(f.defaultDays);
    if (!Number.isFinite(n)) return "Yearly allowance must be a number";
    if (!Number.isInteger(n)) return "Yearly allowance must be a whole number";
    if (n < 0 || n > 366) return "Yearly allowance must be between 0 and 366";
  }
  return "";
};

// "Mon 3" style labels for the register's column heads
export const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

// Summary text under a register row, e.g. "2 absent, 1 unpaid leave". "" when nothing costs pay.
export const payImpactText = (s) => {
  const parts = [];
  if (s.absentDays) parts.push(`${s.absentDays} absent`);
  if (s.unpaidLeaveDays) parts.push(`${s.unpaidLeaveDays} unpaid leave`);
  return parts.join(", ");
};
