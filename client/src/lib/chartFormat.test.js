import test from "node:test";
import assert from "node:assert/strict";
import { money, compactMoney, monthShort, monthLong, topWithOther, hasNoPayroll } from "./chartFormat.js";

test("money prefixes a dollar sign", () => {
  assert.equal(money(0), "$0");
  assert.ok(money(1234.5, 2).startsWith("$1"));
  assert.ok(money(1234.5, 2).endsWith("50"));
});

test("compactMoney shortens big numbers", () => {
  assert.equal(compactMoney(0), "$0");
  assert.match(compactMoney(1500000), /^\$1\.5/);
  assert.ok(compactMoney(1500000).length < money(1500000).length);
});

test("month labels do not shift with the time zone", () => {
  assert.equal(monthShort("2026-01"), new Date(Date.UTC(2026, 0, 1)).toLocaleDateString(undefined, { month: "short", timeZone: "UTC" }));
  assert.match(monthLong("2026-03"), /2026/);
});

test("topWithOther keeps the biggest rows and folds the rest", () => {
  const rows = [3, 9, 1, 7, 5].map((n) => ({ name: `r${n}`, n }));
  const opts = { value: (r) => r.n, make: (rest) => ({ name: "Other", n: rest.reduce((s, r) => s + r.n, 0) }) };
  assert.deepEqual(topWithOther(rows, 10, opts).map((r) => r.n), [9, 7, 5, 3, 1]);
  assert.deepEqual(topWithOther(rows, 3, opts).map((r) => [r.name, r.n]), [["r9", 9], ["r7", 7], ["Other", 9]]);
});

test("hasNoPayroll", () => {
  assert.equal(hasNoPayroll([]), true);
  assert.equal(hasNoPayroll([{ gross: 0 }, { gross: 0 }]), true);
  assert.equal(hasNoPayroll([{ gross: 0 }, { gross: 5 }]), false);
});
