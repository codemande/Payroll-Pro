// Small pure helpers for the payroll runs screens (no React), so they can be unit tested.
import { toCsv } from "./csv.js";
import { deductionLabel } from "./taxRules.js";

export const currentPeriod = (now = new Date()) => now.toISOString().slice(0, 7);

// Months with a run already, from the list the server returns -> Map(period -> run)
export const runsByPeriod = (runs = []) => new Map(runs.map((r) => [r.period, r]));

// "2026-06" is selectable when it is not in the future and has no run yet.
export const periodProblem = (period, runs = [], now = new Date()) => {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period || "")) return "Choose a month.";
  if (period > currentPeriod(now)) return "You cannot run payroll for a future month.";
  const existing = runsByPeriod(runs).get(period);
  if (existing) return `A payroll run for this month already exists (${existing.status}).`;
  return "";
};

export const statusLabel = (status) => (status === "locked" ? "Locked" : "Draft");

// Summed in thousandths (enough for every currency, KWD has 3 decimals) so there is no floating point noise
const milli = (v) => Math.round((Number(v) || 0) * 1000);
const sumOf = (lines, key) => lines.reduce((t, l) => t + milli(l[key]), 0) / 1000;

// CSV of one run: one row per employee plus a totals row. Money stays numeric.
// partial: true when `lines` is only some of the run's lines (selected rows). The totals row is then the total of
// those lines, labelled as such, so it never looks like the whole run's total.
export const runToCsv = (run, lines, { partial = false } = {}) => {
  const cols = [
    { header: "Period", value: () => run.period },
    { header: "Status", value: () => statusLabel(run.status) },
    { header: "Currency", value: () => run.currency || "" },
    { header: "Employee #", value: (l) => l.employeeNumber },
    { header: "Name", value: (l) => l.employeeName },
    { header: "Position", value: (l) => l.positionTitle || "" },
    { header: "Department", value: (l) => l.department || "" },
    { header: "Base pay", value: (l) => Math.round((l.gross + (l.attendanceDeduction || 0)) * 100) / 100 },
    { header: "Unpaid leave days", value: (l) => l.unpaidLeaveDays ?? 0 },
    { header: "Absent days", value: (l) => l.absentDays ?? 0 },
    { header: "Unpaid leave / absence deduction", value: (l) => l.attendanceDeduction || 0 },
    { header: "Gross", value: (l) => l.gross },
    { header: "Income tax", value: (l) => l.tax },
    { header: "Statutory deductions", value: (l) => (l.deductions || []).filter((d) => d.kind === "statutory").map((d) => `${deductionLabel(d)}: ${d.amount}`).join("; ") },
    { header: "Other deductions", value: (l) => (l.deductions || []).filter((d) => d.kind !== "statutory").map((d) => `${deductionLabel(d)}: ${d.amount}`).join("; ") },
    { header: "Total deductions", value: (l) => l.totalDeductions },
    { header: "Net pay", value: (l) => l.net },
    { header: "Employer contributions", value: (l) => l.employerTotal ?? 0 },
  ];
  const total = partial
    ? {
        employeeNumber: "SELECTED TOTAL",
        employeeName: `${lines.length} ${lines.length === 1 ? "employee" : "employees"}`,
        gross: sumOf(lines, "gross"),
        attendanceDeduction: sumOf(lines, "attendanceDeduction"),
        unpaidLeaveDays: "",
        absentDays: "",
        tax: sumOf(lines, "tax"),
        deductions: [],
        totalDeductions: sumOf(lines, "totalDeductions"),
        net: sumOf(lines, "net"),
        employerTotal: sumOf(lines, "employerTotal"),
      }
    : {
        employeeNumber: "TOTAL",
        employeeName: `${run.employeeCount} employees`,
        gross: run.totals.gross,
        attendanceDeduction: run.totals.attendanceDeduction || 0,
        unpaidLeaveDays: "",
        absentDays: "",
        tax: run.totals.tax,
        deductions: [],
        totalDeductions: run.totals.totalDeductions,
        net: run.totals.net,
        employerTotal: run.totals.employer || 0,
      };
  return toCsv([...lines, total], cols);
};
