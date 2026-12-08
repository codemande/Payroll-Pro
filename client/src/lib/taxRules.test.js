import test from "node:test";
import assert from "node:assert/strict";
import {
  deductionLabel,
  taxLabel,
  blankRuleSet,
  ruleSetToForm,
  formToPayload,
  validateRuleSetForm,
  summarizeRuleSet,
  bandsWithStarts,
  methodLabel,
} from "./taxRules.js";

test("deduction lines: percentage shown when there is one, fixed amounts show only the name", () => {
  assert.equal(deductionLabel({ name: "Pension", percentage: 8 }), "Pension (8%)");
  assert.equal(deductionLabel({ name: "Levy", percentage: null }), "Levy");
  assert.equal(deductionLabel({ percentage: 5 }), "Deduction (5%)");
  assert.equal(deductionLabel({ name: "X", percentage: undefined }), "X");
});

test("tax line wording follows the method, and old payslips without detail still read as before", () => {
  assert.equal(taxLabel({ taxRate: 10 }), "Tax (10%)");
  assert.equal(taxLabel({ taxDetail: { method: "employee_rate", rate: 12 } }), "Income tax (12%)");
  assert.equal(taxLabel({ taxDetail: { method: "flat", rate: 15 } }), "Income tax (15% flat)");
  assert.equal(taxLabel({ taxDetail: { method: "progressive", taxableIncome: 2000 }, tax: 250 }), "Income tax (progressive, 12.5% effective)");
  assert.equal(taxLabel({ taxDetail: { method: "progressive", taxableIncome: 0 }, tax: 0 }), "Income tax (progressive)");
  assert.equal(taxLabel({ taxDetail: { method: "none" } }), "Income tax");
  assert.equal(methodLabel("flat"), "Flat rate");
});

const progressive = () => ({
  ...blankRuleSet(),
  name: "Bands",
  effectiveFrom: "2026-01-01",
  taxMethod: "progressive",
  annualAllowance: "1000",
  brackets: [{ to: "10000", rate: "10" }, { to: "30000", rate: "20" }, { to: "", rate: "30" }],
  contributions: [{ name: "Pension", type: "percentage", employeeValue: "8", employerValue: "10", baseCap: "", reducesTaxableIncome: true }],
});

test("form -> API payload works out band starts and drops fields the method does not use", () => {
  const p = formToPayload(progressive());
  assert.deepEqual(p.brackets, [{ from: 0, to: 10000, rate: 10 }, { from: 10000, to: 30000, rate: 20 }, { from: 30000, to: null, rate: 30 }]);
  assert.equal(p.annualAllowance, 1000);
  assert.equal(p.flatRate, 0);
  assert.deepEqual(p.contributions[0], { name: "Pension", type: "percentage", employeeValue: 8, employerValue: 10, baseCap: null, reducesTaxableIncome: true });
  const flat = formToPayload({ ...progressive(), taxMethod: "flat", flatRate: "15" });
  assert.deepEqual(flat.brackets, []);
  assert.equal(flat.flatRate, 15);
  const none = formToPayload({ ...progressive(), taxMethod: "none" });
  assert.equal(none.annualAllowance, 0);
  const fixed = formToPayload({ ...progressive(), contributions: [{ name: "Levy", type: "fixed", employeeValue: "25", employerValue: "", baseCap: "999", reducesTaxableIncome: false }] });
  assert.equal(fixed.contributions[0].baseCap, null); // a cap only applies to percentages
  assert.equal(fixed.contributions[0].employerValue, 0);
});

test("a rule set from the server round-trips through the form", () => {
  const payload = formToPayload(progressive());
  const form = ruleSetToForm({ ...payload, isActive: true, brackets: payload.brackets });
  assert.deepEqual(formToPayload(form), payload);
});

test("form checks catch the usual mistakes before the server does", () => {
  const f = progressive();
  assert.equal(validateRuleSetForm(f), "");
  assert.match(validateRuleSetForm({ ...f, name: " " }), /name/i);
  assert.match(validateRuleSetForm({ ...f, effectiveFrom: "" }), /date/i);
  assert.match(validateRuleSetForm({ ...f, taxMethod: "flat", flatRate: "" }), /flat rate/i);
  assert.match(validateRuleSetForm({ ...f, taxMethod: "flat", flatRate: "101" }), /flat rate/i);
  assert.match(validateRuleSetForm({ ...f, annualAllowance: "-5" }), /allowance/i);
  assert.match(validateRuleSetForm({ ...f, brackets: [{ to: "", rate: "10" }, { to: "", rate: "20" }] }), /Band 1: enter where/);
  assert.match(validateRuleSetForm({ ...f, brackets: [{ to: "100", rate: "10" }, { to: "50", rate: "20" }, { to: "", rate: "30" }] }), /Band 2: must end above 100/);
  assert.match(validateRuleSetForm({ ...f, brackets: [{ to: "", rate: "x" }] }), /Band 1: enter a rate/);
  const c = (o) => ({ ...f, contributions: [{ ...f.contributions[0], ...o }] });
  assert.match(validateRuleSetForm(c({ name: "" })), /enter a name/);
  assert.match(validateRuleSetForm(c({ employeeValue: "150" })), /between 0 and 100/);
  assert.match(validateRuleSetForm(c({ type: "fixed", employeeValue: "-1" })), /0 or more/);
  assert.match(validateRuleSetForm(c({ baseCap: "0" })), /cap/);
  assert.match(validateRuleSetForm({ ...f, contributions: [f.contributions[0], { ...f.contributions[0], name: "pension" }] }), /both called/);
  // a fixed amount may be above 100
  assert.equal(validateRuleSetForm(c({ type: "fixed", employeeValue: "500", baseCap: "" })), "");
});

test("summary lines describe the method, allowance and each deduction", () => {
  const rs = { taxMethod: "progressive", brackets: [{ rate: 10 }, { rate: 30 }], annualAllowance: 1000, contributions: [
    { name: "Pension", type: "percentage", employeeValue: 8, employerValue: 10, baseCap: 5000 },
    { name: "Levy", type: "fixed", employeeValue: 25, employerValue: 0, baseCap: null },
  ] };
  const lines = summarizeRuleSet(rs, (v) => `$${v}`);
  assert.deepEqual(lines, [
    "Income tax: 2 bands, 10% to 30%",
    "Tax-free allowance: $1000 a year",
    "Pension: 8% employee, 10% employer, on pay up to $5000 a month",
    "Levy: $25 employee, $0 employer",
  ]);
  assert.deepEqual(summarizeRuleSet({ taxMethod: "none", contributions: [] }), ["No income tax"]);
});

test("band starts follow the previous band's end", () => {
  assert.deepEqual(bandsWithStarts([{ to: "10", rate: "1" }, { to: "", rate: "2" }]), [{ from: 0, to: 10, rate: "1" }, { from: 10, to: null, rate: "2" }]);
});

test("the suggested salary lands in a taxed band, and falls back when there are no bands", async () => {
  const { suggestSalary } = await import("./taxRules.js");
  const nigeriaLike = { annualAllowance: 0, brackets: [{ to: 800000 }, { to: 3000000 }, { to: null }] };
  assert.equal(suggestSalary(nigeriaLike, 13), 230800);
  assert.equal(suggestSalary({ annualAllowance: 12570, brackets: [{ to: 37700 }, { to: 125140 }, { to: null }] }, 12), 11500);
  assert.equal(suggestSalary({ brackets: [{ to: 50000 }, { to: null }] }, 12), 4200);
  assert.equal(suggestSalary({ taxMethod: "flat", brackets: [] }), 3000);
});
