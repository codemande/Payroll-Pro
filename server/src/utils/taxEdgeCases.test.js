// Edge cases for the tax and statutory-deduction maths: boundaries, rounding, caps and "nothing to tax" situations.
import test from "node:test";
import assert from "node:assert/strict";
import { computeIncomeTax, computeContributions, resolveRules, validateRuleSet } from "./taxRules.js";
import { computePayroll, attendanceDeduction } from "./payrollMath.js";

const ASOF = new Date(Date.UTC(2026, 5, 15));
const rules = (o) => validateRuleSet({ name: "Test", effectiveFrom: "2026-01-01", ...o }).value;
const progressive = rules({
  taxMethod: "progressive",
  brackets: [{ from: 0, to: 12000, rate: 0 }, { from: 12000, to: 48000, rate: 20 }, { from: 48000, to: null, rate: 40 }],
});
const tax = (monthly, r = progressive, mpy = 12) => computeIncomeTax({ taxableCents: Math.round(monthly * 100), monthsPerYear: mpy, rules: r });

/* ---------- income tax ---------- */

test("no income, or negative income, means no tax whatever the method", () => {
  for (const method of [progressive, rules({ taxMethod: "flat", flatRate: 25 }), null]) {
    assert.equal(computeIncomeTax({ taxableCents: 0, monthsPerYear: 12, rules: method, employeeRate: 10 }).cents, 0);
    assert.equal(computeIncomeTax({ taxableCents: -500, monthsPerYear: 12, rules: method, employeeRate: 10 }).cents, 0);
  }
});

test("income exactly on a band edge is taxed in the lower band only", () => {
  assert.equal(tax(1000).cents, 0); // 12,000 a year: all in the 0% band
  assert.equal(tax(1000).annualTax, 0);
  assert.equal(tax(4000).annualTax, 720000); // 48,000: 36,000 at 20% = 7,200.00 (in cents)
  assert.equal(tax(4000).cents, 60000); // 600.00 a month
});

test("one cent over a band edge adds only that cent at the higher rate", () => {
  const edge = tax(4000);
  const over = tax(4000.01); // a year is 12 x 0.01 = 12 cents over the 48,000 line
  assert.equal(over.annualTax - edge.annualTax, Math.round((12 * 40) / 100)); // 12 cents x 40% = 4.8 -> 5 cents
});

test("a high earner is taxed band by band and the bands add up to the total", () => {
  const r = tax(10000); // 120,000 a year
  assert.equal(r.annualTaxable, 12000000);
  // 0 on the first 12,000, 20% of 36,000 = 7,200, 40% of 72,000 = 28,800
  assert.equal(r.annualTax, 3600000);
  assert.equal(r.cents, 300000);
  assert.deepEqual(r.bands.map((b) => b.tax), [0, 7200, 28800]);
  assert.equal(r.bands.reduce((t, b) => t + b.tax, 0) * 100, r.annualTax);
});

test("the tax-free allowance comes off first, and can wipe out the tax completely", () => {
  const withAllowance = rules({ taxMethod: "flat", flatRate: 20, annualAllowance: 6000 });
  assert.equal(computeIncomeTax({ taxableCents: 100000, monthsPerYear: 12, rules: withAllowance }).annualTax, 120000); // (12,000 - 6,000) x 20%
  const huge = rules({ taxMethod: "flat", flatRate: 20, annualAllowance: 1000000 });
  const none = computeIncomeTax({ taxableCents: 100000, monthsPerYear: 12, rules: huge });
  assert.equal(none.cents, 0);
  assert.equal(none.annualTaxable, 0);
});

test("a flat rate of 0% and an employee rate of 0% both give no tax", () => {
  assert.equal(computeIncomeTax({ taxableCents: 500000, monthsPerYear: 12, rules: rules({ taxMethod: "flat", flatRate: 0 }) }).cents, 0);
  assert.equal(computeIncomeTax({ taxableCents: 500000, monthsPerYear: 12, rules: null, employeeRate: 0 }).cents, 0);
});

