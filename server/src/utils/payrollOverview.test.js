import test from "node:test";
import assert from "node:assert/strict";
import { buildPayrollOverview, lastMonths, salaryInMonth } from "./payrollOverview.js";

const now = new Date(Date.UTC(2026, 5, 20)); // June 2026
const pos = (id, title) => ({ id, title, department: "Ops" });
const emp = (o) => ({ id: "e1", isActive: true, baseSalary: 1000, taxRate: 10, hireDate: "2020-01-01", position: pos("p1", "Cashier"), ...o });
const ded = (o) => ({ id: "d", employee: "e1", isActive: true, percentage: 5, startDate: "2020-01-01", endDate: null, deductionType: { name: "Pension" }, ...o });
const build = (o) => buildPayrollOverview({ now, monthsPerYear: 13, ...o });

test("lastMonths returns 12 months oldest first, crossing the year", () => {
  const m = lastMonths(now, 12).map((d) => d.toISOString().slice(0, 7));
  assert.equal(m.length, 12);
  assert.equal(m[0], "2025-07");
  assert.equal(m[11], "2026-06");
  assert.equal(lastMonths(new Date(Date.UTC(2026, 0, 31)), 2).map((d) => d.toISOString().slice(0, 7)).join(), "2025-12,2026-01");
});

test("cost per month splits gross into net, tax and deductions", () => {
  const r = build({ employees: [emp({})], deductions: [ded({})] });
  const last = r.months.at(-1);
  assert.deepEqual(last, { period: "2026-06", gross: 1000, tax: 100, deductions: 50, employer: 0, net: 850, attendanceDeduction: 0, headcount: 1, locked: false });
  assert.equal(last.net + last.tax + last.deductions, last.gross);
});

test("deduction start and end dates are respected month by month", () => {
  const r = build({ employees: [emp({})], deductions: [ded({ startDate: "2026-02-10", endDate: "2026-04-05" })] });
  const by = Object.fromEntries(r.months.map((m) => [m.period, m.deductions]));
  assert.equal(by["2026-01"], 0);
  assert.equal(by["2026-02"], 50);
  assert.equal(by["2026-04"], 50);
  assert.equal(by["2026-05"], 0);
});

test("salary history effective dates drive past months", () => {
  const history = [
    { employee: "e1", previousSalary: 800, newSalary: 900, effectiveDate: "2025-12-01" },
    { employee: "e1", previousSalary: 900, newSalary: 1000, effectiveDate: "2026-04-01" },
  ];
  const r = build({ employees: [emp({})], salaryHistory: history });
  const by = Object.fromEntries(r.months.map((m) => [m.period, m.gross]));
  assert.equal(by["2025-07"], 800); // before the first record: its previous salary
  assert.equal(by["2025-12"], 900);
  assert.equal(by["2026-03"], 900);
  assert.equal(by["2026-04"], 1000);
});

test("salaryInMonth falls back to the base salary with no history", () => {
  assert.equal(salaryInMonth([], new Date(), 1234), 1234);
  assert.equal(salaryInMonth([{ effectiveDate: "2030-01-01", previousSalary: null, newSalary: 5 }], new Date(Date.UTC(2026, 0, 1)), 9), 5);
});

test("employees only count from their hire month; inactive ones never count", () => {
  const r = build({
    employees: [emp({}), emp({ id: "e2", hireDate: "2026-04-10" }), emp({ id: "e3", isActive: false })],
  });
  const by = Object.fromEntries(r.months.map((m) => [m.period, m.headcount]));
  assert.equal(by["2026-03"], 1);
  assert.equal(by["2026-04"], 2);
  assert.equal(by["2026-06"], 2);
});

test("headcount by position counts active employees, biggest first, with an Unassigned bucket", () => {
  const r = build({
    employees: [
      emp({ id: "a" }),
      emp({ id: "b", position: pos("p2", "Manager") }),
      emp({ id: "c", position: pos("p2", "Manager") }),
      emp({ id: "d", position: null }),
      emp({ id: "x", isActive: false }),
    ],
  });
  assert.deepEqual(r.headcountByPosition.map((p) => [p.position, p.count]), [["Manager", 2], ["Cashier", 1], ["Unassigned", 1]]);
});

test("deductions breakdown groups the current month by type and sums in cents", () => {
  const r = build({
    employees: [emp({ baseSalary: 1000.01 }), emp({ id: "e2", baseSalary: 2000 })],
    deductions: [
      ded({ percentage: 3.33 }),
      ded({ id: "d2", employee: "e2", percentage: 3.33 }),
      ded({ id: "d3", employee: "e2", percentage: 1, deductionType: { name: "Union" } }),
      ded({ id: "d4", employee: "e2", percentage: 9, endDate: "2026-05-31", deductionType: { name: "Old" } }), // ended
    ],
  });
  const b = r.deductionsBreakdown;
  assert.equal(b.period, "2026-06");
  assert.deepEqual(b.items, [
    { name: "Pension", amount: 99.9, employees: 2 }, // 33.3 + 66.6
    { name: "Union", amount: 20, employees: 1 },
  ]);
  assert.equal(b.total, 119.9);
});

test("no employees gives empty, well-formed output", () => {
  const r = build({ employees: [] });
  assert.equal(r.months.length, 12);
  assert.ok(r.months.every((m) => m.gross === 0 && m.headcount === 0));
  assert.deepEqual(r.headcountByPosition, []);
  assert.deepEqual(r.deductionsBreakdown, { period: "2026-06", total: 0, items: [] });
});

test("a month with a locked run uses the run's saved figures, not live data", () => {
  const lockedRuns = [
    { period: "2026-05", employeeCount: 3, totals: { gross: 9000, tax: 900, totalDeductions: 450, net: 7650 } },
  ];
  const r = build({ employees: [emp({})], deductions: [ded({})], lockedRuns });
  const by = Object.fromEntries(r.months.map((m) => [m.period, m]));
  assert.deepEqual(by["2026-05"], { period: "2026-05", gross: 9000, tax: 900, deductions: 450, employer: 0, net: 7650, attendanceDeduction: 0, headcount: 3, locked: true });
  assert.equal(by["2026-06"].locked, false);
  assert.equal(by["2026-06"].gross, 1000); // other months stay live
});
