// Security hardening: response headers, origin check, rate limits, and two-factor sign-in (setup, login step,
// backup codes, lockout, admin reset) plus the encryption and one-time-code helpers.
import test, { before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import { installFakeSupabase } from "./testSupport/fakeSupabase.js";

process.env.NODE_ENV = "test";
process.env.SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "sb_secret_test";
process.env.JWT_SECRET = "test-secret";
process.env.CLIENT_URL = "https://app.example.test";

const { hotp, stepAt, base32Decode, base32Encode, verifyTotp, generateSecret, otpauthUrl } = await import("./utils/totp.js");
const { encryptSecret, decryptSecret } = await import("./utils/secretBox.js");
const { rateLimitConfig, resetRateLimits } = await import("./utils/rateLimit.js");

const ADMIN = "22222222-2222-2222-2222-222222222222";
const ADMIN2 = "22222222-2222-2222-2222-222222222223";
const HR = "44444444-4444-4444-4444-444444444441";
const VIEWER = "11111111-1111-1111-1111-111111111111"; // the public demo login
const UEMP = "33333333-3333-3333-3333-333333333333";
const PASSWORD = "Correct-horse-1";

const tables = {};
const reset = async () => {
  const hash = await bcrypt.hash(PASSWORD, 4);
  for (const k of Object.keys(tables)) delete tables[k];
  Object.assign(tables, {
    users: [
      { id: ADMIN, email: "boss@acme-real.com", password_hash: hash, created_at: "2026-01-01T00:00:00Z" },
      { id: ADMIN2, email: "second@acme-real.com", password_hash: hash, created_at: "2026-01-02T00:00:00Z" },
      { id: HR, email: "hr@acme-real.com", password_hash: hash, created_at: "2026-01-03T00:00:00Z" },
      { id: VIEWER, email: "demo@payrollpro.example", password_hash: "x", created_at: "2026-01-04T00:00:00Z" },
      { id: UEMP, email: "ada@acme-real.com", password_hash: hash, created_at: "2026-01-06T00:00:00Z" },
    ],
    roles: [
      { id: "r1", user_id: ADMIN, role: "admin" }, { id: "r2", user_id: ADMIN2, role: "admin" }, { id: "r3", user_id: HR, role: "hr" },
      { id: "r4", user_id: VIEWER, role: "viewer" }, { id: "r6", user_id: UEMP, role: "employee" },
    ],
    profiles: [{ id: "p1", user_id: ADMIN, full_name: "Boss One" }],
    staff_accounts: [{ id: "s3", user_id: HR, is_active: true, must_change_password: false, last_login_at: null, created_at: "2026-01-03T00:00:00Z" }],
    employee_accounts: [{ id: "a1", user_id: UEMP, employee_id: "eeeeeeee-0000-0000-0000-000000000001", is_active: true, must_change_password: false, is_demo: false }],
    employees: [], positions: [], user_mfa: [], audit_log: [],
  });
};

let fake, server, base;
before(async () => {
  await reset();
  fake = installFakeSupabase(tables, { unique: { users: [["email"]], staff_accounts: [["user_id"]], user_mfa: [["user_id"]] } });
  const { default: app } = await import("./app.js");
  await new Promise((r) => (server = app.listen(0, r)));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  fake.restore();
  server.close();
});
beforeEach(async () => {
  await reset();
  delete process.env.RATE_LIMIT_ENABLED;
  resetRateLimits();
  (await import("./utils/audit.js")).resetAuditThrottle();
});

const cookie = (id) => `token=${jwt.sign({ id }, process.env.JWT_SECRET)}`;
const call = (method, p, { as, body, headers } = {}) =>
  fetch(base + p, {
    method,
    headers: { "Content-Type": "application/json", ...(as ? { Cookie: cookie(as) } : {}), ...headers },
    body: body && !["GET", "HEAD"].includes(method) ? JSON.stringify(body) : undefined,
  });
const login = (email, password = PASSWORD) => call("POST", "/api/auth/login", { body: { email, password } });
const cookieOf = (res) => (res.headers.get("set-cookie") || "").split(";")[0];

/* ---------------- one-time codes and encryption (pure functions) ---------------- */

test("TOTP matches the RFC 6238 test vectors (SHA-1, 6 digits)", () => {
  const secret = base32Encode(Buffer.from("12345678901234567890"));
  assert.equal(hotp(secret, Math.floor(59 / 30)), "287082");
  assert.equal(hotp(secret, Math.floor(1111111109 / 30)), "081804");
  assert.equal(hotp(secret, Math.floor(1234567890 / 30)), "005924");
  assert.equal(base32Decode(secret).toString(), "12345678901234567890");
});

test("verifyTotp accepts one step of clock drift, refuses wrong, old and replayed codes", () => {
  const secret = generateSecret();
  const now = 1_700_000_000_000;
  const s = stepAt(now);
  assert.equal(verifyTotp(secret, hotp(secret, s), { now }), s);
  assert.equal(verifyTotp(secret, hotp(secret, s - 1), { now }), s - 1);
  assert.equal(verifyTotp(secret, hotp(secret, s + 1), { now }), s + 1);
  assert.equal(verifyTotp(secret, hotp(secret, s - 2), { now }), null, "two steps old");
  assert.equal(verifyTotp(secret, hotp(secret, s), { now, afterStep: s }), null, "replay of a used step");
  assert.equal(verifyTotp(secret, "12345", { now }), null);
  assert.equal(verifyTotp(secret, "abcdef", { now }), null);
  assert.equal(verifyTotp(secret, null, { now }), null);
  assert.equal(verifyTotp(secret, ` ${hotp(secret, s).slice(0, 3)} ${hotp(secret, s).slice(3)} `, { now }), s, "spaces are ignored");
});

test("otpauth URL carries issuer, account and secret", () => {
  const url = otpauthUrl({ secret: "ABCDEFGH", account: "a b@x.com" });
  assert.match(url, /^otpauth:\/\/totp\/Payroll%20Pro:a%20b%40x\.com\?secret=ABCDEFGH&issuer=Payroll%20Pro/);
});

test("secrets are encrypted: round trip works, ciphertext hides the value and a tampered value is rejected", () => {
  const enc = encryptSecret("JBSWY3DPEHPK3PXP");
  assert.match(enc, /^v1\./);
  assert.ok(!enc.includes("JBSWY3DPEHPK3PXP"));
  assert.notEqual(encryptSecret("JBSWY3DPEHPK3PXP"), enc, "a new random IV every time");
  assert.equal(decryptSecret(enc), "JBSWY3DPEHPK3PXP");
  const parts = enc.split(".");
  parts[3] = Buffer.from("tampered").toString("base64url");
  assert.throws(() => decryptSecret(parts.join(".")));
});

test("a configured MFA_ENCRYPTION_KEY is used; a wrong-sized one is refused", () => {
  const enc = encryptSecret("SECRET");
  process.env.MFA_ENCRYPTION_KEY = "ab".repeat(32);
  try {
    assert.throws(() => decryptSecret(enc), "the key changed, so the old value cannot be read");
    assert.equal(decryptSecret(encryptSecret("SECRET")), "SECRET");
    process.env.MFA_ENCRYPTION_KEY = "tooshort";
    assert.throws(() => encryptSecret("x"), /32 random bytes/);
  } finally {
    delete process.env.MFA_ENCRYPTION_KEY;
  }
});

/* ---------------- headers, CORS, origin check ---------------- */

test("responses carry security headers and never reveal Express or get cached", async () => {
  const res = await call("GET", "/api/auth/me");
  assert.equal(res.headers.get("x-powered-by"), null);
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
  assert.match(res.headers.get("content-security-policy"), /default-src 'none'/);
  assert.match(res.headers.get("content-security-policy"), /frame-ancestors 'none'/);
  assert.equal(res.headers.get("cross-origin-resource-policy"), "cross-origin");
  assert.equal(res.headers.get("referrer-policy"), "no-referrer");
  assert.match(res.headers.get("strict-transport-security") || "", /max-age=/);
  assert.equal(res.headers.get("cache-control"), "no-store");
});

test("CORS allows the configured app origin with credentials and nobody else", async () => {
  const ok = await call("GET", "/api/auth/me", { headers: { Origin: "https://app.example.test" } });
  assert.equal(ok.headers.get("access-control-allow-origin"), "https://app.example.test");
  assert.equal(ok.headers.get("access-control-allow-credentials"), "true");
  const bad = await call("GET", "/api/auth/me", { headers: { Origin: "https://evil.example" } });
  assert.equal(bad.headers.get("access-control-allow-origin"), null);
  const pre = await fetch(base + "/api/auth/login", { method: "OPTIONS", headers: { Origin: "https://app.example.test", "Access-Control-Request-Method": "POST" } });
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get("access-control-allow-origin"), "https://app.example.test");
});

