import test from "node:test";
import assert from "node:assert/strict";
import { waitText, isRateLimited, rateLimitMessage, validateCode, looksLikeAppCode, looksLikeBackupCode, backupCodesText } from "./security.js";

test("waitText speaks in seconds up to 90, then minutes", () => {
  assert.equal(waitText(1), "1 second");
  assert.equal(waitText(45), "45 seconds");
  assert.equal(waitText(90), "90 seconds");
  assert.equal(waitText(91), "2 minutes");
  assert.equal(waitText(900), "15 minutes");
  assert.equal(waitText(3600), "60 minutes");
  assert.equal(waitText(undefined), "1 second");
});

test("isRateLimited and rateLimitMessage read the server's 429 answer", () => {
  const err = { response: { status: 429, data: { message: "Too many failed sign-in attempts. Please wait 9 minutes and try again.", code: "RATE_LIMITED" } } };
  assert.equal(isRateLimited(err), true);
  assert.equal(isRateLimited({ response: { status: 400 } }), false);
  assert.equal(isRateLimited(new Error("x")), false);
  assert.match(rateLimitMessage(err), /Please wait 9 minutes/);
  assert.match(rateLimitMessage({ response: { status: 429, data: {}, headers: { "retry-after": "120" } } }), /wait 2 minutes/);
  assert.match(rateLimitMessage({ response: { status: 429 } }), /Too many requests/);
});

test("validateCode accepts a 6-digit code (spaces allowed) or a backup code and explains anything else", () => {
  assert.equal(validateCode("123456"), "");
  assert.equal(validateCode(" 123 456 "), "");
  assert.equal(validateCode("K7M2P-9QXRD"), "");
  assert.equal(validateCode("k7m2p 9qxrd"), "");
  assert.match(validateCode(""), /Enter the 6-digit code/);
  assert.match(validateCode("12345"), /6-digit code, or a backup code/);
  assert.equal(validateCode("K7M2P-9QXRD", { allowBackup: false }), "The code has 6 digits");
  assert.equal(validateCode("123456", { allowBackup: false }), "");
});

test("code shape checks", () => {
  assert.equal(looksLikeAppCode("012345"), true);
  assert.equal(looksLikeAppCode("01234a"), false);
  assert.equal(looksLikeBackupCode("ABCDE-FGHJK"), true);
  assert.equal(looksLikeBackupCode("ABCDE-FGH"), false);
});

test("backupCodesText lists every code once with the account and date", () => {
  const text = backupCodesText(["AAAAA-BBBBB", "CCCCC-DDDDD"], { email: "a@b.co", date: new Date("2026-12-08T10:00:00Z") });
  assert.match(text, /Account: a@b\.co/);
  assert.match(text, /Made on: 2026-12-08/);
  assert.equal(text.split("\n").filter((l) => /^[A-Z]{5}-[A-Z]{5}$/.test(l)).length, 2);
  assert.ok(!/Account:/.test(backupCodesText(["AAAAA-BBBBB"])));
});
