// The API the browser tests talk to: the REAL Express app from server/src, with the in-memory fake Supabase from
// server/src/testSupport standing in for the database. No Supabase project, keys or network are involved.
//
//   node harness/api.mjs            (Playwright starts this for you, see playwright.config.js)
//
// Extra endpoints for the tests only (they do not exist in the real server):
//   POST /__e2e/reset                 put the database back to the starting data in seed.mjs
//   POST /__e2e/lock-run  {period, lock?, company?}  as the admin (company: "sakura" = Sakura Foods, in yen), run payroll for that month and lock it (lock: false leaves a draft)
//   POST /__e2e/set-employee-email {employeeNumber, email}  change an employee's address (e.g. to x@fail.example, which the fake sender always rejects)
//   GET  /__e2e/health                for Playwright to know the server is up
import http from "node:http";

const PORT = Number(process.env.E2E_API_PORT || 4010);
const CLIENT = process.env.E2E_CLIENT_URL || "http://127.0.0.1:4173";

// Must be set before the server code is imported (it reads them when it loads)
Object.assign(process.env, {
  NODE_ENV: "development", // not "test", so the server behaves as it does on a developer machine (cookies, logging)
  SUPABASE_URL: "https://test.supabase.co", // the fake database answers for this exact address
  SUPABASE_SERVICE_ROLE_KEY: "sb_secret_e2e",
  JWT_SECRET: "e2e-only-secret-not-used-anywhere-else",
  MFA_ENCRYPTION_KEY: "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff",
  CLIENT_URL: CLIENT,
  PORT: String(PORT),
  RATE_LIMIT_ENABLED: "false", // tests sign in many times from one address; limits are covered by the server unit tests
  DEMO_USER_EMAIL: "demo@payrollpro.example",
  MAIL_PROVIDER: "fake", // payslip emails are recorded, never sent
  MAIL_RETRY_DELAYS_MS: "0,0", // retries are due at once, so a test does not wait minutes
});

const { installFakeSupabase } = await import("../../server/src/testSupport/fakeSupabase.js");
const { seedTables, UNIQUE, ACCOUNTS, PASSWORD, SAKURA } = await import("./seed.mjs");

const tables = {};
const reset = () => {
  for (const k of Object.keys(tables)) delete tables[k];
  Object.assign(tables, seedTables());
};
reset();
installFakeSupabase(tables, { unique: UNIQUE });

const { default: app } = await import("../../server/src/app.js");
const { resetRateLimits } = await import("../../server/src/utils/rateLimit.js");
const { resetAuditThrottle } = await import("../../server/src/utils/audit.js");

const json = (res, status, body) => {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
};
const readBody = async (req) => {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  return raw ? JSON.parse(raw) : {};
};

const base = `http://127.0.0.1:${PORT}`;
const asAdmin = async (who = ACCOUNTS.admin) => {
  const res = await fetch(`${base}/api/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: who.email, password: PASSWORD }) });
  return res.headers.get("set-cookie").split(";")[0];
};

const server = http.createServer(async (req, res) => {
  if (!req.url.startsWith("/__e2e/")) return app(req, res);
  try {
    if (req.url === "/__e2e/health") return json(res, 200, { ok: true });
    if (req.method === "POST" && req.url === "/__e2e/reset") {
      reset();
      resetRateLimits();
      resetAuditThrottle();
      return json(res, 200, { ok: true });
    }
    if (req.method === "POST" && req.url === "/__e2e/lock-run") {
      const { period, lock = true, company } = await readBody(req);
      // company: "sakura" runs payroll for Sakura Foods (yen) as its own administrator; the default is Company 1
      const cookie = await asAdmin(company === "sakura" ? ACCOUNTS.sakura : ACCOUNTS.admin);
      const headers = { "Content-Type": "application/json", Cookie: cookie, ...(company === "sakura" ? { "X-Company-Id": SAKURA.id } : {}) };
      const created = await fetch(`${base}/api/payroll/runs`, { method: "POST", headers, body: JSON.stringify({ period }) });
      if (!created.ok) return json(res, 500, { step: "create", status: created.status, body: await created.json().catch(() => null) });
      const run = await created.json();
      if (!lock) return json(res, 200, { ok: true, id: run.id ?? run._id, period, status: "draft" });
      const locked = await fetch(`${base}/api/payroll/runs/${run.id ?? run._id}/lock`, { method: "POST", headers });
      if (!locked.ok) return json(res, 500, { step: "lock", status: locked.status, body: await locked.json().catch(() => null) });
      return json(res, 200, { ok: true, id: run.id ?? run._id, period });
    }
    if (req.method === "POST" && req.url === "/__e2e/set-employee-email") {
      const { employeeNumber, email } = await readBody(req);
      const row = tables.employees.find((e) => e.employee_number === employeeNumber);
      if (!row) return json(res, 404, { message: "no such employee" });
      row.email = email;
      return json(res, 200, { ok: true });
    }
    return json(res, 404, { message: "unknown e2e endpoint" });
  } catch (error) {
    return json(res, 500, { message: String(error?.message || error) });
  }
});

server.listen(PORT, "127.0.0.1", () => console.log(`E2E API (fake database) on ${base}`));
