// Rate limiting. Strict limits on everything that can be used to guess a password or a code, a gentler one on the whole API.
//
//   RATE_LIMIT_ENABLED=false   turns every limit off (default: on, except when NODE_ENV=test)
//   TRUST_PROXY                how many proxies sit in front of the server (Render: 1, the default in production)
//
// Counters live in this process's memory (fine for one Render instance; they reset when the server restarts). The
// per-account two-factor lockout is stored in the database, so it holds across restarts and several instances.
import rateLimit, { ipKeyGenerator } from "express-rate-limit";

const MINUTE = 60 * 1000;

// The numbers: tests (and anyone tuning) can change them at run time.
export const rateLimitConfig = {
  api: { windowMs: MINUTE, max: 300, what: "requests" },
  login: { windowMs: 15 * MINUTE, max: 10, what: "failed sign-in attempts" },
  loginAccount: { windowMs: 60 * MINUTE, max: 20, what: "failed sign-in attempts for this account" },
  demo: { windowMs: 60 * MINUTE, max: 30, what: "demo sign-ins" },
  register: { windowMs: 60 * MINUTE, max: 10, what: "sign-up attempts" },
  password: { windowMs: 15 * MINUTE, max: 10, what: "failed password changes" },
  mfaVerify: { windowMs: 15 * MINUTE, max: 10, what: "failed verification code attempts" },
  mfaManage: { windowMs: 15 * MINUTE, max: 20, what: "two-factor changes" },
  adminSensitive: { windowMs: 15 * MINUTE, max: 30, what: "account changes" },
  employeeImport: { windowMs: 15 * MINUTE, max: 30, what: "employee import requests" },
  emailSend: { windowMs: 15 * MINUTE, max: 30, what: "email send requests" },
};

export const rateLimitEnabled = () => {
  const v = (process.env.RATE_LIMIT_ENABLED ?? "").trim().toLowerCase();
  if (v === "false" || v === "0") return false;
  if (v === "true" || v === "1") return true;
  return process.env.NODE_ENV !== "test";
};

// Own tiny store so tests can wipe every counter (resetRateLimits).
const stores = new Set();
class Store {
  constructor() {
    this.hits = new Map();
    stores.add(this);
  }
  init(options) {
    this.windowMs = options.windowMs;
  }
  async increment(key) {
    const now = Date.now();
    let e = this.hits.get(key);
    if (!e || e.resetTime <= now) {
      e = { totalHits: 0, resetTime: new Date(now + this.windowMs) };
      this.hits.set(key, e);
      if (this.hits.size > 20000) for (const [k, v] of this.hits) if (v.resetTime <= now) this.hits.delete(k);
    }
    e.totalHits += 1;
    return { totalHits: e.totalHits, resetTime: e.resetTime };
  }
  async decrement(key) {
    const e = this.hits.get(key);
    if (e && e.totalHits > 0) e.totalHits -= 1;
  }
  async resetKey(key) {
    this.hits.delete(key);
  }
  async resetAll() {
    this.hits.clear();
  }
}
export const resetRateLimits = () => stores.forEach((s) => s.hits.clear());

const waitText = (seconds) => {
  const m = Math.ceil(seconds / 60);
  return seconds <= 90 ? `${Math.max(1, Math.ceil(seconds))} seconds` : m === 1 ? "1 minute" : `${m} minutes`;
};

// The 429 answer: { message, code: "RATE_LIMITED", retryAfterSeconds } plus a Retry-After header.
const tooMany = (kind, lead) => (req, res) => {
  const reset = req.rateLimit?.resetTime ? new Date(req.rateLimit.resetTime).getTime() : Date.now() + rateLimitConfig[kind].windowMs;
  const retryAfterSeconds = Math.max(1, Math.ceil((reset - Date.now()) / 1000));
  res.set("Retry-After", String(retryAfterSeconds));
  res.status(429).json({ message: `${lead} Please wait ${waitText(retryAfterSeconds)} and try again.`, code: "RATE_LIMITED", retryAfterSeconds });
};

const ipKey = (req) => ipKeyGenerator(req.ip || "unknown");
const userKey = (req) => (req.user?.id ? `u:${req.user.id}` : `ip:${ipKey(req)}`);
const emailKey = (req) => `e:${String(req.body?.email ?? "").trim().toLowerCase().slice(0, 254) || ipKey(req)}`;

const make = (kind, lead, { key = ipKey, failuresOnly = false } = {}) =>
  rateLimit({
    windowMs: rateLimitConfig[kind].windowMs, // fixed at start; tests change `max`, which is read per request
    limit: () => rateLimitConfig[kind].max,
    keyGenerator: key,
    store: new Store(),
    standardHeaders: "draft-7",
    legacyHeaders: false,
    skip: () => !rateLimitEnabled(),
    skipSuccessfulRequests: failuresOnly,
    handler: tooMany(kind, lead),
    validate: { xForwardedForHeader: false, trustProxy: false, ip: false }, // we configure `trust proxy` ourselves
  });

export const apiLimiter = make("api", "You are sending requests too quickly.");
export const loginLimiter = make("login", "Too many failed sign-in attempts.", { failuresOnly: true });
export const loginAccountLimiter = make("loginAccount", "Too many failed sign-in attempts for this account.", { key: emailKey, failuresOnly: true });
export const demoLimiter = make("demo", "Too many demo sign-ins from your network.");
export const registerLimiter = make("register", "Too many sign-up attempts.");
export const passwordLimiter = make("password", "Too many failed password changes.", { key: userKey, failuresOnly: true });
export const mfaVerifyLimiter = make("mfaVerify", "Too many incorrect verification codes.", { failuresOnly: true });
export const mfaManageLimiter = make("mfaManage", "Too many two-factor changes.", { key: userKey });
export const adminSensitiveLimiter = make("adminSensitive", "Too many account changes in a short time.", { key: userKey });
// Employee import: previews and imports each read every employee, and an import can write up to 1000 rows
export const employeeImportLimiter = make("employeeImport", "Too many import requests.", { key: userKey });
// Starting payslip emails, retrying them and sending test emails: each can queue up to hundreds of emails
export const emailSendLimiter = make("emailSend", "Too many email requests.", { key: userKey });
