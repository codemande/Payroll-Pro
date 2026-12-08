import test from "node:test";
import assert from "node:assert/strict";
import { generateBackupCodes, normalizeBackupCode, looksLikeBackupCode, hashCodes, BACKUP_CODE_COUNT } from "./backupCodes.js";

process.env.JWT_SECRET ??= "unit-test-jwt-secret";

test("ten codes are made, shaped like K7M2P-9QXRD, with no look-alike characters", () => {
  const codes = generateBackupCodes();
  assert.equal(codes.length, BACKUP_CODE_COUNT);
  assert.equal(new Set(codes).size, codes.length, "no repeats");
  for (const c of codes) {
    assert.match(c, /^[A-HJ-NP-Z2-9]{5}-[A-HJ-NP-Z2-9]{5}$/);
    assert.ok(!/[01OI]/.test(c), `${c} has a character that looks like another`);
  }
  assert.equal(generateBackupCodes(3).length, 3);
});

test("typing a code in lower case, without the dash, or with spaces still counts", () => {
  assert.equal(normalizeBackupCode("k7m2p-9qxrd"), "K7M2P9QXRD");
  assert.equal(normalizeBackupCode(" K7M2P 9QXRD "), "K7M2P9QXRD");
  assert.equal(normalizeBackupCode(null), "");
  assert.equal(normalizeBackupCode(undefined), "");
});

test("only ten letters or digits look like a backup code (so a 6-digit app code is never taken for one)", () => {
  assert.equal(looksLikeBackupCode("K7M2P-9QXRD"), true);
  assert.equal(looksLikeBackupCode("k7m2p9qxrd"), true);
  assert.equal(looksLikeBackupCode("123456"), false);
  assert.equal(looksLikeBackupCode("K7M2P-9QXR"), false);
  assert.equal(looksLikeBackupCode("K7M2P-9QXRDD"), false);
  assert.equal(looksLikeBackupCode(""), false);
});

test("hashes are the same however the code is typed, and each code has its own", () => {
  const [a, b] = generateBackupCodes(2);
  const [ha, hb] = hashCodes([a, b]);
  assert.notEqual(ha, hb);
  assert.deepEqual(hashCodes([a.toLowerCase().replace("-", " ")]), [ha]);
});
