// Pure payroll-run maths (no database): turns employees + deductions into the snapshot lines of a run.
// It reuses computePayroll, so a run's numbers are exactly what the live payslip would show.
import { computePayroll, monthBounds, toCentsAmount, fromCentsAmount } from "./payrollMath.js";
import { salaryInMonth } from "./payrollOverview.js";
import { snapshotRules } from "./taxRules.js";
import { currencyDecimals } from "./currency.js";

const decimalsOf = (currency) => (currency ? currencyDecimals(currency) : 2);

export const PERIOD_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;

// "YYYY-MM" -> { value: date inside that month } or { error }.
export const parseRunPeriod = (period, now = new Date()) => {
  const m = PERIOD_RE.exec(String(period ?? ""));
  if (!m) return { error: "period must be in YYYY-MM format" };
  const value = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 15));
  const thisMonth = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 15);
  if (value.getTime() > thisMonth) return { error: "You cannot run payroll for a future month" };
  return { value };
};


// employees: all employees. deductions: active employee deductions. salaryHistory: all salary records.
// Returns { lines, totals, skippedInactive, skippedNotHired }.
// rules: the tax rule set in force for the month (or null). It is saved on the run so the run keeps its own copy.
export const buildRunSnapshot = ({ employees, deductions = [], salaryHistory = [], asOf, monthsPerYear, attendanceLookup, rules = null, decimals = 2 }) => {
  const { end } = monthBounds(asOf);
  const period = asOf.toISOString().slice(0, 7);

  const historyBy = new Map();
  for (const h of salaryHistory) {
    if (!historyBy.has(h.employee)) historyBy.set(h.employee, []);
    historyBy.get(h.employee).push(h);
  }
  const deductionsBy = new Map();
  for (const d of deductions) {
    if (!deductionsBy.has(d.employee)) deductionsBy.set(d.employee, []);
    deductionsBy.get(d.employee).push(d);
  }

  let skippedInactive = 0;
  let skippedNotHired = 0;
  const lines = [];

  const ordered = [...employees].sort((a, b) => String(a.employeeNumber).localeCompare(String(b.employeeNumber), undefined, { numeric: true }));
  for (const e of ordered) {
    if (e.isActive === false) {
      skippedInactive++;
      continue;
    }
    if (e.hireDate && new Date(e.hireDate) > end) {
      skippedNotHired++;
      continue;
    }
    const p = computePayroll({
      baseSalary: salaryInMonth(historyBy.get(e.id), end, e.baseSalary),
      taxRate: e.taxRate,
      deductions: deductionsBy.get(e.id) || [],
      asOf,
      monthsPerYear,
      attendance: attendanceLookup?.(e.id, period),
      rules,
      decimals,
    });
    lines.push({
      employeeId: e.id,
      employeeNumber: e.employeeNumber,
      employeeName: `${e.firstName || ""} ${e.lastName || ""}`.trim() || e.employeeNumber,
      positionTitle: e.position?.title || null,
      department: e.position?.department || null,
      hireDate: e.hireDate || null,
      taxRate: e.taxRate,
      gross: p.monthly.gross,
      workingDays: p.monthly.attendance.workingDays,
      unpaidLeaveDays: p.monthly.attendance.unpaidLeaveDays,
      absentDays: p.monthly.attendance.absentDays,
      dailyRate: p.monthly.attendance.dailyRate,
      attendanceDeduction: p.monthly.attendanceDeduction,
      tax: p.monthly.tax,
      taxDetail: { method: p.monthly.taxDetail.method, rate: p.monthly.taxDetail.rate, taxableIncome: p.monthly.taxDetail.taxableIncome, bands: p.monthly.taxDetail.bands },
      deductions: p.monthly.deductions.map((d) => ({ name: d.name, kind: d.kind, percentage: d.percentage, amount: d.amount })),
      totalDeductions: p.monthly.totalDeductions,
      employerContributions: p.monthly.employerContributions,
      employerTotal: p.monthly.employerTotal,
      net: p.monthly.net,
    });
  }

  return { lines, totals: sumLines(lines, decimals), skippedInactive, skippedNotHired, rules: snapshotRules(rules) };
};

// Exact totals (summed in cents).
export const sumLines = (lines, decimals = 2) => {
  const sum = (key) => fromCentsAmount(lines.reduce((t, l) => t + toCentsAmount(l[key] ?? 0, decimals), 0), decimals);
  return { gross: sum("gross"), tax: sum("tax"), totalDeductions: sum("totalDeductions"), net: sum("net"), attendanceDeduction: sum("attendanceDeduction"), employer: sum("employerTotal") };
};

// A stored line -> the same shape computePayroll returns (plus a `snapshot` block), so the client
// shows a locked payslip with the same code as a live one.
export const lineToPayroll = (run, line) => {
  const mpy = run.monthsPerYear;
  const decimals = decimalsOf(run.currency);
  const fromCents = (c) => fromCentsAmount(c, decimals);
  const cents = (v) => toCentsAmount(v, decimals);
  const yearly = (v) => fromCents(cents(v) * mpy);
  const { start, end } = monthBounds(new Date(Date.UTC(Number(run.period.slice(0, 4)), Number(run.period.slice(5, 7)) - 1, 15)));
  return {
    source: "locked",
    runId: run.id,
    runStatus: run.status,
    currency: run.currency ?? null,
    lockedAt: run.lockedAt,
    period: { start: start.toISOString(), end: end.toISOString() },
    monthsPerYear: mpy,
    monthly: {
      basePay: fromCents(cents(line.gross) + cents(line.attendanceDeduction)),
      attendanceDeduction: line.attendanceDeduction ?? 0,
      attendance: {
        workingDays: line.workingDays ?? 0,
        unpaidLeaveDays: line.unpaidLeaveDays ?? 0,
        absentDays: line.absentDays ?? 0,
        deductionDays: (line.unpaidLeaveDays ?? 0) + (line.absentDays ?? 0),
        dailyRate: line.dailyRate ?? 0,
      },
      gross: line.gross,
      taxableIncome: line.taxDetail?.taxableIncome ?? line.gross,
      tax: line.tax,
      taxDetail: line.taxDetail ?? { method: "employee_rate", rate: line.taxRate, taxableIncome: line.gross, bands: [] },
      deductions: line.deductions.map((d, i) => ({ id: `${line.id}-${i}`, name: d.name, kind: d.kind ?? "deduction", percentage: d.percentage, amount: d.amount })),
      totalDeductions: line.totalDeductions,
      employerContributions: line.employerContributions ?? [],
      employerTotal: line.employerTotal ?? 0,
      employerCost: fromCents(cents(line.gross) + cents(line.employerTotal ?? 0)),
      net: line.net,
    },
    yearly: {
      gross: yearly(line.gross),
      tax: yearly(line.tax),
      totalDeductions: yearly(line.totalDeductions),
      net: yearly(line.net),
      employerTotal: yearly(line.employerTotal ?? 0),
    },
    rules: run.rules ? { id: run.rules.id, name: run.rules.name, taxMethod: run.rules.taxMethod } : null,
    snapshot: {
      employeeNumber: line.employeeNumber,
      employeeName: line.employeeName,
      positionTitle: line.positionTitle,
      department: line.department,
      hireDate: line.hireDate,
      taxRate: line.taxRate,
    },
    baseSalary: fromCents(cents(line.gross) + cents(line.attendanceDeduction)),
  };
};
