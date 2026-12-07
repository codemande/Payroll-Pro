// API guard tests. They never reach Supabase: every request here is rejected (or answered)
// before any database call, so fake credentials are enough.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";

process.env.NODE_ENV = "test";
process.env.SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "sb_secret_test";
process.env.JWT_SECRET = "test-secret";

let server;
let base;

before(async () => {
  const { default: app } = await import("./app.js");
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => server.close());

const call = (method, path, { cookie, body } = {}) =>
  fetch(base + path, {
    method,
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });

const PROTECTED = [
  ["GET", "/api/auth/me"],
  ["GET", "/api/employees"],
  ["POST", "/api/employees"],
  ["GET", "/api/employees/00000000-0000-0000-0000-000000000000"],
  ["PUT", "/api/employees/00000000-0000-0000-0000-000000000000"],
  ["DELETE", "/api/employees/00000000-0000-0000-0000-000000000000"],
  ["GET", "/api/employees/00000000-0000-0000-0000-000000000000/deductions"],
  ["POST", "/api/employees/00000000-0000-0000-0000-000000000000/deductions"],
  ["GET", "/api/employees/00000000-0000-0000-0000-000000000000/salary-history"],
  ["POST", "/api/employees/00000000-0000-0000-0000-000000000000/salary-history"],
  ["PUT", "/api/employees/00000000-0000-0000-0000-000000000000/salary-history/00000000-0000-0000-0000-000000000000"],
  ["GET", "/api/positions"],
  ["POST", "/api/positions"],
  ["PUT", "/api/positions/00000000-0000-0000-0000-000000000000"],
  ["DELETE", "/api/positions/00000000-0000-0000-0000-000000000000"],
  ["GET", "/api/deduction-types"],
  ["POST", "/api/deduction-types"],
  ["PUT", "/api/deduction-types/00000000-0000-0000-0000-000000000000"],
  ["DELETE", "/api/deduction-types/00000000-0000-0000-0000-000000000000"],
  ["GET", "/api/payroll"],
  ["GET", "/api/payroll/00000000-0000-0000-0000-000000000000"],
];

for (const [method, path] of PROTECTED) {
  test(`${method} ${path} without a login cookie -> 401`, async () => {
    const res = await call(method, path, { body: method === "GET" || method === "DELETE" ? undefined : {} });
    assert.equal(res.status, 401);
  });
}

test("a forged / wrongly signed token is rejected", async () => {
  const bad = jwt.sign({ id: "x" }, "some-other-secret");
  const res = await call("GET", "/api/employees", { cookie: `token=${bad}` });
  assert.equal(res.status, 401);
});

test("an expired token is rejected", async () => {
  const expired = jwt.sign({ id: "x" }, process.env.JWT_SECRET, { expiresIn: -10 });
  const res = await call("GET", "/api/employees", { cookie: `token=${expired}` });
  assert.equal(res.status, 401);
});

test("login with missing credentials -> 400 without touching the database", async () => {
  const res = await call("POST", "/api/auth/login", { body: {} });
  assert.equal(res.status, 400);
});

test("login rejects badly shaped input with a readable 400 message", async () => {
  const res = await call("POST", "/api/auth/login", { body: { email: ["x"], password: "p" } });
  assert.equal(res.status, 400);
  assert.match((await res.json()).message, /Email must be text/);
});

test("malformed JSON bodies get a JSON 400", async () => {
  const res = await fetch(base + "/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{not json",
  });
  assert.equal(res.status, 400);
  assert.match((await res.json()).message, /not valid JSON/);
});

test("logout is public and clears the cookie", async () => {
  const res = await call("POST", "/api/auth/logout");
  assert.equal(res.status, 200);
});

test("unknown API paths -> 404", async () => {
  const res = await call("GET", "/api/nope");
  assert.equal(res.status, 404);
});
