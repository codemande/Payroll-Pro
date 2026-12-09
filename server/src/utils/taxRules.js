// Pure tax and statutory rules (no database, no country built in).
//
// A RULE SET is plain data an admin edits:
//   taxMethod        "none" | "employee_rate" (each employee's own tax rate, the original behaviour) | "flat" | "progressive"
//   flatRate         percent, used by "flat"
//   annualAllowance  tax-free amount per year, taken off before tax is worked out
//   brackets         progressive bands on ANNUAL taxable income: [{ from, to, rate }] (to = null for the last band)
//   contributions    statutory deductions (pension, social security, ...):
//                    { name, type: "percentage" | "fixed", employeeValue, employerValue, baseCap, reducesTaxableIncome }
//                    percentage -> % of monthly gross (limited to baseCap when set), fixed -> a monthly amount.
//                    The employee share is deducted from pay; the employer share is an extra cost on top of pay.
//
// Money is worked out in integer cents so every payslip adds up exactly.

import { currentCompany } from "../config/companyContext.js";

export const TAX_METHODS = ["none", "employee_rate", "flat", "progressive"];
export const CONTRIBUTION_TYPES = ["percentage", "fixed"];
export const MAX_BRACKETS = 20;
export const MAX_CONTRIBUTIONS = 20;
const MONEY_MAX = 999999999999.99;

// `decimals` = the currency's decimals (2 for USD / NGN, 0 for JPY): the "cents" below are 1/10^decimals of a unit.
const toCents = (v, decimals = 2) => Math.round(Number(v || 0) * 10 ** decimals);
const percentOf = (cents, pct) => Math.round((cents * Math.round(Number(pct || 0) * 100)) / 10000);
const decimals = (n) => (String(n).split(".")[1] || "").length;

// A date a rule set takes effect on: "YYYY-MM-DD" (first day it can apply to).
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const validDate = (s) => typeof s === "string" && DATE_RE.test(s) && new Date(s).toISOString().slice(0, 10) === s;

const num = (raw, label, { min = 0, max = MONEY_MAX, maxDecimals = 2, nullable = false } = {}) => {
  if (raw === null || raw === undefined || raw === "") return nullable ? { value: null } : { error: `${label} is required` };
  const n = typeof raw === "string" ? Number(raw.trim()) : raw;
  if (typeof n !== "number" || !Number.isFinite(n)) return { error: `${label} must be a number` };
  if (n < min) return { error: `${label} must be ${min} or more` };
  if (n > max) return { error: `${label} must be ${max} or less` };
  if (decimals(n) > maxDecimals) return { error: `${label} can have at most ${maxDecimals} decimal places` };
  return { value: n };
};

