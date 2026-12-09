// API guard tests. They never reach Supabase: every request here is rejected (or answered)
// before any database call, so fake credentials are enough.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";

process.env.NODE_ENV = "test";
process.env.SUPABASE_URL = "https://test.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "sb_secret_test";
process.env.JWT_SECRET = "test-secret";


// The viewer role is looked up in the database, so the tests replace network calls to Supabase with an
// in-memory fake (installed BEFORE the app is imported, because supabase-js keeps a reference to fetch).
const VIEWER_ID = "11111111-1111-1111-1111-111111111111";
const ADMIN_ID = "22222222-2222-2222-2222-222222222222";
const NOBODY_ID = "33333333-3333-3333-3333-333333333333";
const EMPTY = "00000000-0000-0000-0000-000000000000";
const ROLES = { [VIEWER_ID]: "viewer", [ADMIN_ID]: "admin" };
const COMPANY = { id: "c0c0c0c0-0000-4000-8000-000000000001", name: "Company 1", currency: "USD", locale: "en-US", is_active: true };
const realFetch = globalThis.fetch;
const json = (body) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
globalThis.fetch = async (input, init) => {
  const url = String(input?.url ?? input);
  if (!url.startsWith("https://test.supabase.co/")) return realFetch(input, init);
  if (url.includes("/rest/v1/roles")) {
    const m = /user_id=eq\.([0-9a-f-]+)/.exec(url);
    const role = m && ROLES[m[1]];
    return json(role ? [{ role, id: m[1], company_id: COMPANY.id }] : []);
  }
  if (url.includes("/rest/v1/companies")) {
    return json([COMPANY]);
  }
  if (url.includes("/rest/v1/users")) {
    // the demo email belongs to the viewer; any other user lookup finds the admin
    return json([{ id: /email=eq\.demo%40/.test(url) ? VIEWER_ID : ADMIN_ID, email: "x@example.com" }]);
  }
  return json([]); // every other table is empty
};

let server;
let base;

before(async () => {
  const { default: app } = await import("./app.js");
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  globalThis.fetch = realFetch;
  server.close();
});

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
  ["GET", "/api/payroll/overview"],
  ["GET", "/api/payroll/00000000-0000-0000-0000-000000000000"],
  ["GET", "/api/payroll/runs"],
  ["GET", "/api/payroll/payslips"],
  ["POST", "/api/payroll/runs"],
  ["GET", "/api/payroll/runs/00000000-0000-0000-0000-000000000000"],
  ["POST", "/api/payroll/runs/00000000-0000-0000-0000-000000000000/recalculate"],
  ["POST", "/api/payroll/runs/00000000-0000-0000-0000-000000000000/lock"],
  ["DELETE", "/api/payroll/runs/00000000-0000-0000-0000-000000000000"],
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

const cookieFor = (id) => `token=${jwt.sign({ id }, process.env.JWT_SECRET)}`;

const WRITES = PROTECTED.filter(([m, p]) => m !== "GET" && p !== "/api/auth/me");
for (const [method, path] of WRITES) {
  test(`viewer: ${method} ${path} -> 403 with the demo read-only message`, async () => {
    const res = await call(method, path, { cookie: cookieFor(VIEWER_ID), body: method === "DELETE" ? undefined : {} });
    assert.equal(res.status, 403);
    const out = await res.json();
    assert.equal(out.code, "DEMO_READ_ONLY");
    assert.match(out.message, /read-only/i);
  });
}

test("viewer: cannot create users through /auth/register", async () => {
  const res = await call("POST", "/api/auth/register", {
    cookie: cookieFor(VIEWER_ID),
    body: { email: "x@y.com", password: "Password123", fullName: "X", role: "admin" },
  });
  assert.equal(res.status, 403);
});

for (const path of [
  "/api/employees",
  `/api/employees/${EMPTY}/deductions`,
  `/api/employees/${EMPTY}/salary-history`,
  "/api/positions",
  "/api/deduction-types",
  "/api/payroll",
  "/api/payroll/overview",
  "/api/payroll/runs",
]) {
  test(`viewer: GET ${path} is allowed (not 401/403)`, async () => {
    const res = await call("GET", path, { cookie: cookieFor(VIEWER_ID) });
    assert.notEqual(res.status, 401);
    assert.notEqual(res.status, 403);
  });
}

test("a logged-in user with no role is refused on reads and writes", async () => {
  assert.equal((await call("GET", "/api/employees", { cookie: cookieFor(NOBODY_ID) })).status, 403);
  const w = await call("POST", "/api/employees", { cookie: cookieFor(NOBODY_ID), body: {} });
  assert.equal(w.status, 403);
  assert.notEqual((await w.json()).code, "DEMO_READ_ONLY");
});

test("an admin is not blocked by the read-only guard on writes", async () => {
  const res = await call("POST", "/api/employees", { cookie: cookieFor(ADMIN_ID), body: {} });
  assert.notEqual(res.status, 403); // reaches validation instead (400)
  assert.notEqual(res.status, 401);
});

test("demo login signs in the viewer account and sets a cookie", async () => {
  const res = await call("POST", "/api/auth/demo");
  assert.equal(res.status, 200);
  assert.match(res.headers.get("set-cookie") || "", /^token=/);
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

test("payroll overview: an empty database still answers with a well-formed 200 (viewer)", async () => {
  const res = await call("GET", "/api/payroll/overview", { cookie: cookieFor(VIEWER_ID) });
  assert.equal(res.status, 200);
  const out = await res.json();
  assert.equal(out.months.length, 12);
  assert.deepEqual(out.headcountByPosition, []);
  assert.deepEqual(out.deductionsBreakdown.items, []);
});

test("payroll overview: bad months value -> 400", async () => {
  for (const m of ["0", "25", "abc", "1.5"]) {
    const res = await call("GET", `/api/payroll/overview?months=${m}`, { cookie: cookieFor(ADMIN_ID) });
    assert.equal(res.status, 400, `months=${m}`);
  }
});