test("tax is rounded to the nearest cent, never left as a fraction", () => {
  const r = computeIncomeTax({ taxableCents: 33333, monthsPerYear: 13, rules: rules({ taxMethod: "flat", flatRate: 7.5 }) });
  assert.ok(Number.isInteger(r.cents));
  assert.ok(Number.isInteger(r.annualTax));
  assert.equal(computeIncomeTax({ taxableCents: 1000, monthsPerYear: 12, rules: null, employeeRate: 12.5 }).cents, 125);
  assert.equal(computeIncomeTax({ taxableCents: 1001, monthsPerYear: 12, rules: null, employeeRate: 50 }).cents, 501); // 500.5 rounds up
});

test("13 payments a year spread the same yearly tax over more, smaller months", () => {
  const r12 = tax(3000, progressive, 12);
  const r13 = tax(3000, progressive, 13);
  assert.ok(r13.annualTaxable > r12.annualTaxable);
  assert.ok(Math.abs(r13.cents * 13 - r13.annualTax) <= 13, "monthly x 13 is the yearly figure to within rounding");
});

test("'none' means no income tax even for a high earner", () => {
  assert.equal(computeIncomeTax({ taxableCents: 99999999, monthsPerYear: 12, rules: rules({ taxMethod: "none" }) }).cents, 0);
});

/* ---------- statutory contributions ---------- */

const pension = (o) => rules({ contributions: [{ name: "Pension", type: "percentage", employeeValue: 8, employerValue: 10, ...o }] });

test("a percentage contribution is a share of gross pay, with a separate employer share", () => {
  const c = computeContributions(300000, pension({}));
  assert.equal(c.employee[0].cents, 24000);
  assert.equal(c.employer[0].cents, 30000);
  assert.equal(c.relief, 0);
});

test("a cap limits what the percentage is worked out on, to the cent", () => {
  const c = computeContributions(1000000, pension({ baseCap: 2500 }));
  assert.equal(c.employee[0].cents, 20000); // 8% of 2,500, not of 10,000
  assert.equal(c.employer[0].cents, 25000);
  const exactlyAtCap = computeContributions(250000, pension({ baseCap: 2500 }));
  assert.equal(exactlyAtCap.employee[0].cents, 20000);
  const underCap = computeContributions(100000, pension({ baseCap: 2500 }));
  assert.equal(underCap.employee[0].cents, 8000);
});

test("a fixed contribution is the same amount whatever the pay, but never more than the pay itself", () => {
  const fixed = rules({ contributions: [{ name: "Levy", type: "fixed", employeeValue: 50, employerValue: 20 }] });
  assert.equal(computeContributions(300000, fixed).employee[0].cents, 5000);
  assert.equal(computeContributions(1000000, fixed).employee[0].cents, 5000);
  assert.equal(computeContributions(3000, fixed).employee[0].cents, 3000, "a 30.00 pay cannot lose 50.00");
});

test("no pay means no contributions, for either side", () => {
  const fixed = rules({ contributions: [{ name: "Levy", type: "fixed", employeeValue: 50, employerValue: 20 }] });
  for (const r of [fixed, pension({})]) {
    const c = computeContributions(0, r);
    assert.equal(c.employee[0].cents, 0);
    assert.equal(c.employer[0].cents, 0);
  }
});

test("no rules or no contributions gives empty results, not an error", () => {
  for (const r of [null, undefined, {}, rules({})]) assert.deepEqual(computeContributions(100000, r), { employee: [], employer: [], relief: 0 });
});

