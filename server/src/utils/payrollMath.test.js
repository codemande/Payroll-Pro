import test from "node:test";
import assert from "node:assert/strict";
import { computePayroll } from "./payrollMath.js";

const asOf = new Date(Date.UTC(2026, 5, 15)); // June 2026
const base = { baseSalary: 1000, taxRate: 10, asOf, monthsPerYear: 13 };
const ded = (o) => ({ id: "d", isActive: true, percentage: 5, startDate: "2026-01-01", ...o });

test("applies tax and an active deduction", () => {
  const r = computePayroll({ ...base, deductions: [ded({})] });
  assert.equal(r.monthly.tax, 100);
  assert.equal(r.monthly.totalDeductions, 50);
  assert.equal(r.monthly.net, 850);
  assert.equal(r.yearly.net, 850 * 13);
});

test("ignores deductions that have not started yet", () => {
  const r = computePayroll({ ...base, deductions: [ded({ startDate: "2026-07-01" })] });
  assert.equal(r.monthly.totalDeductions, 0);
});

test("ignores deductions that ended before the period, keeps ones ending inside it", () => {
  assert.equal(computePayroll({ ...base, deductions: [ded({ endDate: "2026-05-31" })] }).monthly.totalDeductions, 0);
  assert.equal(computePayroll({ ...base, deductions: [ded({ endDate: "2026-06-10" })] }).monthly.totalDeductions, 50);
});

test("ignores inactive deductions", () => {
  assert.equal(computePayroll({ ...base, deductions: [ded({ isActive: false })] }).monthly.totalDeductions, 0);
});

test("rounds to cents and totals add up", () => {
  const r = computePayroll({ baseSalary: 1000.01, taxRate: 7.5, asOf, monthsPerYear: 13, deductions: [ded({ percentage: 3.33 })] });
  assert.equal(r.monthly.tax, 75);
  assert.equal(r.monthly.totalDeductions, 33.3);
  const sum = Math.round((r.monthly.net + r.monthly.tax + r.monthly.totalDeductions) * 100);
  assert.equal(sum, Math.round(r.monthly.gross * 100));
});

test("yearly uses the months-per-year setting", () => {
  assert.equal(computePayroll({ ...base, monthsPerYear: 12, deductions: [] }).yearly.gross, 12000);
});

// ---- edge cases ----
test("zero salary gives zero everything", () => {
  const r = computePayroll({ ...base, baseSalary: 0, deductions: [ded({})] });
  assert.equal(r.monthly.net, 0);
  assert.equal(r.yearly.net, 0);
});

test("deductions can start on the last day and end on the first day of the month", () => {
  assert.equal(computePayroll({ ...base, deductions: [ded({ startDate: "2026-06-30T23:00:00Z" })] }).monthly.totalDeductions, 50);
  assert.equal(computePayroll({ ...base, deductions: [ded({ endDate: "2026-06-01T00:00:00Z" })] }).monthly.totalDeductions, 50);
});

test("the pay period is decided in UTC across the year boundary", () => {
  const dec = { ...base, asOf: new Date(Date.UTC(2026, 11, 31, 23, 59)) };
  assert.equal(computePayroll({ ...dec, deductions: [ded({ startDate: "2027-01-01T00:00:00Z" })] }).monthly.totalDeductions, 0);
  const jan = { ...base, asOf: new Date(Date.UTC(2027, 0, 1)) };
  assert.equal(computePayroll({ ...jan, deductions: [ded({ startDate: "2027-01-01T00:00:00Z" })] }).monthly.totalDeductions, 50);
});

test("percentages given as strings work and many deductions still add up to the cent", () => {
  const deds = Array.from({ length: 7 }, (_, i) => ded({ id: String(i), percentage: "1.11" }));
  const r = computePayroll({ ...base, baseSalary: 333.33, deductions: deds });
  const lines = r.monthly.deductions.reduce((t, d) => t + Math.round(d.amount * 100), 0);
  assert.equal(lines, Math.round(r.monthly.totalDeductions * 100));
  assert.equal(
    Math.round((r.monthly.net + r.monthly.tax + r.monthly.totalDeductions) * 100),
    Math.round(r.monthly.gross * 100)
  );
});

test("a deduction with no start date applies; large salaries stay exact", () => {
  assert.equal(computePayroll({ ...base, deductions: [ded({ startDate: undefined })] }).monthly.totalDeductions, 50);
  const r = computePayroll({ ...base, baseSalary: 9999999.99, taxRate: 33.33, deductions: [] });
  assert.equal(Math.round(r.monthly.tax * 100), Math.round((999999999 * 3333) / 10000));
});