test("a state-changing request from another website is refused (CSRF), even with a valid cookie", async () => {
  const res = await call("POST", "/api/auth/logout", { as: ADMIN, headers: { Origin: "https://evil.example" } });
  assert.equal(res.status, 403);
  assert.equal((await res.json()).code, "BAD_ORIGIN");
  const own = await call("POST", "/api/auth/logout", { as: ADMIN, headers: { Origin: "https://app.example.test" } });
  assert.equal(own.status, 200);
  const none = await call("POST", "/api/auth/logout", { as: ADMIN });
  assert.equal(none.status, 200, "no Origin (curl, server to server) is allowed: it cannot ride on a browser cookie");
  const get = await call("GET", "/api/auth/me", { as: ADMIN, headers: { Origin: "https://evil.example" } });
  assert.equal(get.status, 200, "reads are not blocked here (CORS stops the other site from reading the answer)");
});

test("oversized request bodies are refused with a JSON 413", async () => {
  const res = await fetch(base + "/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: "a@b.co", password: "x".repeat(300_000) }) });
  assert.equal(res.status, 413);
  assert.match((await res.json()).message, /too large/i);
});

/* ---------------- rate limits ---------------- */

const withLimits = async (patch, fn) => {
  const saved = JSON.parse(JSON.stringify(rateLimitConfig));
  process.env.RATE_LIMIT_ENABLED = "true";
  for (const [k, v] of Object.entries(patch)) Object.assign(rateLimitConfig[k], v);
  resetRateLimits();
  try {
    await fn();
  } finally {
    for (const k of Object.keys(saved)) Object.assign(rateLimitConfig[k], saved[k]);
    delete process.env.RATE_LIMIT_ENABLED;
    resetRateLimits();
  }
};

test("rate limits are off by default in tests, so ordinary tests never flake", async () => {
  for (let i = 0; i < 15; i++) assert.equal((await login("boss@acme-real.com", "wrong-password")).status, 400);
});

test("sign-in: after too many failures the answer is a clear 429 with Retry-After; a good login does not count", async () => {
  await withLimits({ login: { max: 3 }, loginAccount: { max: 50 } }, async () => {
    for (let i = 0; i < 5; i++) assert.equal((await login("boss@acme-real.com")).status, 200, "successful sign-ins are not counted");
    for (let i = 0; i < 3; i++) assert.equal((await login("boss@acme-real.com", "wrong-password")).status, 400);
    const blocked = await login("boss@acme-real.com", "wrong-password");
    assert.equal(blocked.status, 429);
    const body = await blocked.json();
    assert.equal(body.code, "RATE_LIMITED");
    assert.match(body.message, /Too many failed sign-in attempts\. Please wait .+ and try again\./);
    assert.ok(body.retryAfterSeconds > 0);
    assert.equal(blocked.headers.get("retry-after"), String(body.retryAfterSeconds));
    assert.equal((await login("boss@acme-real.com")).status, 429, "even the right password waits once the limit is hit");
  });
});

test("sign-in: one account cannot be hammered from many addresses (per-account limit)", async () => {
  await withLimits({ login: { max: 100 }, loginAccount: { max: 2 } }, async () => {
    for (let i = 0; i < 2; i++) await login("boss@acme-real.com", "nope");
    assert.equal((await login("boss@acme-real.com", "nope")).status, 429);
    assert.equal((await login("hr@acme-real.com")).status, 200, "other accounts are not affected");
  });
});

test("demo sign-ins are limited per visitor address", async () => {
  await withLimits({ demo: { max: 2 } }, async () => {
    assert.equal((await call("POST", "/api/auth/demo")).status, 200);
    assert.equal((await call("POST", "/api/auth/demo")).status, 200);
    const res = await call("POST", "/api/auth/demo");
    assert.equal(res.status, 429);
    assert.equal((await res.json()).code, "RATE_LIMITED");
  });
});

test("password changes: wrong current passwords are limited per user", async () => {
  await withLimits({ password: { max: 2 } }, async () => {
    const change = (as) => call("POST", "/api/auth/password", { as, body: { currentPassword: "wrong-wrong", newPassword: "A-new-password-9" } });
    assert.equal((await change(HR)).status, 400);
    assert.equal((await change(HR)).status, 400);
    assert.equal((await change(HR)).status, 429);
    assert.equal((await change(ADMIN)).status, 400, "another user has their own counter");
  });
});

test("the general API limit answers 429 JSON too", async () => {
  await withLimits({ api: { max: 3 } }, async () => {
    for (let i = 0; i < 3; i++) assert.equal((await call("GET", "/api/auth/me", { as: ADMIN })).status, 200);
    const res = await call("GET", "/api/auth/me", { as: ADMIN });
    assert.equal(res.status, 429);
    assert.match((await res.json()).message, /too quickly/);
  });
});

/* ---------------- two-factor: setup ---------------- */

const mfaRow = () => tables.user_mfa[0];
const secretOf = () => decryptSecret(mfaRow().secret_enc);
const codeAt = (secret, offset = 0) => hotp(secret, stepAt() + offset);

// Walks through setup + confirmation for a user and returns their secret and backup codes.
const turnOn = async (as = ADMIN) => {
  const setup = await call("POST", "/api/auth/2fa/setup", { as, body: { currentPassword: PASSWORD } });
  assert.equal(setup.status, 200);
  const info = await setup.json();
  const secret = base32Decode(info.secret.replace(/\s/g, "")) && info.secret.replace(/\s/g, "");
  // -1: the confirming code uses the previous step, so the next steps stay usable for the login tests
  const enable = await call("POST", "/api/auth/2fa/enable", { as, body: { code: codeAt(secret, -1) } });
  assert.equal(enable.status, 200);
  return { secret, backupCodes: (await enable.json()).backupCodes, info };
};

test("2FA setup needs the current password, then gives a secret, an otpauth link and a QR image", async () => {
  assert.equal((await call("POST", "/api/auth/2fa/setup", { as: ADMIN, body: {} })).status, 400);
  assert.equal((await call("POST", "/api/auth/2fa/setup", { as: ADMIN, body: { currentPassword: "wrong-wrong" } })).status, 400);
  assert.equal(tables.user_mfa.length, 0, "nothing is stored before the password is right");

  const res = await call("POST", "/api/auth/2fa/setup", { as: ADMIN, body: { currentPassword: PASSWORD } });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "no-store");
  const info = await res.json();
  assert.match(info.secret, /^([A-Z2-7]{4} ){7}[A-Z2-7]{4}$/);
  assert.match(info.otpauthUrl, /^otpauth:\/\/totp\/Payroll%20Pro:boss%40acme-real\.com\?secret=/);
  assert.match(info.qrDataUrl, /^data:image\/png;base64,/);
  assert.equal(mfaRow().enabled, false, "not active until a code is confirmed");
  assert.ok(!JSON.stringify(mfaRow()).includes(info.secret.replace(/\s/g, "")), "the secret is stored encrypted, never as plain text");
  assert.equal(secretOf(), info.secret.replace(/\s/g, ""));
});

