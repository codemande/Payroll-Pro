// Pure leave / attendance maths (no database). Dates are plain "YYYY-MM-DD" strings, handled in UTC,
// so time zones can never move a day.
import { HOLIDAYS } from "../config/payroll.js";

const DAY_MS = 86400000;
const toMs = (s) => Date.parse(`${s}T00:00:00Z`);
const toStr = (ms) => new Date(ms).toISOString().slice(0, 10);

export const addDays = (s, n) => toStr(toMs(s) + n * DAY_MS);
export const dayOfWeek = (s) => new Date(toMs(s)).getUTCDay(); // 0 = Sunday
export const isWeekend = (s) => {
  const d = dayOfWeek(s);
  return d === 0 || d === 6;
};
export const isWorkingDay = (s, holidays = HOLIDAYS) => !isWeekend(s) && !holidays.has(s);

// Every date from..to inclusive (empty when to < from).
export const eachDay = (from, to) => {
  const out = [];
  for (let ms = toMs(from); ms <= toMs(to); ms += DAY_MS) out.push(toStr(ms));
  return out;
};

export const workingDaysBetween = (from, to, holidays = HOLIDAYS) => eachDay(from, to).filter((d) => isWorkingDay(d, holidays)).length;

// "2026-03" -> { from: "2026-03-01", to: "2026-03-31" }
export const monthRange = (period) => {
  const [y, m] = period.split("-").map(Number);
  return { from: `${period}-01`, to: toStr(Date.UTC(y, m, 0)) };
};
export const workingDaysInMonth = (period, holidays = HOLIDAYS) => {
  const { from, to } = monthRange(period);
  return workingDaysBetween(from, to, holidays);
};

// Two inclusive date ranges overlap?
export const rangesOverlap = (a, b) => a.startDate <= b.endDate && b.startDate <= a.endDate;

// Months ("YYYY-MM") touched by a date range.
export const periodsBetween = (from, to) => {
  const out = [];
  for (let p = from.slice(0, 7); p <= to.slice(0, 7); ) {
    out.push(p);
    const [y, m] = p.split("-").map(Number);
    p = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
  }
  return out;
};

// ---------- Leave balances ----------

// Working days of a request that fall inside one calendar year (a request can span New Year).
export const requestDaysInYear = (req, year, holidays = HOLIDAYS) => {
  const from = req.startDate > `${year}-01-01` ? req.startDate : `${year}-01-01`;
  const to = req.endDate < `${year}-12-31` ? req.endDate : `${year}-12-31`;
  return from > to ? 0 : workingDaysBetween(from, to, holidays);
};

// allowance null = no limit. used = approved days, pending = days waiting for a decision.
export const leaveBalance = (type, requests, year, holidays = HOLIDAYS) => {
  let used = 0;
  let pending = 0;
  for (const r of requests) {
    if (r.leaveTypeId !== type.id) continue;
    const n = requestDaysInYear(r, year, holidays);
    if (r.status === "approved") used += n;
    else if (r.status === "pending") pending += n;
  }
  const allowance = type.defaultDays ?? null;
  return { allowance, used, pending, remaining: allowance === null ? null : Math.max(0, allowance - used - pending) };
};

// Would adding `candidate` break the yearly allowance? Looks at every year it touches.
// `countPending` = also count other pending requests against the allowance (true when creating).
// Returns null when fine, or { year, allowance, available } for the first year that is short.
export const balanceShortfall = (type, candidate, otherRequests, { countPending = true, holidays = HOLIDAYS } = {}) => {
  if (type.defaultDays === null || type.defaultDays === undefined) return null;
  for (let year = Number(candidate.startDate.slice(0, 4)); year <= Number(candidate.endDate.slice(0, 4)); year++) {
    const need = requestDaysInYear(candidate, year, holidays);
    if (need === 0) continue;
    let taken = 0;
    for (const r of otherRequests) {
      if (r.leaveTypeId !== type.id || r.id === candidate.id) continue;
      if (r.status === "approved" || (countPending && r.status === "pending")) taken += requestDaysInYear(r, year, holidays);
    }
    const available = Math.max(0, type.defaultDays - taken);
    if (need > available) return { year, allowance: type.defaultDays, available };
  }
  return null;
};

// ---------- Monthly attendance ----------

export const ATTENDANCE_STATUSES = ["present", "absent", "late"]; // what an admin can record; "leave" is derived

// Day-by-day picture of one employee for one month.
//   leave:   approved requests [{ startDate, endDate, paid, typeName? }]
//   records: stored marks [{ date, status }]
// Approved leave always wins over a stored mark (so a day is never both on leave and absent).
// Returns { workingDays, days: Map(date -> { status, source, paid?, typeName? }) } for working days only.
export const monthDays = ({ period, leave = [], records = [], holidays = HOLIDAYS }) => {
  const { from, to } = monthRange(period);
  const marks = new Map(records.map((r) => [r.date, r.status]));
  const days = new Map();
  for (const date of eachDay(from, to)) {
    if (!isWorkingDay(date, holidays)) continue;
    const l = leave.find((x) => x.startDate <= date && date <= x.endDate);
    if (l) days.set(date, { status: "leave", source: "leave", paid: l.paid, typeName: l.typeName ?? null });
    else if (marks.has(date)) days.set(date, { status: marks.get(date), source: "record" });
  }
  return { workingDays: workingDaysInMonth(period, holidays), days };
};

// Counts for the month. Pay uses unpaidLeaveDays + absentDays. Late counts as attended. Unmarked days cost nothing.
export const summariseMonth = (input) => {
  const { workingDays, days } = monthDays(input);
  const s = { period: input.period, workingDays, presentDays: 0, lateDays: 0, absentDays: 0, paidLeaveDays: 0, unpaidLeaveDays: 0 };
  for (const d of days.values()) {
    if (d.status === "present") s.presentDays++;
    else if (d.status === "late") s.lateDays++;
    else if (d.status === "absent") s.absentDays++;
    else if (d.status === "leave") d.paid ? s.paidLeaveDays++ : s.unpaidLeaveDays++;
  }
  s.unmarkedDays = workingDays - s.presentDays - s.lateDays - s.absentDays - s.paidLeaveDays - s.unpaidLeaveDays;
  return s;
};

// Lookup built once per request: (employeeId, period) -> summary.
//   leave: approved requests [{ employeeId, startDate, endDate, paid, typeName? }], records: [{ employeeId, date, status }]
export const makeAttendanceLookup = ({ leave = [], records = [], holidays = HOLIDAYS } = {}) => {
  const leaveBy = new Map();
  for (const l of leave) (leaveBy.get(l.employeeId) ?? leaveBy.set(l.employeeId, []).get(l.employeeId)).push(l);
  const recordsBy = new Map();
  for (const r of records) (recordsBy.get(r.employeeId) ?? recordsBy.set(r.employeeId, []).get(r.employeeId)).push(r);
  return (employeeId, period) =>
    summariseMonth({ period, leave: leaveBy.get(employeeId) || [], records: recordsBy.get(employeeId) || [], holidays });
};