// Validates and cleans a rule set from a request body. partial = update: only fields present are checked,
// but the final combination is checked by the caller with validateRuleSet on the merged object.
export const validateRuleSet = (body, { decimals = currentCompany()?.decimals ?? 2 } = {}) => {
  if (body === null || typeof body !== "object" || Array.isArray(body)) return { error: "Request body must be a JSON object" };

  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!name) return { error: "Name is required" };
  if (name.length > 100) return { error: "Name must be at most 100 characters" };

  let description = null;
  if (body.description !== undefined && body.description !== null && body.description !== "") {
    if (typeof body.description !== "string") return { error: "Description must be text" };
    description = body.description.trim();
    if (description.length > 500) return { error: "Description must be at most 500 characters" };
  }

  const effectiveFrom = typeof body.effectiveFrom === "string" ? body.effectiveFrom.trim().slice(0, 10) : "";
  if (!validDate(effectiveFrom)) return { error: "Effective from must be a valid date (YYYY-MM-DD)" };
  if (effectiveFrom < "1990-01-01" || effectiveFrom > "2100-12-31") return { error: "Effective from is not a sensible date" };

  const taxMethod = body.taxMethod ?? "none";
  if (!TAX_METHODS.includes(taxMethod)) return { error: `Tax method must be one of: ${TAX_METHODS.join(", ")}` };

  const flat = num(body.flatRate ?? 0, "Flat rate", { max: 100 }); // a percentage: always up to 2 decimals
  const money = { maxDecimals: decimals };
  if (flat.error) return flat;
  const allowance = num(body.annualAllowance ?? 0, "Tax-free allowance", money);
  if (allowance.error) return allowance;

  // ----- brackets -----
  let brackets = [];
  if (taxMethod === "progressive") {
    if (!Array.isArray(body.brackets) || body.brackets.length === 0) return { error: "Add at least one tax band" };
    if (body.brackets.length > MAX_BRACKETS) return { error: `Use at most ${MAX_BRACKETS} tax bands` };
    let prevTo = 0;
    for (let i = 0; i < body.brackets.length; i++) {
      const b = body.brackets[i] || {};
      const where = `Tax band ${i + 1}`;
      const from = num(b.from ?? prevTo, `${where}: from`, money);
      if (from.error) return from;
      if (from.value !== prevTo) return { error: `${where} must start where band ${i} ends (${prevTo}), with no gap or overlap` };
      const last = i === body.brackets.length - 1;
      const to = num(b.to, `${where}: up to`, { nullable: true, ...money });
      if (to.error) return to;
      if (last && to.value !== null) return { error: "The last tax band must have no upper limit (\"and above\")" };
      if (!last && to.value === null) return { error: `${where} needs an upper limit (only the last band is open-ended)` };
      if (to.value !== null && to.value <= from.value) return { error: `${where}: the upper limit must be above ${from.value}` };
      const rate = num(b.rate, `${where}: rate`, { max: 100 });
      if (rate.error) return rate;
      brackets.push({ from: from.value, to: to.value, rate: rate.value });
      prevTo = to.value;
    }
  }

  // ----- statutory contributions -----
  const contributions = [];
  const rawContribs = body.contributions ?? [];
  if (!Array.isArray(rawContribs)) return { error: "Statutory deductions must be a list" };
  if (rawContribs.length > MAX_CONTRIBUTIONS) return { error: `Use at most ${MAX_CONTRIBUTIONS} statutory deductions` };
  const seen = new Set();
  for (let i = 0; i < rawContribs.length; i++) {
    const c = rawContribs[i] || {};
    const where = `Statutory deduction ${i + 1}`;
    const cname = typeof c.name === "string" ? c.name.trim() : "";
    if (!cname) return { error: `${where}: name is required` };
    if (cname.length > 100) return { error: `${where}: name must be at most 100 characters` };
    if (seen.has(cname.toLowerCase())) return { error: `Two statutory deductions are both called "${cname}". Use different names.` };
    seen.add(cname.toLowerCase());
    const type = c.type ?? "percentage";
    if (!CONTRIBUTION_TYPES.includes(type)) return { error: `${where}: type must be percentage or fixed` };
    const limit = type === "percentage" ? { max: 100 } : money;
    const emp = num(c.employeeValue ?? 0, `${cname}: employee share`, limit);
    if (emp.error) return emp;
    const er = num(c.employerValue ?? 0, `${cname}: employer share`, limit);
    if (er.error) return er;
    const cap = num(c.baseCap, `${cname}: monthly cap`, { nullable: true, min: decimals === 0 ? 1 : 0.01, ...money });
    if (cap.error) return cap;
    if (type === "fixed" && cap.value !== null) return { error: `${cname}: a monthly cap only applies to percentage deductions` };
    if (c.reducesTaxableIncome !== undefined && typeof c.reducesTaxableIncome !== "boolean") {
      return { error: `${cname}: "reduces taxable income" must be true or false` };
    }
    contributions.push({
      name: cname,
      type,
      employeeValue: emp.value,
      employerValue: er.value,
      baseCap: cap.value,
      reducesTaxableIncome: c.reducesTaxableIncome === true,
    });
  }

  if (body.isActive !== undefined && typeof body.isActive !== "boolean") return { error: "Active status must be true or false" };

  return {
    value: {
      name,
      description,
      effectiveFrom,
      isActive: body.isActive ?? true,
      taxMethod,
      flatRate: taxMethod === "flat" ? flat.value : 0,
      annualAllowance: taxMethod === "flat" || taxMethod === "progressive" ? allowance.value : 0,
      brackets,
      contributions,
    },
  };
};