test("2FA is not switched on by a wrong or missing code, and a pending setup does not change sign-in", async () => {
  await call("POST", "/api/auth/2fa/setup", { as: ADMIN, body: { currentPassword: PASSWORD } });
  assert.equal((await call("POST", "/api/auth/2fa/enable", { as: ADMIN, body: { code: "000000" } })).status, 400);
  assert.equal((await call("POST", "/api/auth/2fa/enable", { as: ADMIN, body: {} })).status, 400);
  assert.equal(mfaRow().enabled, false);
  const res = await login("boss@acme-real.com");
  assert.equal(res.status, 200);
  assert.ok(cookieOf(res).startsWith("token="), "still a normal sign-in");
});

test("confirming a code turns 2FA on and returns 10 one-time backup codes (stored only as keyed hashes)", async () => {
  const { backupCodes, secret } = await turnOn();
  assert.equal(backupCodes.length, 10);
  assert.ok(backupCodes.every((c) => /^[A-Z2-9]{5}-[A-Z2-9]{5}$/.test(c)));
  assert.equal(new Set(backupCodes).size, 10);
  assert.equal(mfaRow().enabled, true);
  assert.equal(mfaRow().backup_code_hashes.length, 10);
  const stored = JSON.stringify(mfaRow());
  for (const c of backupCodes) assert.ok(!stored.includes(c) && !stored.includes(c.replace("-", "")), "no plain backup code in the database");
  assert.ok(!stored.includes(secret));

  const status = await (await call("GET", "/api/auth/2fa", { as: ADMIN })).json();
  assert.deepEqual(Object.keys(status).sort(), ["backupCodesLeft", "enabled", "enabledAt", "setupPending"]);
  assert.equal(status.enabled, true);
  assert.equal(status.backupCodesLeft, 10);

  assert.equal((await call("POST", "/api/auth/2fa/setup", { as: ADMIN, body: { currentPassword: PASSWORD } })).status, 409, "cannot start over while on");
  const me = await (await call("GET", "/api/auth/me", { as: ADMIN })).json();
  assert.equal(me.user.twoFactorEnabled, true);
  assert.ok(!JSON.stringify(me).includes(secret));
});

