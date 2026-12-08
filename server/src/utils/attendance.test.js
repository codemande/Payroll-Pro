import test from "node:test";
import assert from "node:assert/strict";
import {
  workingDaysBetween, workingDaysInMonth, monthRange, rangesOverlap, periodsBetween, requestDaysInYear,
  leaveBalance, balanceShortfall, summariseMonth, makeAttendanceLookup, isWorkingDay,
} from "./attendance.js";
import { computePayroll, attendanceDeduction } from "./payrollMath.js";

test("working days skip weekends and public holidays", () => {
  assert.equal(workingDaysBetween("2026-03-02", "2026-03-06"), 5); // Mon-Fri
  assert.equal(workingDaysBetween("2026-03-06", "2026-03-09"), 2); // Fri, Mon
  assert.equal(workingDaysBetween("2026-03-07", "2026-03-08"), 0); // weekend only
  assert.equal(workingDaysBetween("2026-03-02", "2026-03-06", new Set(["2026-03-04"])), 4);
  assert.equal(isWorkingDay("2026-03-04", new Set(["2026-03-04"])), false);
  assert.equal(workingDaysInMonth("2026-03", new Set()), 22);
  assert.equal(workingDaysInMonth("2026-02", new Set()), 20);
  assert.deepEqual(monthRange("2024-02"), { from: "2024-02-01", to: "2024-02-29" }); // leap year
});

test("ranges overlap when they share even one day", () => {
  const a = { startDate: "2026-03-02", endDate: "2026-03-06" };
  assert.equal(rangesOverlap(a, { startDate: "2026-03-06", endDate: "2026-03-10" }), true);
  assert.equal(rangesOverlap(a, { startDate: "2026-03-07", endDate: "2026-03-10" }), false);
  assert.equal(rangesOverlap(a, { startDate: "2026-02-20", endDate: "2026-03-02" }), true);
});

test("periodsBetween lists every month touched, across a year end", () => {
  assert.deepEqual(periodsBetween("2026-11-20", "2027-01-05"), ["2026-11", "2026-12", "2027-01"]);
  assert.deepEqual(periodsBetween("2026-03-02", "2026-03-06"), ["2026-03"]);
});

const annual = { id: "t1", name: "Annual", defaultDays: 20, isPaid: true };
const req = (o) => ({ id: "r", leaveTypeId: "t1", status: "approved", startDate: "2026-03-02", endDate: "2026-03-06", ...o });

test("balance counts approved and pending days of the year, per type", () => {
  const list = [
    req({ id: "a" }), // 5 approved
    req({ id: "b", status: "pending", startDate: "2026-04-06", endDate: "2026-04-07" }), // 2 pending
    req({ id: "c", status: "rejected", startDate: "2026-05-04", endDate: "2026-05-08" }), // ignored
    req({ id: "d", leaveTypeId: "other" }), // other type
    req({ id: "e", startDate: "2025-12-29", endDate: "2026-01-02" }), // spans the new year: 2 days in 2026 (Thu 1, Fri 2)... Jan 1 is a normal weekday here
  ];
  const b = leaveBalance(annual, list, 2026);
  assert.deepEqual(b, { allowance: 20, used: 5 + 2, pending: 2, remaining: 11 });
  assert.equal(requestDaysInYear(list[4], 2025), 3); // Mon-Wed of 2025
  assert.equal(leaveBalance({ ...annual, defaultDays: null }, list, 2026).remaining, null); // no limit
});

test("shortfall: refuses a request bigger than what is left, and ignores the request itself", () => {
  const others = [req({ id: "a", startDate: "2026-03-02", endDate: "2026-03-20" })]; // 15 days approved
  const candidate = { id: "new", startDate: "2026-05-04", endDate: "2026-05-15" }; // 10 days
  assert.deepEqual(balanceShortfall(annual, candidate, others), { year: 2026, allowance: 20, available: 5 });
  assert.equal(balanceShortfall(annual, { ...candidate, endDate: "2026-05-08" }, others), null); // exactly 5 left
  assert.equal(balanceShortfall({ ...annual, defaultDays: null }, candidate, others), null);
  // pending requests count against a NEW request but not when approving
  const pend = [req({ id: "p", status: "pending", startDate: "2026-03-02", endDate: "2026-03-20" })];
  assert.ok(balanceShortfall(annual, candidate, pend, { countPending: true }));
  assert.equal(balanceShortfall(annual, candidate, pend, { countPending: false }), null);
});

