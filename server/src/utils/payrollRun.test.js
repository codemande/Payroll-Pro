import test from "node:test";
import assert from "node:assert/strict";
import { buildRunSnapshot, parseRunPeriod, lineToPayroll, sumLines } from "./payrollRun.js";

const asOf = new Date(Date.UTC(2026, 5, 15));
const emp = (o) => ({
  id: "e1", employeeNumber: "E-1", firstName: "Ada", lastName: "Obi", isActive: true, baseSalary: 1000, taxRate: 10,
  hireDate: "2020-01-01", position: { id: "p", title: "Cashier", department: "Retail" }, ...o,
});
const ded = (o) => ({ id: "d", employee: "e1", isActive: true, percentage: 5, startDate: "2020-01-01", endDate: null, deductionType: { name: "Pension" }, ...o });
const snap = (o) => buildRunSnapshot({ asOf, monthsPerYear: 13, employees: [emp({})], ...o });

test("period parsing: format, and no future months", () => {
  const now = new Date(Date.UTC(2026, 5, 20));
  assert.equal(parseRunPeriod("2026-06", now).value.toISOString().slice(0, 7), "2026-06");
  assert.equal(parseRunPeriod("2025-12", now).value.toISOString().slice(0, 7), "2025-12");
  assert.match(parseRunPeriod("2026-07", now).error, /future/);
  for (const bad of [undefined, null, "", "2026-6", "2026-00", "2026-13", "June", 202606]) {
    assert.match(parseRunPeriod(bad, now).error, /YYYY-MM/, String(bad));
  }
});

test("a line matches the live payroll maths (cents, deduction dates)", () => {
  const r = snap({ deductions: [ded({}), ded({ id: "x", percentage: 7.5, deductionType: { name: "Loan" }, endDate: "2026-05-31" })] });
  const [l] = r.lines;
  assert.equal(l.gross, 1000);
  assert.equal(l.tax, 100);
  assert.deepEqual(l.deductions, [{ name: "Pension", kind: "deduction", percentage: 5, amount: 50 }]); // the ended deduction is out
  assert.equal(l.net, 850);
  assert.equal(l.employeeName, "Ada Obi");
  assert.equal(l.positionTitle, "Cashier");
});

test("inactive and not-yet-hired employees are left out and counted", () => {
  const r = snap({
    employees: [emp({}), emp({ id: "e2", employeeNumber: "E-2", isActive: false }), emp({ id: "e3", employeeNumber: "E-3", hireDate: "2026-07-01" })],
  });
  assert.equal(r.lines.length, 1);
  assert.equal(r.skippedInactive, 1);
  assert.equal(r.skippedNotHired, 1);
});

test("salary in force at the end of the month is used", () => {
  const history = [
    { employee: "e1", previousSalary: 1000, newSalary: 1500, effectiveDate: "2026-06-10" },
    { employee: "e1", previousSalary: 1500, newSalary: 2000, effectiveDate: "2026-08-01" },
  ];
  assert.equal(snap({ salaryHistory: history }).lines[0].gross, 1500);
});

test("totals are exact (summed in cents) and lines sorted by employee number", () => {
  const r = snap({ employees: [emp({ id: "b", employeeNumber: "EMP-10", baseSalary: 0.1 }), emp({ id: "a", employeeNumber: "EMP-2", baseSalary: 0.2 })], });
  assert.deepEqual(r.lines.map((l) => l.employeeNumber), ["EMP-2", "EMP-10"]);
  assert.equal(r.totals.gross, 0.3);
  assert.equal(sumLines([]).net, 0);
});

test("a stored line becomes a locked payroll payload with yearly = monthly x months", () => {
  const [l] = snap({ deductions: [ded({})] }).lines;
  const run = { id: "r1", period: "2026-06", status: "locked", monthsPerYear: 13, lockedAt: "2026-07-01T00:00:00Z" };
  const p = lineToPayroll(run, { id: "l1", ...l });
  assert.equal(p.source, "locked");
  assert.equal(p.monthly.net, 850);
  assert.equal(p.yearly.net, 11050);
  assert.equal(p.snapshot.taxRate, 10);
  assert.equal(p.monthly.deductions[0].name, "Pension");
});