/* ---------------- two-factor: signing in ---------------- */

test("with 2FA on, the password alone does not sign you in: no cookie, a short-lived step token instead", async () => {
  const { secret } = await turnOn();
  const res = await login("boss@acme-real.com");
  assert.equal(res.status, 200);
  assert.equal(cookieOf(res), "", "no session cookie yet");
  const body = await res.json();
  assert.equal(body.mfaRequired, true);
  assert.ok(body.mfaToken);
  assert.equal(body.user, undefined);
  assert.ok(!JSON.stringify(body).includes(secret));
  assert.equal(tables.audit_log.some((e) => e.action === "auth.login" && e.actor_email === "boss@acme-real.com"), false, "not recorded as signed in yet");

  // the step token is not a login cookie
  const asCookie = await fetch(base + "/api/auth/me", { headers: { Cookie: `token=${body.mfaToken}` } });
  assert.equal(asCookie.status, 401);
  const signedWithLoginKey = jwt.sign({ id: ADMIN, purpose: "mfa" }, process.env.JWT_SECRET, { expiresIn: "5m" });
  const verifyWithWrongKey = await call("POST", "/api/auth/2fa/verify", { body: { mfaToken: signedWithLoginKey, code: codeAt(secret) } });
  assert.equal(verifyWithWrongKey.status, 401);
  // a normal login cookie is not a step token either
  const verifyWithCookieToken = await call("POST", "/api/auth/2fa/verify", { body: { mfaToken: jwt.sign({ id: ADMIN }, process.env.JWT_SECRET), code: codeAt(secret) } });
  assert.equal(verifyWithCookieToken.status, 401);
});

