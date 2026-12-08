// Number of salary payments per year. This business pays 13 months.
// Override with PAYROLL_MONTHS_PER_YEAR in server/.env if it ever changes.
export const MONTHS_PER_YEAR = Number(process.env.PAYROLL_MONTHS_PER_YEAR) || 13;

// ---- Leave and attendance rules (all optional, set in server/.env) ----

// Public holidays (YYYY-MM-DD, comma separated). Weekends and these dates are never working days.
//   PAYROLL_HOLIDAYS=2026-01-01,2026-10-01,2026-12-25,2026-12-26
export const HOLIDAYS = new Set(
  String(process.env.PAYROLL_HOLIDAYS || "")
    .split(",")
    .map((d) => d.trim())
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
);

// Does pay drop for unpaid leave and unexcused absences? Default: yes. PAYROLL_ATTENDANCE_DEDUCTIONS=false turns it off.
// The daily rate is monthly salary / divisor. Divisor "actual" (default) = the working days (Mon-Fri, minus holidays)
// of that month. Set PAYROLL_WORKING_DAYS_DIVISOR=22 to always divide by a fixed number instead.
const divisorEnv = String(process.env.PAYROLL_WORKING_DAYS_DIVISOR || "actual").trim().toLowerCase();
export const ATTENDANCE_RULE = {
  enabled: String(process.env.PAYROLL_ATTENDANCE_DEDUCTIONS ?? "true").trim().toLowerCase() !== "false",
  divisor: divisorEnv !== "actual" && Number(divisorEnv) >= 1 && Number(divisorEnv) <= 31 ? Math.floor(Number(divisorEnv)) : "actual",
};
