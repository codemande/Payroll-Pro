import test from "node:test";
import assert from "node:assert/strict";
import { validateRuleSet, resolveRules, computeContributions, computeIncomeTax, snapshotRules } from "./taxRules.js";
import { computePayroll } from "./payrollMath.js";
import { buildRunSnapshot } from "./payrollRun.js";
import { TAX_PRESETS } from "./taxPresets.js";

const ASOF = new Date(Date.UTC(2026, 5, 15));
const MPY = 12;
const base = { name: "Test", effectiveFrom: "2026-01-01" };
const rules = (o) => validateRuleSet({ ...base, ...o }).value;
const pay = (salary, r, extra = {}) => computePayroll({ baseSalary: salary, taxRate: 10, asOf: ASOF, monthsPerYear: MPY, rules: r, ...extra });

/* ---------- validation ---------- */

test("a rule set needs a name and a real effective date", () => {
  assert.match(validateRuleSet({ effectiveFrom: "2026-01-01" }).error, /Name is required/);
  assert.match(validateRuleSet({ name: "x" }).error, /Effective from/);
  assert.match(validateRuleSet({ name: "x", effectiveFrom: "2026-02-31" }).error, /Effective from/);
  assert.equal(validateRuleSet(base).value.taxMethod, "none");
});

test("progressive bands must start at 0, join up, and end open", () => {
  const ok = [{ from: 0, to: 1000, rate: 10 }, { from: 1000, to: null, rate: 20 }];
  assert.ok(validateRuleSet({ ...base, taxMethod: "progressive", brackets: ok }).value);
  const bad = (brackets, re) => assert.match(validateRuleSet({ ...base, taxMethod: "progressive", brackets }).error, re);
  bad([], /at least one/);
  bad([{ from: 5, to: null, rate: 10 }], /start where band 0 ends/);
  bad([{ from: 0, to: 1000, rate: 10 }, { from: 1500, to: null, rate: 20 }], /no gap or overlap/);
  bad([{ from: 0, to: 1000, rate: 10 }], /no upper limit/);
  bad([{ from: 0, to: null, rate: 10 }, { from: 0, to: null, rate: 20 }], /needs an upper limit/);
  bad([{ from: 0, to: 0, rate: 10 }, { from: 0, to: null, rate: 20 }], /above 0/);
  bad([{ from: 0, to: null, rate: 101 }], /100 or less/);
  bad([{ from: 0, to: null, rate: -1 }], /0 or more/);
});

test("statutory deductions are checked: names, types, rates, caps", () => {
  const c = (o) => validateRuleSet({ ...base, contributions: [{ name: "Pension", type: "percentage", employeeValue: 5, employerValue: 5, ...o }] });
  assert.ok(c({}).value);
  assert.match(c({ name: " " }).error, /name is required/);
  assert.match(c({ type: "weird" }).error, /percentage or fixed/);
  assert.match(c({ employeeValue: 120 }).error, /100 or less/);
  assert.match(c({ employeeValue: -1 }).error, /0 or more/);
  assert.match(c({ employeeValue: 1.234 }).error, /decimal/);
  assert.match(c({ type: "fixed", employeeValue: 10, baseCap: 100 }).error, /only applies to percentage/);
  assert.match(validateRuleSet({ ...base, contributions: [{ name: "A" }, { name: "a" }] }).error, /both called/);
  assert.equal(c({ type: "fixed", employeeValue: 500 }).value.contributions[0].employeeValue, 500); // fixed may exceed 100
});

test("every starter preset is a valid rule set", () => {
  for (const p of TAX_PRESETS) {
    const r = validateRuleSet({ ...p.ruleSet, effectiveFrom: "2026-01-01" });
    assert.ok(r.value, `${p.key}: ${r.error}`);
    assert.match(p.ruleSet.description, /example/i);
  }
});

/* ---------- which rule set applies ---------- */

test("the active set with the latest effective date on or before the month is used", () => {
  const sets = [
    { id: "old", effectiveFrom: "2025-01-01", isActive: true },
    { id: "new", effectiveFrom: "2026-07-01", isActive: true },
    { id: "off", effectiveFrom: "2026-03-01", isActive: false },
  ];
  assert.equal(resolveRules(sets, new Date(Date.UTC(2026, 5, 15))).id, "old"); // June: the July set is not in force yet
  assert.equal(resolveRules(sets, new Date(Date.UTC(2026, 6, 1))).id, "new"); // July
  assert.equal(resolveRules(sets, new Date(Date.UTC(2024, 11, 15))), null); // before everything
  assert.equal(resolveRules([], ASOF), null);
});