test("the right authenticator code finishes the sign-in once; the same code cannot be replayed", async () => {
  const { secret } = await turnOn();
  const { mfaToken } = await (await login("boss@acme-real.com")).json();

  const good = await call("POST", "/api/auth/2fa/verify", { body: { mfaToken, code: codeAt(secret, 0) } });
  assert.equal(good.status, 200);
  const session = cookieOf(good);
  assert.ok(session.startsWith("token="));
  assert.equal((await good.json()).user.email, "boss@acme-real.com");
  assert.equal((await fetch(base + "/api/auth/me", { headers: { Cookie: session } })).status, 200);

  const again = await call("POST", "/api/auth/2fa/verify", { body: { mfaToken, code: codeAt(secret, 0) } });
  assert.equal(again.status, 400, "same code, same step: replay refused");
  assert.equal((await again.json()).code, "MFA_INVALID");
  const next = await call("POST", "/api/auth/2fa/verify", { body: { mfaToken, code: codeAt(secret, 1) } });
  assert.equal(next.status, 200, "the next code works");

  const entry = tables.audit_log.find((e) => e.action === "auth.login" && e.actor_email === "boss@acme-real.com");
  assert.ok(entry, "the sign-in is recorded after the second step");
  assert.match(entry.summary, /two-factor: authenticator app/);
});

