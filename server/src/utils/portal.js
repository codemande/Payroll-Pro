import crypto from "node:crypto";

// Temporary passwords: 12 characters from an alphabet without look-alikes (no 0/O, 1/l/I), shown as XXXX-XXXX-XXXX.
// Uses crypto.randomInt, so they cannot be guessed. They are returned to the admin ONCE and never logged or stored.
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
export const generateTempPassword = () => {
  const chars = Array.from({ length: 12 }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]);
  return [chars.slice(0, 4), chars.slice(4, 8), chars.slice(8)].map((g) => g.join("")).join("-");
};

// What an employee may know about their own payslip line. Run-level totals (the whole company's payroll)
// are deliberately left out.
export const payslipSummary = ({ run, line }) => ({
  period: run.period,
  lockedAt: run.lockedAt,
  gross: line.gross,
  tax: line.tax,
  totalDeductions: line.totalDeductions,
  attendanceDeduction: line.attendanceDeduction ?? 0,
  net: line.net,
});

// Full payslip (the stored snapshot) in the shape client/src/lib/payslip.js draws.
export const payslipDetail = ({ run, line }) => ({
  run: { period: run.period, status: "locked", lockedAt: run.lockedAt },
  line: {
    period: run.period,
    employeeNumber: line.employeeNumber,
    employeeName: line.employeeName,
    positionTitle: line.positionTitle,
    department: line.department,
    hireDate: line.hireDate,
    taxRate: line.taxRate,
    gross: line.gross,
    workingDays: line.workingDays,
    unpaidLeaveDays: line.unpaidLeaveDays,
    absentDays: line.absentDays,
    dailyRate: line.dailyRate,
    attendanceDeduction: line.attendanceDeduction,
    tax: line.tax,
    taxDetail: line.taxDetail,
    deductions: line.deductions,
    totalDeductions: line.totalDeductions,
    employerContributions: line.employerContributions,
    employerTotal: line.employerTotal,
    net: line.net,
  },
});

export const publicAccount = (account, email) =>
  account && {
    id: account.id,
    email: email ?? null,
    isActive: account.isActive,
    mustChangePassword: account.mustChangePassword,
    isDemo: account.isDemo,
    lastLoginAt: account.lastLoginAt,
    createdAt: account.createdAt,
  };