test("month summary: leave wins over a stored mark, late counts as attended, unmarked costs nothing", () => {
  const s = summariseMonth({
    period: "2026-03",
    holidays: new Set(),
    leave: [
      { startDate: "2026-03-02", endDate: "2026-03-03", paid: true },
      { startDate: "2026-03-04", endDate: "2026-03-04", paid: false },
    ],
    records: [
      { date: "2026-03-03", status: "absent" }, // on leave -> leave wins, not double counted
      { date: "2026-03-05", status: "absent" },
      { date: "2026-03-06", status: "late" },
      { date: "2026-03-09", status: "present" },
      { date: "2026-03-07", status: "absent" }, // Saturday -> ignored
    ],
  });
  assert.deepEqual(s, {
    period: "2026-03", workingDays: 22, presentDays: 1, lateDays: 1, absentDays: 1, paidLeaveDays: 2, unpaidLeaveDays: 1, unmarkedDays: 16,
  });
});

test("attendance lookup groups by employee", () => {
  const look = makeAttendanceLookup({
    holidays: new Set(),
    leave: [{ employeeId: "e1", startDate: "2026-03-02", endDate: "2026-03-02", paid: false }],
    records: [{ employeeId: "e2", date: "2026-03-02", status: "absent" }],
  });
  assert.equal(look("e1", "2026-03").unpaidLeaveDays, 1);
  assert.equal(look("e1", "2026-03").absentDays, 0);
  assert.equal(look("e2", "2026-03").absentDays, 1);
  assert.equal(look("nobody", "2026-03").unpaidLeaveDays, 0);
});

const rule = { enabled: true, divisor: "actual" };

test("deduction = daily rate (salary / working days, to the cent) x unpaid-leave and absent days", () => {
  // 100000.00 / 22 = 4545.4545 -> daily rate 4545.45; 3 days -> 13636.35
  const d = attendanceDeduction(10000000, { workingDays: 22, unpaidLeaveDays: 1, absentDays: 2 }, rule);
  assert.deepEqual(d, { dailyRateCents: 454545, deductionDays: 3, cents: 1363635 });
});

test("a fixed divisor replaces the month's working days; switching it off removes the deduction", () => {
  const att = { workingDays: 20, unpaidLeaveDays: 2, absentDays: 0 };
  assert.equal(attendanceDeduction(2600000, att, { enabled: true, divisor: 26 }).cents, 200000);
  assert.equal(attendanceDeduction(2600000, att, { enabled: false, divisor: "actual" }).cents, 0);
});

test("the deduction can never exceed the salary", () => {
  const d = attendanceDeduction(100000, { workingDays: 20, unpaidLeaveDays: 30, absentDays: 0 }, rule);
  assert.equal(d.cents, 100000);
});

test("payroll: tax and percentage deductions apply to pay after the attendance deduction", () => {
  const p = computePayroll({
    baseSalary: 2200,
    taxRate: 10,
    deductions: [{ id: "d", deductionType: { name: "Pension" }, percentage: 5, startDate: "2020-01-01" }],
    asOf: new Date("2026-03-15T00:00:00Z"),
    monthsPerYear: 13,
    attendance: { workingDays: 22, unpaidLeaveDays: 1, absentDays: 1 },
    attendanceRule: rule,
  });
  const m = p.monthly;
  assert.equal(m.basePay, 2200);
  assert.equal(m.attendanceDeduction, 200); // daily rate 100 x 2
  assert.equal(m.gross, 2000);
  assert.equal(m.tax, 200);
  assert.equal(m.totalDeductions, 100);
  assert.equal(m.net, 1700);
  assert.deepEqual(m.attendance, { workingDays: 22, unpaidLeaveDays: 1, absentDays: 1, deductionDays: 2, dailyRate: 100 });
  assert.equal(p.yearly.gross, 26000);
});

test("payroll without attendance data is unchanged", () => {
  const p = computePayroll({ baseSalary: 1000, taxRate: 10, asOf: new Date("2026-03-15T00:00:00Z"), monthsPerYear: 13 });
  assert.equal(p.monthly.attendanceDeduction, 0);
  assert.equal(p.monthly.gross, 1000);
  assert.equal(p.monthly.basePay, 1000);
});