test("wrong codes are refused with a clear message and the account locks after 5 in a row", async () => {
  const { secret } = await turnOn();
  const { mfaToken } = await (await login("boss@acme-real.com")).json();
  for (let i = 1; i <= 4; i++) {
    const res = await call("POST", "/api/auth/2fa/verify", { body: { mfaToken, code: "000000" } });
    assert.equal(res.status, 400, `attempt ${i}`);
    assert.equal((await res.json()).code, "MFA_INVALID");
  }
  const fifth = await call("POST", "/api/auth/2fa/verify", { body: { mfaToken, code: "000000" } });
  assert.equal(fifth.status, 429);
  const body = await fifth.json();
  assert.equal(body.code, "MFA_LOCKED");
  assert.ok(body.retryAfterSeconds > 800 && body.retryAfterSeconds <= 900);
  assert.equal(fifth.headers.get("retry-after"), String(body.retryAfterSeconds));

  const correct = await call("POST", "/api/auth/2fa/verify", { body: { mfaToken, code: codeAt(secret, 1) } });
  assert.equal(correct.status, 429, "the right code is refused while locked");
  assert.ok(tables.audit_log.some((e) => e.action === "auth.2fa_failed" && /locked/.test(e.summary)));

  // the lock ends by itself
  tables.user_mfa[0].locked_until = new Date(Date.now() - 1000).toISOString();
  const after = await call("POST", "/api/auth/2fa/verify", { body: { mfaToken, code: codeAt(secret, 1) } });
  assert.equal(after.status, 200);
});

test("a backup code signs you in once and then stops working; the sign-in is audited", async () => {
  const { backupCodes } = await turnOn();
  const first = await login("boss@acme-real.com");
  const { mfaToken } = await first.json();
  const used = backupCodes[3];
  // typed in lower case and without the dash: still accepted
  const ok = await call("POST", "/api/auth/2fa/verify", { body: { mfaToken, code: used.toLowerCase().replace("-", " ") } });
  assert.equal(ok.status, 200);
  assert.equal(mfaRow().backup_code_hashes.length, 9);
  const reuse = await call("POST", "/api/auth/2fa/verify", { body: { mfaToken, code: used } });
  assert.equal(reuse.status, 400);
  const other = await call("POST", "/api/auth/2fa/verify", { body: { mfaToken, code: backupCodes[4] } });
  assert.equal(other.status, 200, "the other codes still work");
  const entry = tables.audit_log.find((e) => e.action === "auth.2fa_backup_used");
  assert.ok(entry);
  assert.match(entry.summary, /backup code \(9 left\)/);
});

test("an expired or garbage step token asks to start the sign-in again", async () => {
  await turnOn();
  const expired = jwt.sign({ id: ADMIN, purpose: "mfa" }, `${process.env.JWT_SECRET}:mfa-step`, { expiresIn: -10 });
  for (const mfaToken of [expired, "garbage", ""]) {
    const res = await call("POST", "/api/auth/2fa/verify", { body: { mfaToken, code: "123456" } });
    assert.ok([400, 401].includes(res.status));
  }
  const res = await call("POST", "/api/auth/2fa/verify", { body: { mfaToken: expired, code: "123456" } });
  assert.equal((await res.json()).code, "MFA_EXPIRED");
});

test("a deactivated login cannot finish the second step, and users without 2FA sign in as before", async () => {
  const { secret } = await turnOn(HR);
  const { mfaToken } = await (await login("hr@acme-real.com")).json();
  tables.staff_accounts[0].is_active = false;
  const res = await call("POST", "/api/auth/2fa/verify", { body: { mfaToken, code: codeAt(secret, 0) } });
  assert.equal(res.status, 403);
  assert.equal((await login("second@acme-real.com")).status, 200);
});

test("the verification step is rate limited by address", async () => {
  const { secret } = await turnOn();
  const { mfaToken } = await (await login("boss@acme-real.com")).json();
  await withLimits({ mfaVerify: { max: 2 } }, async () => {
    assert.equal((await call("POST", "/api/auth/2fa/verify", { body: { mfaToken, code: "000000" } })).status, 400);
    assert.equal((await call("POST", "/api/auth/2fa/verify", { body: { mfaToken, code: "000001" } })).status, 400);
    const res = await call("POST", "/api/auth/2fa/verify", { body: { mfaToken, code: codeAt(secret, 1) } });
    assert.equal(res.status, 429);
    assert.equal((await res.json()).code, "RATE_LIMITED");
  });
});

/* ---------------- two-factor: turning off, backup codes, who can use it ---------------- */

