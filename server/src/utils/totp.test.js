import test from "node:test";
import assert from "node:assert/strict";
import { hotp, verifyTotp, stepAt, base32Encode, base32Decode, generateSecret, otpauthUrl, groupSecret, STEP_SECONDS } from "./totp.js";

// RFC 6238 appendix B: secret "12345678901234567890", HMAC-SHA1. The RFC prints 8 digits; the last 6 are what this app uses.
const RFC_SECRET = base32Encode(Buffer.from("12345678901234567890"));
const VECTORS = [
  [59, "287082"],
  [1111111109, "081804"],
  [1111111111, "050471"],
  [1234567890, "005924"],
  [2000000000, "279037"],
  [20000000000, "353130"],
];

test("codes match the RFC 6238 test vectors, so any authenticator app agrees with the server", () => {
  assert.equal(RFC_SECRET, "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
  for (const [seconds, code] of VECTORS) assert.equal(hotp(RFC_SECRET, stepAt(seconds * 1000)), code, `T=${seconds}`);
});

test("base32 round-trips, ignores spaces, dashes and case, and refuses other characters", () => {
  const bytes = Buffer.from([0, 1, 2, 250, 251, 252, 253, 254, 255]);
  assert.deepEqual(base32Decode(base32Encode(bytes)), bytes);
  assert.deepEqual(base32Decode("gezd gnbv-GY3TQOJQ"), base32Decode("GEZDGNBVGY3TQOJQ"));
  assert.throws(() => base32Decode("NOT*BASE32"), /Invalid base32/);
  assert.throws(() => base32Decode("0189"), /Invalid base32/); // 0, 1, 8 and 9 are not in the alphabet
});

test("a generated secret is 160 bits of base32 and differs every time", () => {
  const a = generateSecret();
  assert.match(a, /^[A-Z2-7]{32}$/);
  assert.notEqual(a, generateSecret());
});

test("verifyTotp accepts the current code and one step either side, nothing further", () => {
  const now = 1_700_000_000_000;
  const at = (offset) => hotp(RFC_SECRET, stepAt(now) + offset);
  assert.equal(verifyTotp(RFC_SECRET, at(0), { now }), stepAt(now));
  assert.equal(verifyTotp(RFC_SECRET, at(-1), { now }), stepAt(now) - 1);
  assert.equal(verifyTotp(RFC_SECRET, at(1), { now }), stepAt(now) + 1);
  assert.equal(verifyTotp(RFC_SECRET, at(-2), { now }), null);
  assert.equal(verifyTotp(RFC_SECRET, at(2), { now }), null);
  assert.equal(verifyTotp(RFC_SECRET, at(2), { now, window: 2 }), stepAt(now) + 2);
});

test("a code that was already used cannot be used again (afterStep)", () => {
  const now = 1_700_000_000_000;
  const code = hotp(RFC_SECRET, stepAt(now));
  const used = verifyTotp(RFC_SECRET, code, { now });
  assert.equal(verifyTotp(RFC_SECRET, code, { now, afterStep: used }), null);
  assert.equal(verifyTotp(RFC_SECRET, code, { now, afterStep: used - 1 }), used);
});

test("anything that is not exactly six digits is refused before any maths", () => {
  const now = 1_700_000_000_000;
  for (const bad of ["", "12345", "1234567", "12 34 5a", "abcdef", null, undefined, 123456.5]) assert.equal(verifyTotp(RFC_SECRET, bad, { now }), null, String(bad));
  const good = hotp(RFC_SECRET, stepAt(now));
  assert.equal(verifyTotp(RFC_SECRET, `${good.slice(0, 3)} ${good.slice(3)}`, { now }), stepAt(now)); // "123 456" as typed from a phone
});

test("a code from another secret is refused", () => {
  const now = 1_700_000_000_000;
  const other = generateSecret();
  assert.equal(verifyTotp(RFC_SECRET, hotp(other, stepAt(now)), { now }), hotp(other, stepAt(now)) === hotp(RFC_SECRET, stepAt(now)) ? stepAt(now) : null);
});

test("steps are 30 seconds long", () => {
  assert.equal(STEP_SECONDS, 30);
  assert.equal(stepAt(29_999), 0);
  assert.equal(stepAt(30_000), 1);
});

test("the QR text names the app and the account, and the secret is grouped in fours for typing", () => {
  const url = otpauthUrl({ secret: "ABCDEFGH", account: "ada@acme.com" });
  assert.equal(url, "otpauth://totp/Payroll%20Pro:ada%40acme.com?secret=ABCDEFGH&issuer=Payroll%20Pro&algorithm=SHA1&digits=6&period=30");
  assert.equal(groupSecret("ABCDEFGHIJKLMNOPQRST"), "ABCD EFGH IJKL MNOP QRST");
  assert.equal(groupSecret("ABCDEFG"), "ABCD EFG");
});
