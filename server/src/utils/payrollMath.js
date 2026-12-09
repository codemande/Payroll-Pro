import { ATTENDANCE_RULE } from "../config/payroll.js";
import { computeContributions, computeIncomeTax } from "./taxRules.js";
// Pure payroll math (no database). All money is computed in integer cents so totals add up.

// "Cents" are 1/10^decimals of the currency unit: decimals is 2 for USD / NGN / EUR and 0 for JPY (default 2).
const toCents = (amount, decimals = 2) => Math.round(Number(amount || 0) * 10 ** decimals);
const fromC = (cents, decimals = 2) => cents / 10 ** decimals;
export const fromCentsAmount = fromC;

// Percent of a cents amount, rounded to the nearest cent. Percentages have at most 2 decimals.
const percentOf = (cents, pct) => Math.round((cents * Math.round(Number(pct || 0) * 100)) / 10000);

// Start/end (UTC, inclusive) of the month containing `asOf`.
export const monthBounds = (asOf = new Date()) => {
  const y = asOf.getUTCFullYear();
  const m = asOf.getUTCMonth();
  return { start: new Date(Date.UTC(y, m, 1)), end: new Date(Date.UTC(y, m + 1, 1) - 1) };
};

// A deduction applies when it is active and its date range overlaps the pay period.
export const deductionApplies = (d, periodStart, periodEnd) => {
  if (d.isActive === false) return false;
  if (d.startDate && new Date(d.startDate) > periodEnd) return false;
  if (d.endDate && new Date(d.endDate) < periodStart) return false;
  return true;
};

export const toCentsAmount = toCents;

// Pay lost to unpaid leave and unexcused absences, in cents. Daily rate = salary / divisor, rounded to a cent,
// so the payslip arithmetic (days x daily rate) is exactly what is deducted. Never more than the salary itself.
// divisor "actual" = the working days of that month; a number = a fixed divisor (e.g. 22).
export const attendanceDeduction = (baseCents, attendance, rule = ATTENDANCE_RULE) => {
  const workingDays = attendance?.workingDays || 0;
  const days = (attendance?.unpaidLeaveDays || 0) + (attendance?.absentDays || 0);
  const divisor = rule.divisor === "actual" ? workingDays : rule.divisor;
  if (!rule.enabled || days <= 0 || !(divisor > 0)) return { dailyRateCents: divisor > 0 ? Math.round(baseCents / divisor) : 0, deductionDays: 0, cents: 0 };
  const dailyRateCents = Math.round(baseCents / divisor);
  return { dailyRateCents, deductionDays: days, cents: Math.min(baseCents, dailyRateCents * days) };
};

// rules: the tax rule set in force for the month (see taxRules.js), or null/undefined to use the employee's own
// tax rate, which is how payroll worked before rule sets existed.
export const computePayroll = ({ baseSalary, taxRate, deductions = [], asOf = new Date(), monthsPerYear, attendance, attendanceRule = ATTENDANCE_RULE, rules = null, decimals = 2 }) => {
  const fromCents = (c) => fromC(c, decimals);
  const { start, end } = monthBounds(asOf);

  // Gross = what was earned: salary minus unpaid leave / absence. Tax and percentage deductions apply to it.
  const basePay = toCents(baseSalary, decimals);
  const att = attendanceDeduction(basePay, attendance, attendanceRule);
  const gross = basePay - att.cents;

  // Statutory deductions (pension, social security, ...). The employee share comes off pay; the employer share is extra cost.
  const statutory = computeContributions(gross, rules, decimals);
  const taxable = Math.max(0, gross - statutory.relief);
  const incomeTax = computeIncomeTax({ taxableCents: taxable, monthsPerYear, rules, employeeRate: taxRate, decimals });
  const tax = incomeTax.cents;

  const statutoryLines = statutory.employee.map((l, i) => ({
    id: `statutory-${i}`,
    name: l.name,
    kind: "statutory",
    percentage: l.rate,
    cents: l.cents,
  }));
  const otherLines = deductions
    .filter((d) => deductionApplies(d, start, end))
    .map((d) => ({
      id: d.id,
      name: d.deductionType?.name ?? null,
      kind: "deduction",
      percentage: Number(d.percentage),
      cents: percentOf(gross, d.percentage),
    }));
  const lines = [...statutoryLines, ...otherLines];

  const totalDeductions = lines.reduce((sum, l) => sum + l.cents, 0);
  const net = gross - tax - totalDeductions;
  const employerTotal = statutory.employer.reduce((sum, l) => sum + l.cents, 0);

  return {
    period: { start: start.toISOString(), end: end.toISOString() },
    monthsPerYear,
    rules: rules ? { id: rules.id ?? null, name: rules.name, taxMethod: rules.taxMethod } : null,
    monthly: {
      basePay: fromCents(basePay),
      attendanceDeduction: fromCents(att.cents),
      attendance: {
        workingDays: attendance?.workingDays ?? 0,
        unpaidLeaveDays: attendance?.unpaidLeaveDays ?? 0,
        absentDays: attendance?.absentDays ?? 0,
        deductionDays: att.deductionDays,
        dailyRate: fromCents(att.dailyRateCents),
      },
      gross: fromCents(gross),
      taxableIncome: fromCents(taxable),
      tax: fromCents(tax),
      taxDetail: {
        method: incomeTax.method,
        rate: incomeTax.rate ?? null,
        taxableIncome: fromCents(taxable),
        bands: incomeTax.bands || [],
      },
      deductions: lines.map((l) => ({ id: l.id, name: l.name, kind: l.kind, percentage: l.percentage, amount: fromCents(l.cents) })),
      totalDeductions: fromCents(totalDeductions),
      net: fromCents(net),
      employerContributions: statutory.employer.map((l) => ({ name: l.name, percentage: l.rate, amount: fromCents(l.cents) })),
      employerTotal: fromCents(employerTotal),
      employerCost: fromCents(gross + employerTotal),
    },
    // Yearly = monthly cents x months, so it always equals the sum of the months.
    yearly: {
      gross: fromCents(gross * monthsPerYear),
      tax: fromCents(tax * monthsPerYear),
      totalDeductions: fromCents(totalDeductions * monthsPerYear),
      net: fromCents(net * monthsPerYear),
      employerTotal: fromCents(employerTotal * monthsPerYear),
    },
    // Legacy fields kept for older callers
    baseSalary: fromCents(basePay),
    tax: fromCents(tax),
    deductions: fromCents(totalDeductions),
    netSalary: fromCents(net),
  };
};
