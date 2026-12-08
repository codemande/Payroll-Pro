import test, { beforeEach, afterEach, after } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { rateLimitConfig, rateLimitEnabled, resetRateLimits, loginLimiter, apiLimiter, mfaManageLimiter } from "./rateLimit.js";

const savedEnv = { NODE_ENV: process.env.NODE_ENV, RATE_LIMIT_ENABLED: process.env.RATE_LIMIT_ENABLED };
const savedConfig = JSON.parse(JSON.stringify(rateLimitConfig));
const restoreEnv = () => {
  for (const [k, v] of Object.entries(savedEnv)) (v === undefined ? delete process.env[k] : (process.env[k] = v));
};
beforeEach(() => {
  restoreEnv();
  resetRateLimits();
});
afterEach(() => {
  restoreEnv();
  for (const [k, v] of Object.entries(savedConfig)) Object.assign(rateLimitConfig[k], v);
  resetRateLimits();
});

/* ---------- when limits are on ---------- */

test("limits are on by default and off when NODE_ENV is test", () => {
  delete process.env.RATE_LIMIT_ENABLED;
  process.env.NODE_ENV = "production";
  assert.equal(rateLimitEnabled(), true);
  process.env.NODE_ENV = "development";
  assert.equal(rateLimitEnabled(), true);
  process.env.NODE_ENV = "test";
  assert.equal(rateLimitEnabled(), false);
});

test("RATE_LIMIT_ENABLED overrides NODE_ENV in both directions, whatever the case or spacing", () => {
  process.env.NODE_ENV = "test";
  for (const on of ["true", "TRUE", " 1 "]) {
    process.env.RATE_LIMIT_ENABLED = on;
    assert.equal(rateLimitEnabled(), true, on);
  }
  process.env.NODE_ENV = "production";
  for (const off of ["false", "FALSE", " 0 "]) {
    process.env.RATE_LIMIT_ENABLED = off;
    assert.equal(rateLimitEnabled(), false, off);
  }
  process.env.RATE_LIMIT_ENABLED = "";
  assert.equal(rateLimitEnabled(), true, "empty falls back to the NODE_ENV rule");
  process.env.RATE_LIMIT_ENABLED = "maybe";
  assert.equal(rateLimitEnabled(), true, "unrecognised text does not switch protection off");
});

test("every limit has a positive window and maximum, and the sensitive ones are stricter than the general one", () => {
  for (const [name, c] of Object.entries(rateLimitConfig)) {
    assert.ok(c.windowMs > 0 && c.max > 0 && c.what, name);
  }
  for (const name of ["login", "loginAccount", "password", "mfaVerify", "register"]) {
    assert.ok(rateLimitConfig[name].max < rateLimitConfig.api.max, `${name} should be stricter than the whole-API limit`);
  }
});

/* ---------- behaviour, with a tiny app ---------- */

const serve = async (...middleware) => {
  const app = express();
  app.use(express.json());
  app.post("/try", ...middleware, (req, res) => res.status(req.query.fail ? 400 : 200).json({ ok: !req.query.fail }));
  app.get("/ping", ...middleware, (req, res) => res.json({ ok: true }));
  const server = await new Promise((resolve) => { const s = app.listen(0, "127.0.0.1", () => resolve(s)); });
  return { base: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
};
const post = (base, query = "", body = {}) => fetch(`${base}/try${query}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

test("failed sign-ins count, and the attempt after the limit gets a 429 with a wait time", async () => {
  process.env.RATE_LIMIT_ENABLED = "true";
  rateLimitConfig.login.max = 3;
  const s = await serve(loginLimiter);
  try {
    for (let i = 0; i < 3; i++) assert.equal((await post(s.base, "?fail=1")).status, 400);
    const blocked = await post(s.base, "?fail=1");
    assert.equal(blocked.status, 429);
    const body = await blocked.json();
    assert.equal(body.code, "RATE_LIMITED");
    assert.ok(body.retryAfterSeconds > 0 && body.retryAfterSeconds <= 15 * 60);
    assert.match(body.message, /Too many failed sign-in attempts\. Please wait \d+ (minutes?|seconds?) and try again\./);
    assert.equal(Number(blocked.headers.get("retry-after")), body.retryAfterSeconds);
  } finally {
    s.close();
  }
});

test("successful sign-ins are not counted against the limit", async () => {
  process.env.RATE_LIMIT_ENABLED = "true";
  rateLimitConfig.login.max = 2;
  const s = await serve(loginLimiter);
  try {
    for (let i = 0; i < 10; i++) assert.equal((await post(s.base)).status, 200, `success ${i}`);
    assert.equal((await post(s.base, "?fail=1")).status, 400);
  } finally {
    s.close();
  }
});

test("resetting the counters lets a blocked visitor in again", async () => {
  process.env.RATE_LIMIT_ENABLED = "true";
  rateLimitConfig.login.max = 1;
  const s = await serve(loginLimiter);
  try {
    await post(s.base, "?fail=1");
    assert.equal((await post(s.base, "?fail=1")).status, 429);
    resetRateLimits();
    assert.equal((await post(s.base, "?fail=1")).status, 400);
  } finally {
    s.close();
  }
});

test("with limits switched off nothing is ever blocked", async () => {
  process.env.RATE_LIMIT_ENABLED = "false";
  rateLimitConfig.login.max = 1;
  const s = await serve(loginLimiter);
  try {
    for (let i = 0; i < 6; i++) assert.equal((await post(s.base, "?fail=1")).status, 400);
  } finally {
    s.close();
  }
});

test("the whole-API limit counts every request, including successful ones", async () => {
  process.env.RATE_LIMIT_ENABLED = "true";
  rateLimitConfig.api.max = 4;
  const s = await serve(apiLimiter);
  try {
    for (let i = 0; i < 4; i++) assert.equal((await fetch(`${s.base}/ping`)).status, 200);
    const blocked = await fetch(`${s.base}/ping`);
    assert.equal(blocked.status, 429);
    assert.match((await blocked.json()).message, /You are sending requests too quickly/);
  } finally {
    s.close();
  }
});

test("per-user limits count each signed-in person separately (never one shared bucket)", async () => {
  process.env.RATE_LIMIT_ENABLED = "true";
  rateLimitConfig.mfaManage.max = 2;
  const app = express();
  app.use((req, res, next) => ((req.user = { id: req.headers["x-user"] }), next()));
  app.get("/x", mfaManageLimiter, (req, res) => res.json({ ok: true }));
  const server = await new Promise((resolve) => { const s = app.listen(0, "127.0.0.1", () => resolve(s)); });
  const url = `http://127.0.0.1:${server.address().port}/x`;
  try {
    const as = (u) => fetch(url, { headers: { "x-user": u } }).then((r) => r.status);
    assert.deepEqual([await as("a"), await as("a"), await as("a")], [200, 200, 429]);
    assert.equal(await as("b"), 200, "another person is unaffected");
  } finally {
    server.close();
  }
});

after(() => restoreEnv());
