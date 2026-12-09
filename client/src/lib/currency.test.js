import test from "node:test";
import assert from "node:assert/strict";
import { formatMoney, formatCompactMoney, formatMoneyPdf, currencyDecimals, currencySymbol, parseRate, setActiveCompany, getActiveCompany, getStoredCompanyId, setStoredCompanyId } from "./currency.js";
import { money, compactMoney } from "./chartFormat.js";

test.afterEach(() => setActiveCompany(null));

test("decimals follow the currency", () => {
  assert.equal(currencyDecimals("JPY"), 0);
  assert.equal(currencyDecimals("USD"), 2);
  assert.equal(currencyDecimals("NGN"), 2);
  assert.equal(currencyDecimals("KWD"), 3);
  assert.equal(currencyDecimals("not-a-code"), 2);
});

test("with no company chosen the app still shows dollars, as before companies existed", () => {
  assert.equal(money(0), "$0");
  assert.equal(money(1234.5, 2), "$1,234.50");
});

test("the active company's currency and locale are used everywhere money() is", () => {
  setActiveCompany({ id: "c1", currency: "NGN", locale: "en-NG" });
  assert.match(money(1234.5, 2), /^₦\s?1,234\.50$/);
  setActiveCompany({ id: "c2", currency: "JPY", locale: "ja-JP" });
  assert.match(money(1234.4, 2), /^[¥￥]\s?1,234$/, "JPY never shows decimals, even when 2 are asked for");
  assert.match(compactMoney(1500000), /1\.5|150万/);
});

test("a run in another currency can be formatted explicitly", () => {
  setActiveCompany({ id: "c1", currency: "NGN", locale: "en-NG" });
  assert.match(money(10, 2, "USD"), /\$10\.00/);
});

test("digits = 0 hides the decimals only when there are none", () => {
  assert.equal(formatMoney(1200, { digits: 0, currency: "USD", locale: "en-US" }), "$1,200");
  assert.equal(formatMoney(1200.5, { digits: 0, currency: "USD", locale: "en-US" }), "$1,200.5");
});

test("bad input never throws", () => {
  assert.equal(formatMoney("abc", { currency: "USD", locale: "en-US" }), "$0.00");
  assert.doesNotThrow(() => formatMoney(5, { currency: "USD", locale: "xx-@@" }));
  assert.doesNotThrow(() => formatCompactMoney(undefined, { currency: "USD" }));
});

test("PDF money only uses Latin-1 characters", () => {
  for (const [currency, locale] of [["USD", "en-US"], ["NGN", "en-NG"], ["JPY", "ja-JP"], ["EUR", "de-DE"], ["INR", "en-IN"]]) {
    const out = formatMoneyPdf(1234.5, { currency, locale });
    assert.ok([...out].every((c) => c.charCodeAt(0) < 256), `${currency}: ${out}`);
  }
  assert.match(formatMoneyPdf(1234.5, { currency: "NGN", locale: "en-NG" }), /^NGN 1,234\.50$/);
  assert.equal(formatMoneyPdf(1234.5, { currency: "USD", locale: "en-US" }), "$1,234.50");
});

test("currency symbol", () => {
  assert.equal(currencySymbol("USD", "en-US"), "$");
  assert.equal(currencySymbol("NGN", "en-NG"), "₦");
});

test("exchange rates must be plain positive numbers", () => {
  assert.equal(parseRate("0.0067"), 0.0067);
  assert.equal(parseRate(" 10.3 "), 10.3);
  for (const bad of ["", "0", "-1", "1,5", "abc", "1e3", null, undefined]) assert.equal(parseRate(bad), null, String(bad));
});

test("the active company is kept and cleared", () => {
  setActiveCompany({ id: "c9", name: "Sakura", currency: "JPY", locale: "ja-JP" });
  assert.deepEqual(getActiveCompany(), { id: "c9", name: "Sakura", currency: "JPY", locale: "ja-JP" });
  setActiveCompany(null);
  assert.equal(getActiveCompany().currency, "USD");
});

test("the remembered company id survives without storage (node has no localStorage)", () => {
  assert.equal(getStoredCompanyId(), null);
  assert.doesNotThrow(() => setStoredCompanyId("abc"));
});