/* ---------- income tax ---------- */

test("no rule set: the employee's own rate on gross, exactly as before", () => {
  const p = pay(1000, null);
  assert.equal(p.monthly.tax, 100);
  assert.equal(p.rules, null);
});

test("tax method none charges no income tax", () => assert.equal(pay(5000, rules({ taxMethod: "none" })).monthly.tax, 0));

test("flat rate on the year, with a tax-free allowance", () => {
  // 3000 x 12 = 36000 a year, minus 12000 allowance = 24000 at 20% = 4800 a year = 400 a month
  const r = rules({ taxMethod: "flat", flatRate: 20, annualAllowance: 12000 });
  assert.equal(pay(3000, r).monthly.tax, 400);
  assert.equal(pay(500, r).monthly.tax, 0); // all of it inside the allowance
});

test("progressive bands tax each slice at its own rate", () => {
  const r = rules({ taxMethod: "progressive", brackets: [{ from: 0, to: 12000, rate: 0 }, { from: 12000, to: 36000, rate: 10 }, { from: 36000, to: null, rate: 20 }] });
  // 5000 x 12 = 60000: 0 on 12000, 2400 on the next 24000, 4800 on the last 24000 = 7200 a year = 600 a month
  const p = pay(5000, r);
  assert.equal(p.monthly.tax, 600);
  assert.deepEqual(p.monthly.taxDetail.bands.map((b) => b.tax), [0, 2400, 4800]); // every band that has income in it is listed
});

test("progressive: a band boundary falls exactly on the edge", () => {
  const r = rules({ taxMethod: "progressive", brackets: [{ from: 0, to: 12000, rate: 10 }, { from: 12000, to: null, rate: 50 }] });
  assert.equal(pay(1000, r).monthly.tax, 100); // exactly 12000 a year: only the first band
  assert.equal(pay(1001, r).monthly.tax, 100.5); // one extra per month is taxed at 50%
});

test("employee_rate method keeps using each employee's rate", () => {
  const r = rules({ taxMethod: "employee_rate", contributions: [{ name: "Pension", type: "percentage", employeeValue: 10, employerValue: 0, reducesTaxableIncome: true }] });
  // taxable = 1000 - 100 = 900, tax 10% = 90
  assert.equal(pay(1000, r).monthly.tax, 90);
});

test("computeIncomeTax never goes negative", () => {
  const r = rules({ taxMethod: "flat", flatRate: 10, annualAllowance: 1e9 });
  assert.equal(computeIncomeTax({ taxableCents: 100000, monthsPerYear: 12, rules: r }).cents, 0);
});

/* ---------- statutory deductions ---------- */

test("percentage deduction: employee share comes off pay, employer share is extra cost", () => {
  const r = rules({ contributions: [{ name: "Pension", type: "percentage", employeeValue: 8, employerValue: 10 }] });
  const p = pay(2000, r);
  assert.equal(p.monthly.totalDeductions, 160);
  assert.deepEqual(p.monthly.deductions.map((d) => [d.name, d.kind, d.percentage, d.amount]), [["Pension", "statutory", 8, 160]]);
  assert.equal(p.monthly.employerTotal, 200);
  assert.equal(p.monthly.employerCost, 2200);
  assert.equal(p.monthly.net, 2000 - 160 - 200 * 0 - p.monthly.tax); // employer share never reduces net
  assert.equal(p.yearly.employerTotal, 2400);
});

test("a monthly cap limits the pay the percentage is worked out on", () => {
  const r = rules({ contributions: [{ name: "Social security", type: "percentage", employeeValue: 10, employerValue: 20, baseCap: 3000 }] });
  assert.equal(pay(10000, r).monthly.totalDeductions, 300);
  assert.equal(pay(10000, r).monthly.employerTotal, 600);
  assert.equal(pay(2000, r).monthly.totalDeductions, 200); // under the cap: normal
});

