import test from "node:test";
import assert from "node:assert/strict";
import { currentPeriod, periodProblem, runToCsv, runsByPeriod } from "./payrollRuns.js";

const now = new Date(Date.UTC(2026, 5, 20));

test("period picker rules: format, no future, no duplicates", () => {
  assert.equal(currentPeriod(now), "2026-06");
  assert.equal(periodProblem("2026-05", [], now), "");
  assert.equal(periodProblem("2026-06", [], now), "");
  assert.match(periodProblem("", [], now), /Choose a month/);
  assert.match(periodProblem("2026-07", [], now), /future/);
  const runs = [{ period: "2026-05", status: "locked" }];
  assert.match(periodProblem("2026-05", runs, now), /already exists \(locked\)/);
  assert.equal(runsByPeriod(runs).get("2026-05").status, "locked");
});

test("run CSV has a row per employee, a totals row and keeps numbers numeric", () => {
  const run = { period: "2026-05", status: "locked", employeeCount: 1, totals: { gross: 1000, tax: 100, totalDeductions: 50, net: 850 } };
  const lines = [{
    employeeNumber: "EMP-1", employeeName: "=Ada, Obi", positionTitle: "Cashier", department: "Retail", gross: 1000, taxRate: 10, tax: 100,
    deductions: [{ name: "Pension", percentage: 5, amount: 50 }], totalDeductions: 50, net: 850,
  }];
  const rows = runToCsv(run, lines).split("\r\n");
  assert.equal(rows.length, 3);
  assert.equal(rows[0], "Period,Status,Employee #,Name,Position,Department,Gross,Tax rate %,Tax,Deductions,Total deductions,Net pay");
  assert.equal(rows[1], `2026-05,Locked,EMP-1,"'=Ada, Obi",Cashier,Retail,1000,10,100,Pension 5%: 50,50,850`);
  assert.equal(rows[2], "2026-05,Locked,TOTAL,1 employees,,,1000,,100,,50,850");
});