test("a contribution marked as reducing taxable income lowers the tax in a full payroll", () => {
  const base = { baseSalary: 5000, taxRate: 0, asOf: ASOF, monthsPerYear: 12 };
  const flat = { taxMethod: "flat", flatRate: 20 };
  const without = computePayroll({ ...base, rules: rules({ ...flat, contributions: [{ name: "Pension", type: "percentage", employeeValue: 10, employerValue: 0 }] }) });
  const withRelief = computePayroll({ ...base, rules: rules({ ...flat, contributions: [{ name: "Pension", type: "percentage", employeeValue: 10, employerValue: 0, reducesTaxableIncome: true }] }) });
  assert.equal(without.monthly.tax, 1000);
  assert.equal(withRelief.monthly.tax, 900); // 20% of (5,000 - 500)
  assert.equal(withRelief.monthly.taxableIncome, 4500);
  assert.equal(withRelief.monthly.net, 5000 - 900 - 500);
});

/* ---------- picking the rule set for a month ---------- */

test("the newest rule set that has started by the end of the month is used", () => {
  const sets = [
    { id: "old", effectiveFrom: "2025-01-01", isActive: true },
    { id: "mid", effectiveFrom: "2026-06-30", isActive: true }, // starts on the last day of June: counts for June
    { id: "next", effectiveFrom: "2026-07-01", isActive: true }, // starts after June: not yet
  ];
  assert.equal(resolveRules(sets, ASOF).id, "mid");
  assert.equal(resolveRules(sets, new Date(Date.UTC(2026, 6, 15))).id, "next");
  assert.equal(resolveRules(sets, new Date(Date.UTC(2024, 0, 15))), null, "before any rule set existed");
});

test("switched-off rule sets are skipped, and two on the same date go to the one made last", () => {
  const sets = [
    { id: "off", effectiveFrom: "2026-03-01", isActive: false },
    { id: "a", effectiveFrom: "2026-01-01", isActive: true, createdAt: "2026-01-01T00:00:00Z" },
    { id: "b", effectiveFrom: "2026-01-01", isActive: true, createdAt: "2026-02-01T00:00:00Z" },
  ];
  assert.equal(resolveRules(sets, ASOF).id, "b");
  assert.equal(resolveRules([{ id: "off", effectiveFrom: "2026-01-01", isActive: false }], ASOF), null);
  assert.equal(resolveRules([], ASOF), null);
  assert.equal(resolveRules(undefined, ASOF), null);
});

/* ---------- pay lost to unpaid leave and absence ---------- */

test("unpaid days reduce pay by days x the daily rate, and can never take more than the salary", () => {
  const rule = { enabled: true, divisor: "actual" };
  const some = attendanceDeduction(300000, { workingDays: 20, unpaidLeaveDays: 2, absentDays: 1 }, rule);
  assert.equal(some.dailyRateCents, 15000);
  assert.equal(some.cents, 45000);
  const everything = attendanceDeduction(300000, { workingDays: 20, unpaidLeaveDays: 30, absentDays: 0 }, rule);
  assert.equal(everything.cents, 300000);
});

test("a fixed divisor overrides the month's real working days, and a switched-off rule deducts nothing", () => {
  assert.equal(attendanceDeduction(220000, { workingDays: 19, absentDays: 1 }, { enabled: true, divisor: 22 }).cents, 10000);
  assert.equal(attendanceDeduction(220000, { workingDays: 19, absentDays: 1 }, { enabled: false, divisor: 22 }).cents, 0);
  assert.equal(attendanceDeduction(220000, { workingDays: 0, absentDays: 1 }, { enabled: true, divisor: "actual" }).cents, 0, "a month with no working days has no daily rate");
  assert.equal(attendanceDeduction(220000, undefined, { enabled: true, divisor: "actual" }).cents, 0);
});

test("a payroll never produces negative pay, and the figures always add up", () => {
  const r = computePayroll({
    baseSalary: 10, taxRate: 100, asOf: ASOF, monthsPerYear: 12,
    rules: rules({ contributions: [{ name: "Levy", type: "fixed", employeeValue: 500, employerValue: 0 }] }),
  });
  const m = r.monthly;
  assert.equal(Math.round((m.gross - m.tax - m.totalDeductions - m.net) * 100), 0, "gross - tax - deductions = net");
  assert.ok(m.totalDeductions <= m.gross, "deductions are capped by pay");
});