// The rule set in force for a month: the active one with the latest effective date on or before the month's end.
// Returns null when none applies (then each employee's own tax rate is used, as before rule sets existed).
export const resolveRules = (ruleSets, asOf) => {
  if (!Array.isArray(ruleSets) || ruleSets.length === 0) return null;
  const monthEnd = new Date(Date.UTC(asOf.getUTCFullYear(), asOf.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
  const eligible = ruleSets.filter((r) => r.isActive !== false && String(r.effectiveFrom).slice(0, 10) <= monthEnd);
  if (eligible.length === 0) return null;
  eligible.sort(
    (a, b) =>
      String(b.effectiveFrom).slice(0, 10).localeCompare(String(a.effectiveFrom).slice(0, 10)) ||
      String(b.createdAt ?? "").localeCompare(String(a.createdAt ?? ""))
  );
  return eligible[0];
};

// Statutory deductions for one month of gross pay (cents). Returns the employee lines (deducted from pay),
// the employer lines (an extra cost, not deducted) and the part of the employee share that reduces taxable income.
export const computeContributions = (grossCents, rules, decimals = 2) => {
  const employee = [];
  const employer = [];
  let relief = 0;
  for (const c of rules?.contributions || []) {
    const base = c.type === "percentage" && c.baseCap != null ? Math.min(grossCents, toCents(c.baseCap, decimals)) : grossCents;
    const amount = (value) => {
      if (grossCents <= 0) return 0;
      return c.type === "percentage" ? percentOf(base, value) : toCents(value, decimals);
    };
    const e = Math.min(amount(c.employeeValue), Math.max(grossCents, 0)); // never more than the pay itself
    const r = amount(c.employerValue);
    employee.push({ name: c.name, type: c.type, rate: c.type === "percentage" ? Number(c.employeeValue) : null, cents: e, reducesTaxableIncome: !!c.reducesTaxableIncome });
    employer.push({ name: c.name, type: c.type, rate: c.type === "percentage" ? Number(c.employerValue) : null, cents: r });
    if (c.reducesTaxableIncome) relief += e;
  }
  return { employee, employer, relief };
};

// Income tax for one month (cents) from the monthly taxable income. Annual figures are monthly x monthsPerYear,
// the tax is worked out on the year and split back into months.
export const computeIncomeTax = ({ taxableCents, monthsPerYear, rules, employeeRate = 0, decimals = 2 }) => {
  const method = rules ? rules.taxMethod : "employee_rate";
  const base = { method, taxableMonthly: taxableCents, annualTaxable: 0, annualTax: 0, cents: 0 };
  if (method === "none" || taxableCents <= 0) return base;
  if (method === "employee_rate") return { ...base, cents: percentOf(taxableCents, employeeRate), rate: Number(employeeRate) };
  if (method === "flat") base.rate = Number(rules.flatRate);

  const annualTaxable = Math.max(0, taxableCents * monthsPerYear - toCents(rules.annualAllowance, decimals));
  let annualTax = 0;
  const bands = [];
  if (method === "flat") {
    annualTax = percentOf(annualTaxable, rules.flatRate);
  } else {
    for (const b of rules.brackets) {
      const from = toCents(b.from, decimals);
      const top = b.to === null || b.to === undefined ? Infinity : toCents(b.to, decimals);
      const portion = Math.max(0, Math.min(annualTaxable, top) - from);
      const amount = percentOf(portion, b.rate);
      annualTax += amount;
      if (portion > 0) bands.push({ from: b.from, to: b.to ?? null, rate: Number(b.rate), taxed: portion / 10 ** decimals, tax: amount / 10 ** decimals });
    }
  }
  return { ...base, method, annualTaxable, annualTax, cents: Math.round(annualTax / monthsPerYear), bands };
};

// Compact copy of a rule set kept on a payroll run: exactly what was in force when the run was made.
export const snapshotRules = (rules) =>
  rules && {
    id: rules.id ?? null,
    name: rules.name,
    description: rules.description ?? null,
    effectiveFrom: String(rules.effectiveFrom).slice(0, 10),
    taxMethod: rules.taxMethod,
    flatRate: Number(rules.flatRate ?? 0),
    annualAllowance: Number(rules.annualAllowance ?? 0),
    brackets: (rules.brackets || []).map((b) => ({ from: Number(b.from), to: b.to == null ? null : Number(b.to), rate: Number(b.rate) })),
    contributions: (rules.contributions || []).map((c) => ({
      name: c.name,
      type: c.type,
      employeeValue: Number(c.employeeValue ?? 0),
      employerValue: Number(c.employerValue ?? 0),
      baseCap: c.baseCap == null ? null : Number(c.baseCap),
      reducesTaxableIncome: !!c.reducesTaxableIncome,
    })),
  };
