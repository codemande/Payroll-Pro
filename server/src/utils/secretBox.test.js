import test, { beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { encryptSecret, decryptSecret, hashBackupCode } from "./secretBox.js";

const saved = { jwt: process.env.JWT_SECRET, key: process.env.MFA_ENCRYPTION_KEY };
beforeEach(() => {
  process.env.JWT_SECRET = "unit-test-jwt-secret";
  delete process.env.MFA_ENCRYPTION_KEY;
});
afterEach(() => {
  for (const [name, value] of [["JWT_SECRET", saved.jwt], ["MFA_ENCRYPTION_KEY", saved.key]]) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

const HEX_KEY = "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff";

test("a secret survives encrypt then decrypt, including odd characters", () => {
  for (const secret of ["JBSWY3DPEHPK3PXP", "pässwörd ✓ 日本語", "x".repeat(500)]) assert.equal(decryptSecret(encryptSecret(secret)), secret);
});

test("the stored text is versioned, does not contain the secret, and is different each time (random IV)", () => {
  const a = encryptSecret("JBSWY3DPEHPK3PXP");
  const b = encryptSecret("JBSWY3DPEHPK3PXP");
  assert.match(a, /^v1\.[\w-]+\.[\w-]+\.[\w-]+$/);
  assert.ok(!a.includes("JBSWY3DPEHPK3PXP"));
  assert.notEqual(a, b);
});

test("changing any part of the stored text is detected (GCM authentication), not silently decrypted", () => {
  const parts = encryptSecret("JBSWY3DPEHPK3PXP").split(".");
  const flip = (s) => (s[0] === "A" ? "B" : "A") + s.slice(1);
  for (const i of [1, 2, 3]) {
    const tampered = parts.map((p, j) => (j === i ? flip(p) : p)).join(".");
    assert.throws(() => decryptSecret(tampered), undefined, `part ${i}`);
  }
});

test("garbage and other versions are refused with a clear error", () => {
  for (const bad of ["", "nonsense", "v2.a.b.c", "v1.only.two", null, undefined]) assert.throws(() => decryptSecret(bad), /Unreadable 2FA secret/, String(bad));
});

test("data encrypted under one key cannot be read under another", () => {
  const stored = encryptSecret("JBSWY3DPEHPK3PXP");
  process.env.JWT_SECRET = "a-different-jwt-secret";
  assert.throws(() => decryptSecret(stored));
});

test("MFA_ENCRYPTION_KEY is used when set (hex or base64), and must be 32 bytes", () => {
  process.env.MFA_ENCRYPTION_KEY = HEX_KEY;
  const stored = encryptSecret("abc");
  process.env.JWT_SECRET = "changing the login secret does not matter once a separate key is set";
  assert.equal(decryptSecret(stored), "abc");

  process.env.MFA_ENCRYPTION_KEY = Buffer.from(HEX_KEY, "hex").toString("base64");
  assert.equal(decryptSecret(stored), "abc", "the same 32 bytes written as base64");

  for (const short of ["abcd", "00112233", Buffer.alloc(16).toString("base64")]) {
    process.env.MFA_ENCRYPTION_KEY = short;
    assert.throws(() => encryptSecret("abc"), /32 random bytes/, short);
  }
});

test("without any key material it refuses to work instead of using an empty key", () => {
  delete process.env.JWT_SECRET;
  assert.throws(() => encryptSecret("abc"), /JWT_SECRET is not set/);
});

test("backup code hashes are stable, keyed and not the code itself", () => {
  const a = hashBackupCode("K7M2P9QXRD");
  assert.equal(a, hashBackupCode("K7M2P9QXRD"));
  assert.match(a, /^[0-9a-f]{64}$/);
  assert.notEqual(a, hashBackupCode("K7M2P9QXRE"));
  process.env.JWT_SECRET = "another secret";
  assert.notEqual(a, hashBackupCode("K7M2P9QXRD"), "a different key gives different hashes, so stolen hashes cannot be tested offline");
});
