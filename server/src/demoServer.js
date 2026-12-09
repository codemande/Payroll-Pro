// DEMO SERVER: the real Express API running on an in-memory FAKE database. For `docker compose up` and local try-outs only.
//
//   DEMO_FAKE_DATABASE=true node src/demoServer.js
//
// - No Supabase project, keys or .env file are used (this file never reads server/.env). Data lives in memory,
//   is filled with the same demo data as `npm run seed`, and is gone when the process stops. Every start begins fresh.
// - Production code never imports this file: src/server.js (what Render runs) does not, and a test checks that.
//   It also refuses to start unless DEMO_FAKE_DATABASE=true, with NODE_ENV=production, or on a hosting platform.
// - The fake database is the same one the API tests and the Playwright tests use (testSupport/fakeSupabase.js).
import http from "node:http";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { demoBlockedReason } from "./demo/guard.js";
import { withHealth } from "./health.js";

const blocked = demoBlockedReason();
if (blocked) {
  console.error(blocked);
  process.exit(1);
}

export const DEMO_PASSWORD = "Demo-Pass-123";
export const DEMO_ADMIN_EMAIL = "admin@payrollpro.example";
export const DEMO_HR_EMAIL = "hr@payrollpro.example";

// ---- environment for the app. Set BEFORE the app code is imported (it reads these when it loads). ----
const FAKE_SUPABASE_URL = "https://test.supabase.co"; // the fake database answers for exactly this address
Object.assign(process.env, {
  SUPABASE_URL: FAKE_SUPABASE_URL,
  SUPABASE_SERVICE_ROLE_KEY: "sb_secret_demo_not_a_real_key",
  // Fresh secrets on every start: sessions and 2FA setups die with the data, and nothing here is a real secret.
  JWT_SECRET: process.env.JWT_SECRET || crypto.randomBytes(32).toString("hex"),
  MFA_ENCRYPTION_KEY: crypto.randomBytes(32).toString("hex"),
  NODE_ENV: "development", // local http: cookies must not be Secure/SameSite=None (see authController)
  MAIL_PROVIDER: "fake", // demo mode never sends real email
  DEMO_USER_EMAIL: process.env.DEMO_USER_EMAIL || "demo@payrollpro.example",
  DEMO_EMPLOYEE_EMAIL: process.env.DEMO_EMPLOYEE_EMAIL || "demo.employee@payrollpro.example",
});
const PORT = Number(process.env.PORT || 8000);

const { installFakeSupabase } = await import("./testSupport/fakeSupabase.js");

// Same unique indexes the real database has (what the API tests assume)
const UNIQUE = {
  users: [["email"]],
  payroll_runs: [["company_id", "period"]],
  employees: [["company_id", "employee_number"]],
  positions: [["company_id", "title"]],
  staff_accounts: [["user_id"]],
  leave_types: [["company_id", "name"]],
  company_exchange_rates: [["company_id", "currency"]],
};
const tables = { companies: [] }; // start with no company: the seed creates the demo companies
installFakeSupabase(tables, { unique: UNIQUE });

// ---- demo data: run the real seed and demo-account scripts against the fake database, in this process ----
const quiet = async (fn) => {
  const log = console.log;
  console.log = () => {};
  try {
    return await fn();
  } finally {
    console.log = log;
  }
};
const runScript = async (file, args = []) => {
  process.argv = [process.argv[0], file, ...args];
  process.exitCode = undefined;
  await quiet(() => import(file));
  if (process.exitCode) throw new Error(`${file} failed (see the message above)`);
};

console.log("Demo mode: filling the in-memory database with demo data ...");
const started = Date.now();
await runScript("../scripts/seed.js", ["--yes", "--demo-email-log"]);

// Admin and HR logins with a known password (the viewer and employee demos sign in with the buttons on the login page)
const at = new Date().toISOString();
const hash = await bcrypt.hash(DEMO_PASSWORD, 10);
// The demo companies (made by the seed): the admin is an administrator in all of them, HR works in the first two.
const companyIds = tables.companies.map((c) => c.id);
const makeStaff = (email, fullName, role, inCompanies) => {
  const id = crypto.randomUUID();
  tables.users.push({ id, email, password_hash: hash, created_at: at, updated_at: at });
  for (const company_id of inCompanies) tables.roles.push({ id: crypto.randomUUID(), user_id: id, role, company_id, is_active: true, created_at: at });
  (tables.profiles ??= []).push({ id: crypto.randomUUID(), user_id: id, full_name: fullName });
  (tables.staff_accounts ??= []).push({ id: crypto.randomUUID(), user_id: id, is_active: true, must_change_password: false, invited_by_email: DEMO_ADMIN_EMAIL, last_login_at: null, created_at: at });
};
tables.users ??= [];
tables.roles ??= [];
makeStaff(DEMO_ADMIN_EMAIL, "Demo Admin", "admin", companyIds);
makeStaff(DEMO_HR_EMAIL, "Demo HR", "hr", companyIds.slice(0, 2));
{
  const { ensureDemoNotifications } = await import("../scripts/demoNotifications.js");
  const { runWithCompany } = await import("./config/companyContext.js");
  for (const u of tables.users.filter((x) => [DEMO_ADMIN_EMAIL, DEMO_HR_EMAIL].includes(x.email))) {
    for (const company of tables.companies.slice(0, 2)) await runWithCompany(company.id, () => ensureDemoNotifications(u.id, "staff"));
  }
}

await runScript("../scripts/create-demo-user.js");
await runScript("../scripts/create-demo-employee.js");
console.log(`Demo data ready in ${((Date.now() - started) / 1000).toFixed(1)}s: ${tables.companies.length} companies, ${tables.employees.length} employees, ${tables.payroll_runs.length} payroll runs, ${tables.leave_requests?.length ?? 0} leave requests.`);

// ---- start the API ----
const { default: app } = await import("./app.js");
const { startMailWorker } = await import("./mail/queue.js");
startMailWorker();
http.createServer(withHealth(app, "demo")).listen(PORT, "0.0.0.0", () => {
  console.log(`Demo API (fake in-memory database) listening on port ${PORT}`);
  console.log(`  admin  ${DEMO_ADMIN_EMAIL} / ${DEMO_PASSWORD}`);
  console.log(`  hr     ${DEMO_HR_EMAIL} / ${DEMO_PASSWORD}`);
  console.log("  viewer and employee: use the buttons on the login page. Data resets when this stops.");
});