test("turning 2FA off needs the password AND a current code, and is audited", async () => {
  const { secret } = await turnOn();
  const off = (body) => call("POST", "/api/auth/2fa/disable", { as: ADMIN, body });
  assert.equal((await off({ currentPassword: "wrong-wrong", code: codeAt(secret) })).status, 400);
  assert.equal((await off({ currentPassword: PASSWORD, code: "000000" })).status, 400);
  assert.equal((await off({ currentPassword: PASSWORD })).status, 400);
  assert.equal(tables.user_mfa.length, 1, "still on");
  assert.equal((await off({ currentPassword: PASSWORD, code: codeAt(secret, 1) })).status, 200);
  assert.equal(tables.user_mfa.length, 0);
  assert.equal((await off({ currentPassword: PASSWORD, code: codeAt(secret, 1) })).status, 409);
  assert.ok(tables.audit_log.some((e) => e.action === "auth.2fa_disable"));
  const res = await login("boss@acme-real.com");
  assert.ok(cookieOf(res).startsWith("token="), "password only again");
});

test("new backup codes replace the old ones (password + code needed)", async () => {
  const { secret, backupCodes } = await turnOn();
  const regen = (body) => call("POST", "/api/auth/2fa/backup-codes", { as: ADMIN, body });
  assert.equal((await regen({ currentPassword: PASSWORD, code: "000000" })).status, 400);
  const res = await regen({ currentPassword: PASSWORD, code: codeAt(secret, 1) });
  assert.equal(res.status, 200);
  const fresh = (await res.json()).backupCodes;
  assert.equal(fresh.length, 10);
  assert.ok(fresh.every((c) => !backupCodes.includes(c)));
  const { mfaToken } = await (await login("boss@acme-real.com")).json();
  assert.equal((await call("POST", "/api/auth/2fa/verify", { body: { mfaToken, code: backupCodes[0] } })).status, 400, "old code is dead");
  assert.equal((await call("POST", "/api/auth/2fa/verify", { body: { mfaToken, code: fresh[0] } })).status, 200);
  assert.ok(tables.audit_log.some((e) => e.action === "auth.2fa_backup_regenerate"));
});

test("only staff can use the 2FA routes: logged out 401, employees 403, the public demo account 403", async () => {
  for (const [m, p] of [["GET", "/api/auth/2fa"], ["POST", "/api/auth/2fa/setup"], ["POST", "/api/auth/2fa/enable"], ["POST", "/api/auth/2fa/disable"], ["POST", "/api/auth/2fa/backup-codes"]]) {
    assert.equal((await call(m, p, { body: {} })).status, 401, `${m} ${p} logged out`);
    const emp = await call(m, p, { as: UEMP, body: { currentPassword: PASSWORD } });
    assert.equal(emp.status, 403, `${m} ${p} employee`);
    assert.equal((await emp.json()).code, "NOT_STAFF");
    const demo = await call(m, p, { as: VIEWER, body: { currentPassword: PASSWORD } });
    assert.equal(demo.status, 403, `${m} ${p} demo`);
    assert.equal((await demo.json()).code, "DEMO_READ_ONLY");
  }
  assert.equal(tables.user_mfa.length, 0);
});

test("a login that still has a temporary password cannot set up 2FA first", async () => {
  tables.staff_accounts[0].must_change_password = true;
  const res = await call("GET", "/api/auth/2fa", { as: HR });
  assert.equal(res.status, 403);
  assert.equal((await res.json()).code, "PASSWORD_CHANGE_REQUIRED");
});

test("the demo logins skip 2FA even if the account had a row", async () => {
  tables.user_mfa.push({ id: "m", user_id: VIEWER, secret_enc: encryptSecret("AAAA"), enabled: true, backup_code_hashes: [] });
  const res = await call("POST", "/api/auth/demo");
  assert.equal(res.status, 200);
  assert.ok(cookieOf(res).startsWith("token="));
});

/* ---------------- admin: Users page ---------------- */

test("the Users list shows who has 2FA on (without any secret)", async () => {
  await turnOn(HR);
  const { users } = await (await call("GET", "/api/users", { as: ADMIN })).json();
  assert.equal(users.find((u) => u.email === "hr@acme-real.com").twoFactorEnabled, true);
  assert.equal(users.find((u) => u.email === "boss@acme-real.com").twoFactorEnabled, false);
  assert.ok(!JSON.stringify(users).includes("secret"));
});

