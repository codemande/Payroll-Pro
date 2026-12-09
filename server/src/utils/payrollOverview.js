// Pure dashboard numbers (no database): payroll cost per month, headcount by position and the
// deductions breakdown. Money is summed in integer cents, like the rest of the payroll maths.
import { computePayroll, monthBounds, toCentsAmount, fromCentsAmount } from "./payrollMath.js";
import { pickCurrentSalary } from "./salaryHistoryMath.js";
import { resolveRules } from "./taxRules.js";


// "YYYY-MM" for a date (UTC).
export const periodOf = (date) => date.toISOString().slice(0, 7);

// The last `count` calendar months ending with the month of `now`, oldest first. Each is a date on the 15th (UTC).
export const lastMonths = (now = new Date(), count = 12) =>
  Array.from({ length: count }, (_, i) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (count - 1 - i), 15)));

// Salary in force at the end of a month, from the employee's salary history.
// Before the first record: that record's previous salary (when known), else the first record's new salary.
// With no history at all: the stored base salary.
export const salaryInMonth = (history, monthEnd, fallback) => {
  if (!history || history.length === 0) return fallback;
  const current = pickCurrentSalary(history, monthEnd);
  if (current !== null) return current;
  const first = [...history].sort((a, b) => new Date(a.effectiveDate) - new Date(b.effectiveDate))[0];
  return first.previousSalary ?? first.newSalary ?? fallback;
};

// employees: active or not (only active ones are counted). deductions: active employee deductions.
// salaryHistory: every salary history record.
// lockedRuns: locked payroll runs ({ period, employeeCount, totals }). A month with a locked run shows the
// run's saved figures (marked `locked: true`) instead of a live estimate.
export const buildPayrollOverview = ({
  employees,
  deductions = [],
  salaryHistory = [],
  lockedRuns = [],
  now = new Date(),
  months = 12,
  monthsPerYear,
  attendanceLookup,
  ruleSets = [],
  decimals = 2,
}) => {
  const fromCents = (c) => fromCentsAmount(c, decimals);
  const toCents = (v) => toCentsAmount(v, decimals);
  const active = employees.filter((e) => e.isActive !== false);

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

  // Payroll cost per month. An employee is on the payroll from their hire date. Deactivation dates are not
  // stored, so past months use today's active employees.
  const lockedBy = new Map(lockedRuns.map((r) => [r.period, r]));
  const monthRows = lastMonths(now, months).map((asOf) => {
    const locked = lockedBy.get(periodOf(asOf));
    if (locked) {
      return {
        period: locked.period,
        gross: locked.totals.gross,
        tax: locked.totals.tax,
        deductions: locked.totals.totalDeductions,
        employer: locked.totals.employer ?? 0,
        net: locked.totals.net,
        attendanceDeduction: locked.totals.attendanceDeduction ?? 0,
        headcount: locked.employeeCount,
        locked: true,
      };
    }
    const { end } = monthBounds(asOf);
    let gross = 0, tax = 0, ded = 0, net = 0, att = 0, employer = 0, headcount = 0;
    const rules = resolveRules(ruleSets, asOf);
    for (const e of active) {
      if (e.hireDate && new Date(e.hireDate) > end) continue;
      const p = computePayroll({
        baseSalary: salaryInMonth(historyBy.get(e.id), end, e.baseSalary),
        taxRate: e.taxRate,
        deductions: deductionsBy.get(e.id) || [],
        asOf,
        monthsPerYear,
        attendance: attendanceLookup?.(e.id, periodOf(asOf)),
        rules,
        decimals,
      });
      employer += toCents(p.monthly.employerTotal);
      att += toCents(p.monthly.attendanceDeduction);
      gross += toCents(p.monthly.gross);
      tax += toCents(p.monthly.tax);
      ded += toCents(p.monthly.totalDeductions);
      net += toCents(p.monthly.net);
      headcount++;
    }
    return {
      period: periodOf(asOf),
      gross: fromCents(gross),
      tax: fromCents(tax),
      deductions: fromCents(ded),
      employer: fromCents(employer),
      net: fromCents(net),
      attendanceDeduction: fromCents(att),
      headcount,
      locked: false,
    };
  });

  // Headcount by position (active employees, today).
  const positions = new Map();
  for (const e of active) {
    const key = e.position?.id || "none";
    if (!positions.has(key)) {
      positions.set(key, { position: e.position?.title || "Unassigned", department: e.position?.department || "", count: 0 });
    }
    positions.get(key).count++;
  }
  const headcountByPosition = [...positions.values()].sort((a, b) => b.count - a.count || a.position.localeCompare(b.position));

  // Deductions for the current month, grouped by deduction type.
  const byType = new Map();
  const currentRules = resolveRules(ruleSets, now);
  for (const e of active) {
    const p = computePayroll({
      baseSalary: e.baseSalary,
      taxRate: e.taxRate,
      deductions: deductionsBy.get(e.id) || [],
      asOf: now,
      monthsPerYear,
      attendance: attendanceLookup?.(e.id, periodOf(now)),
      rules: currentRules,
      decimals,
    });
    for (const line of p.monthly.deductions) {
      const name = line.name || "Other";
      if (!byType.has(name)) byType.set(name, { name, cents: 0, employees: new Set() });
      const t = byType.get(name);
      t.cents += toCents(line.amount);
      t.employees.add(e.id);
    }
  }
  const items = [...byType.values()]
    .map((t) => ({ name: t.name, amount: fromCents(t.cents), employees: t.employees.size }))
    .sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name));
  const totalCents = [...byType.values()].reduce((s, t) => s + t.cents, 0);

  return {
    monthsPerYear,
    months: monthRows,
    headcountByPosition,
    deductionsBreakdown: { period: periodOf(now), total: fromCents(totalCents), items },
  };
};
