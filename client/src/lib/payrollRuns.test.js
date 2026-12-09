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
  const run = { period: "2026-05", status: "locked", currency: "USD", employeeCount: 1, totals: { gross: 1000, tax: 100, totalDeductions: 50, net: 850 } };
  const lines = [{
    employeeNumber: "EMP-1", employeeName: "=Ada, Obi", positionTitle: "Cashier", department: "Retail", gross: 1000, taxRate: 10, tax: 100,
    deductions: [{ name: "Pension", percentage: 5, amount: 50 }], totalDeductions: 50, net: 850,
  }];
  const rows = runToCsv(run, lines).split("\r\n");
  assert.equal(rows.length, 3);
  assert.equal(rows[0], "Period,Status,Currency,Employee #,Name,Position,Department,Base pay,Unpaid leave days,Absent days,Unpaid leave / absence deduction,Gross,Income tax,Statutory deductions,Other deductions,Total deductions,Net pay,Employer contributions");
  assert.equal(rows[1], `2026-05,Locked,USD,EMP-1,"'=Ada, Obi",Cashier,Retail,1000,0,0,0,1000,100,,Pension (5%): 50,50,850,0`);
  assert.equal(rows[2], "2026-05,Locked,USD,TOTAL,1 employees,,,1000,,,0,1000,100,,,50,850,0");
});

test("run CSV shows the unpaid leave / absence deduction and base pay", () => {
  const run = { period: "2026-05", status: "locked", currency: "USD", employeeCount: 1, totals: { gross: 900, attendanceDeduction: 100, tax: 90, totalDeductions: 0, net: 810 } };
  const lines = [{
    employeeNumber: "EMP-2", employeeName: "Obi", gross: 900, taxRate: 10, tax: 90, deductions: [], totalDeductions: 0, net: 810,
    unpaidLeaveDays: 1, absentDays: 0, attendanceDeduction: 100,
  }];
  const rows = runToCsv(run, lines).split("\r\n");
  assert.equal(rows[1], "2026-05,Locked,USD,EMP-2,Obi,,,1000,1,0,100,900,90,,,0,810,0");
  assert.equal(rows[2], "2026-05,Locked,USD,TOTAL,1 employees,,,1000,,,100,900,90,,,0,810,0");
});

test("CSV of selected lines ends with the total of those lines, not of the whole run", () => {
  const run = { period: "2026-05", status: "draft", currency: "USD", employeeCount: 3, totals: { gross: 3000, tax: 300, totalDeductions: 150, net: 2550 } };
  const line = (n, gross) => ({ employeeNumber: `EMP-${n}`, employeeName: `P${n}`, gross, taxRate: 10, tax: gross / 10, deductions: [], totalDeductions: 0.1 * n, net: gross * 0.9 });
  const rows = runToCsv(run, [line(1, 1000.1), line(2, 1000.2)], { partial: true }).split("\r\n");
  assert.equal(rows.length, 4);
  assert.match(rows[3], /^2026-05,Draft,USD,SELECTED TOTAL,2 employees,/);
  assert.equal(rows[3].split(",")[11], "2000.3"); // summed in cents, no float noise
  assert.equal(runToCsv(run, [line(1, 1000)]).split("\r\n")[2].split(",")[3], "TOTAL");
});

test("run CSV splits statutory deductions from other ones and adds the employer share", () => {
  const run = { period: "2026-05", status: "locked", currency: "USD", employeeCount: 1, totals: { gross: 1000, tax: 100, totalDeductions: 130, net: 770, employer: 100 } };
  const lines = [{
    employeeNumber: "EMP-3", employeeName: "Ada", gross: 1000, tax: 100, net: 770, totalDeductions: 130, employerTotal: 100,
    deductions: [
      { name: "Pension", kind: "statutory", percentage: 8, amount: 80 },
      { name: "Levy", kind: "statutory", percentage: null, amount: 20 },
      { name: "Union", kind: "deduction", percentage: 3, amount: 30 },
    ],
  }];
  const rows = runToCsv(run, lines).split("\r\n");
  assert.equal(rows[1], '2026-05,Locked,USD,EMP-3,Ada,,,1000,0,0,0,1000,100,Pension (8%): 80; Levy: 20,Union (3%): 30,130,770,100');
  assert.equal(rows[2], "2026-05,Locked,USD,TOTAL,1 employees,,,1000,,,0,1000,100,,,130,770,100");
});