test("an admin can turn off 2FA for a user who lost their phone: audited, then password-only sign-in works", async () => {
  await turnOn(HR);
  assert.equal((await call("POST", `/api/users/${HR}/disable-2fa`, { as: HR })).status, 403, "hr cannot");
  const res = await call("POST", `/api/users/${HR}/disable-2fa`, { as: ADMIN });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).user.twoFactorEnabled, false);
  assert.equal(tables.user_mfa.length, 0);
  const entry = tables.audit_log.find((e) => e.action === "user.disable_2fa");
  assert.ok(entry);
  assert.equal(entry.actor_email, "boss@acme-real.com");
  assert.match(entry.summary, /hr@acme-real\.com/);
  assert.ok(cookieOf(await login("hr@acme-real.com")).startsWith("token="));
  assert.equal((await call("POST", `/api/users/${HR}/disable-2fa`, { as: ADMIN })).status, 409, "nothing left to turn off");
});

test("an admin cannot turn off their own 2FA this way, nor the demo account's; unknown ids are 404", async () => {
  await turnOn(ADMIN);
  const self = await call("POST", `/api/users/${ADMIN}/disable-2fa`, { as: ADMIN });
  assert.equal(self.status, 409);
  assert.equal((await self.json()).code, "SELF_CHANGE");
  assert.equal(tables.user_mfa.length, 1);
  assert.equal((await call("POST", `/api/users/${VIEWER}/disable-2fa`, { as: ADMIN })).status, 409);
  assert.equal((await call("POST", "/api/users/99999999-9999-9999-9999-999999999999/disable-2fa", { as: ADMIN })).status, 404);
});

/* ---------------- nothing secret ends up in the audit log ---------------- */

test("the audit log never contains passwords, secrets, codes or tokens from any of this", async () => {
  const { secret, backupCodes } = await turnOn();
  const { mfaToken } = await (await login("boss@acme-real.com")).json();
  await call("POST", "/api/auth/2fa/verify", { body: { mfaToken, code: "000000" } });
  await call("POST", "/api/auth/2fa/verify", { body: { mfaToken, code: backupCodes[0] } });
  await call("POST", "/api/auth/2fa/backup-codes", { as: ADMIN, body: { currentPassword: PASSWORD, code: codeAt(secret, 1) } });
  const reset = await call("POST", `/api/users/${HR}/reset-password`, { as: ADMIN });
  const temp = (await reset.json()).temporaryPassword;
  await call("POST", "/api/auth/password", { as: HR, body: { currentPassword: temp, newPassword: "Brand-new-pass-77" } });
  const dump = JSON.stringify(tables.audit_log);
  for (const secretText of [secret, PASSWORD, temp, "Brand-new-pass-77", mfaToken, ...backupCodes, ...backupCodes.map((c) => c.replace("-", ""))]) {
    assert.ok(!dump.includes(secretText), `audit log must not contain ${secretText.slice(0, 4)}…`);
  }
  for (const action of ["auth.2fa_enable", "auth.2fa_failed", "auth.2fa_backup_used", "auth.2fa_backup_regenerate", "user.reset_password", "auth.password_change"]) {
    assert.ok(tables.audit_log.some((e) => e.action === action), `${action} is recorded`);
  }
});

test("when migration 010 has not been run, sign-in still works and setup explains what to do", async () => {
  fake.restore();
  const hidden = tables.user_mfa;
  delete tables.user_mfa;
  const patched = installFakeSupabase(tables, { unique: { users: [["email"]], staff_accounts: [["user_id"]] }, missingTables: ["user_mfa"] });
  try {
    const res = await login("boss@acme-real.com");
    assert.ok(cookieOf(res).startsWith("token="));
    const me = await fetch(base + "/api/auth/me", { headers: { Cookie: cookieOf(res) } });
    assert.equal(me.status, 200);
    const setup = await call("POST", "/api/auth/2fa/setup", { as: ADMIN, body: { currentPassword: PASSWORD } });
    assert.equal(setup.status, 409);
    const body = await setup.json();
    assert.equal(body.code, "MIGRATION_REQUIRED");
    assert.match(body.message, /010_security\.sql/);
  } finally {
    patched.restore();
    tables.user_mfa = hidden;
    fake = installFakeSupabase(tables, { unique: { users: [["email"]], staff_accounts: [["user_id"]], user_mfa: [["user_id"]] } });
  }
});