test("a fixed deduction is a flat monthly amount, never more than the pay itself", () => {
  const r = rules({ contributions: [{ name: "Levy", type: "fixed", employeeValue: 25, employerValue: 40 }] });
  const p = pay(1000, r);
  assert.equal(p.monthly.totalDeductions, 25);
  assert.equal(p.monthly.deductions[0].percentage, null);
  assert.equal(p.monthly.employerTotal, 40);
  assert.equal(pay(10, r).monthly.totalDeductions, 10); // capped at gross
  assert.equal(pay(0, r).monthly.totalDeductions, 0);
});

test("a deduction that reduces taxable income lowers the tax", () => {
  const withRelief = rules({ taxMethod: "flat", flatRate: 20, contributions: [{ name: "Pension", type: "percentage", employeeValue: 10, employerValue: 0, reducesTaxableIncome: true }] });
  const without = rules({ taxMethod: "flat", flatRate: 20, contributions: [{ name: "Pension", type: "percentage", employeeValue: 10, employerValue: 0 }] });
  assert.equal(pay(1000, withRelief).monthly.tax, 180); // 20% of 900
  assert.equal(pay(1000, without).monthly.tax, 200);
  assert.equal(pay(1000, withRelief).monthly.taxableIncome, 900);
});

test("other employee deductions still work next to statutory ones, and everything adds up", () => {
  const r = rules({ taxMethod: "flat", flatRate: 10, contributions: [{ name: "Pension", type: "percentage", employeeValue: 5, employerValue: 5 }] });
  const p = pay(1000, r, { deductions: [{ id: "d", isActive: true, percentage: 2, startDate: "2020-01-01", deductionType: { name: "Union" } }] });
  assert.deepEqual(p.monthly.deductions.map((d) => d.name), ["Pension", "Union"]);
  assert.equal(p.monthly.totalDeductions, 70);
  assert.equal(p.monthly.net, 1000 - 100 - 70);
});

test("cents add up: odd percentages round per line and the net matches", () => {
  const r = rules({ taxMethod: "flat", flatRate: 7.5, contributions: [{ name: "A", type: "percentage", employeeValue: 3.33, employerValue: 4.44 }] });
  const p = pay(1234.56, r);
  const lines = p.monthly.deductions.reduce((t, d) => Math.round(t * 100 + d.amount * 100) / 100, 0);
  assert.equal(lines, p.monthly.totalDeductions);
  assert.equal(Math.round(p.monthly.net * 100), Math.round((p.monthly.gross - p.monthly.tax - p.monthly.totalDeductions) * 100));
});

test("unpaid leave lowers gross first, and the rules apply to the reduced pay", () => {
  const r = rules({ contributions: [{ name: "Pension", type: "percentage", employeeValue: 10, employerValue: 10 }] });
  const p = pay(2200, r, { attendance: { workingDays: 22, unpaidLeaveDays: 2, absentDays: 0 }, attendanceRule: { enabled: true, divisor: "actual" } });
  assert.equal(p.monthly.gross, 2000);
  assert.equal(p.monthly.totalDeductions, 200);
});

test("computeContributions with no rules does nothing", () => assert.deepEqual(computeContributions(100000, null), { employee: [], employer: [], relief: 0 }));

/* ---------- payroll run snapshot ---------- */

test("a run line carries tax detail and employer cost, and the run keeps a copy of the rules", () => {
  const r = { id: "r1", ...rules({ taxMethod: "flat", flatRate: 10, contributions: [{ name: "Pension", type: "percentage", employeeValue: 5, employerValue: 10 }] }) };
  const emp = { id: "e1", employeeNumber: "E1", firstName: "A", lastName: "B", baseSalary: 1000, taxRate: 0, isActive: true, hireDate: "2020-01-01" };
  const snap = buildRunSnapshot({ employees: [emp], asOf: ASOF, monthsPerYear: MPY, rules: r });
  const l = snap.lines[0];
  assert.equal(l.tax, 100); // 10% of 1000: this pension does not reduce taxable income
  assert.equal(l.employerTotal, 100);
  assert.equal(l.deductions[0].kind, "statutory");
  assert.equal(snap.totals.employer, 100);
  assert.equal(snap.rules.name, "Test");
  // a later edit of the rule object does not reach the snapshot
  r.flatRate = 99;
  assert.equal(snap.rules.flatRate, 10);
  assert.equal(snapshotRules(null), null);
});
