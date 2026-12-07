import test from "node:test";
import assert from "node:assert/strict";
import { parseSalary, parseEffectiveDate, pickCurrentSalary, pickSalaryBefore } from "./salaryHistoryMath.js";

const now = new Date("2026-06-15T00:00:00Z");
const rec = (newSalary, effectiveDate, createdAt = "2026-01-01") => ({ newSalary, effectiveDate, createdAt });

test("current salary is the latest record that is not in the future", () => {
  const h = [rec(1000, "2026-01-01"), rec(1500, "2026-05-01"), rec(2000, "2026-09-01")];
  assert.equal(pickCurrentSalary(h, now), 1500);
});

test("editing an older record's date can change which record is current", () => {
  const h = [rec(1000, "2026-06-01"), rec(1500, "2026-05-01")];
  assert.equal(pickCurrentSalary(h, now), 1000);
});

test("no applicable record -> null (stored salary stays)", () => {
  assert.equal(pickCurrentSalary([], now), null);
  assert.equal(pickCurrentSalary([rec(2000, "2026-09-01")], now), null);
});

test("same effective date: most recently created record wins", () => {
  const h = [rec(1000, "2026-05-01", "2026-05-01"), rec(1200, "2026-05-01", "2026-05-02")];
  assert.equal(pickCurrentSalary(h, now), 1200);
});

test("previous salary is the one in force before the new date", () => {
  const h = [rec(1000, "2026-01-01"), rec(1500, "2026-05-01")];
  assert.equal(pickSalaryBefore(h, new Date("2026-03-01")), 1000);
  assert.equal(pickSalaryBefore(h, new Date("2025-01-01")), null);
});

test("salary validation", () => {
  assert.equal(parseSalary("1234.567").value, 1234.57);
  assert.equal(parseSalary(0).value, 0);
  for (const bad of [-1, "abc", "", null, undefined, true, NaN]) assert.ok(parseSalary(bad).error, String(bad));
});

test("effective date validation", () => {
  assert.equal(parseEffectiveDate("").value, null);
  assert.ok(parseEffectiveDate("not a date").error);
  assert.ok(parseEffectiveDate("2026-03-01").value instanceof Date);
});
