import test from "node:test";
import assert from "node:assert/strict";
import { validateCompany, suggestLocale, ratesToPayload } from "./companies.js";

test("company form checks", () => {
  assert.equal(validateCompany({ name: "Acme", currency: "USD", locale: "en-US" }, { creating: true }), "");
  assert.match(validateCompany({ name: " ", currency: "USD", locale: "en-US" }), /company name/);
  assert.match(validateCompany({ name: "A", currency: "US", locale: "en-US" }, { creating: true }), /3-letter/);
  assert.match(validateCompany({ name: "A", currency: "USD", locale: "xx-@@" }), /Number format/);
  assert.match(validateCompany({ name: "A", currency: "USD", locale: "" }), /Number format/);
  assert.match(validateCompany({ name: "x".repeat(101), currency: "USD", locale: "en-US" }), /100/);
});

test("the number format follows the currency until it is typed by hand", () => {
  assert.equal(suggestLocale("NGN", "en-US"), "en-NG");
  assert.equal(suggestLocale("JPY", ""), "ja-JP");
  assert.equal(suggestLocale("NGN", "fr-FR"), "fr-FR");
  assert.equal(suggestLocale("ZZZ", "en-US"), "en-US");
});

test("rates become the API payload", () => {
  assert.deepEqual(ratesToPayload([{ currency: " usd ", rate: "0.0067" }, { currency: "NGN", rate: "10.3" }]), [{ currency: "USD", rate: 0.0067 }, { currency: "NGN", rate: 10.3 }]);
});
