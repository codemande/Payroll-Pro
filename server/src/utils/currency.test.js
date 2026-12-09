import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isCurrencyCode, isLocale, currencyDecimals, formatMoney, formatMoneyPdf, roundMoney } from "./currency.js";
import { computePayroll } from "./payrollMath.js";

test("currency codes are real ISO 4217 codes", () => {
  for (const c of ["USD", "NGN", "JPY", "EUR", "KWD"]) assert.equal(isCurrencyCode(c), true, c);
  for (const c of ["usd", "ZZZ", "US", "", null, undefined, 5]) assert.equal(isCurrencyCode(c), false, String(c));
});

test("decimals follow the currency (JPY 0, USD/NGN 2, KWD 3)", () => {
  assert.equal(currencyDecimals("JPY"), 0);
  assert.equal(currencyDecimals("USD"), 2);
  assert.equal(currencyDecimals("NGN"), 2);
  assert.equal(currencyDecimals("KWD"), 3);
  assert.equal(currencyDecimals(), 2, "the old default");
});

test("locales are checked", () => {
  assert.equal(isLocale("en-NG"), true);
  assert.equal(isLocale("ja-JP"), true);
  assert.equal(isLocale("xx-@@"), false);
  assert.equal(isLocale(""), false);
});

test("formatMoney uses the currency's symbol, decimals and the locale's separators", () => {
  assert.equal(formatMoney(1234.5, "USD", "en-US"), "$1,234.50");
  assert.match(formatMoney(1234.5, "NGN", "en-NG"), /₦\s?1,234\.50/);
  assert.match(formatMoney(1234.5, "JPY", "ja-JP"), /[¥￥]\s?1,235/);
  assert.match(formatMoney(1234.5, "EUR", "de-DE"), /1\.234,50\s?€/);
});

test("formatMoneyPdf stays inside the PDF font's alphabet (Latin-1) by falling back to the code", () => {
  for (const [c, l] of [["USD", "en-US"], ["NGN", "en-NG"], ["JPY", "ja-JP"], ["EUR", "de-DE"], ["INR", "en-IN"]]) {
    const out = formatMoneyPdf(1234.5, c, l);
    assert.ok([...out].every((ch) => ch.charCodeAt(0) < 256), `${c}: ${out}`);
  }
  assert.match(formatMoneyPdf(1234.5, "NGN", "en-NG"), /NGN/);
});

test("roundMoney rounds to the currency's decimals", () => {
  assert.equal(roundMoney(10.005, "JPY"), 10);
  assert.equal(roundMoney(10.555, "USD"), 10.56);
  assert.equal(roundMoney(10.5555, "KWD"), 10.556);
});

test("payroll in a zero-decimal currency produces whole numbers throughout", () => {
  const out = computePayroll({ baseSalary: 333333, taxRate: 7.5, deductions: [{ name: "Levy", percentage: 3.3, startDate: null, endDate: null }], decimals: 0, asOf: new Date("2026-03-15") });
  const m = out.monthly;
  for (const k of ["gross", "tax", "totalDeductions", "net"]) assert.equal(Number.isInteger(m[k]), true, `${k} = ${m[k]}`);
  for (const d of m.deductions) assert.equal(Number.isInteger(d.amount), true);
});

test("payroll in a two-decimal currency still keeps cents", () => {
  const out = computePayroll({ baseSalary: 1000.55, taxRate: 7.5, asOf: new Date("2026-03-15") });
  assert.notEqual(out.monthly.tax, Math.round(out.monthly.tax));
});

test("migration 012 is idempotent and covers every company-scoped table", () => {
  const sql = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "../../supabase/migrations/012_multi_company_currency.sql"), "utf8");
  assert.match(sql, /create table if not exists (public\.)?companies/i);
  assert.match(sql, /Company 1/);
  for (const t of ["employees", "positions", "deduction_types", "employee_deductions", "salary_history", "payroll_runs", "payroll_run_lines", "leave_types", "leave_requests", "attendance_records", "tax_rule_sets", "audit_log", "notifications", "email_jobs", "employee_accounts", "roles"]) {
    assert.match(sql, new RegExp(`\\b${t}\\b`), `${t} is in the migration`);
  }
  assert.match(sql, /set not null/i);
  assert.match(sql, /enforce_same_company/);
  assert.match(sql, /fx_rates/);
});
