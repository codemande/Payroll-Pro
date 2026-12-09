// Creates (or repairs) the read-only demo EMPLOYEE account used by the "Try the employee portal" button.
//
//   npm run create-demo-employee
//
// - Email: DEMO_EMPLOYEE_EMAIL from server/.env, default demo.employee@payrollpro.example
// - It is linked to one demo employee (an @example.com employee that has locked payslips, chosen
//   automatically, or the one named by DEMO_EMPLOYEE_NUMBER). Run `npm run seed` first: it creates the employees and payslips.
// - The account has the "employee" role and is flagged read-only: the server refuses every change (leave requests, profile, password).
// - Its password is random, thrown away and never shown: the demo button signs in without a password.
// - Safe to run again. It refuses to touch an existing login that is not already this demo account, and it only ever links
//   to employees whose email ends in @example.com, so a real employee can never be exposed through the demo button.
// Needs migration 006_employee_portal.sql to have been run in Supabase first.
import "dotenv/config";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { supabase, rawSupabase, unwrap } from "../src/config/db.js";
import { runWithCompany } from "../src/config/companyContext.js";
import Company from "../src/models/Company.model.js";
import { ensureDemoNotifications } from "./demoNotifications.js";
import { DEMO_COMPANY_NAMES } from "./demoCompanies.js";

const email = (process.env.DEMO_EMPLOYEE_EMAIL || "demo.employee@payrollpro.example").trim().toLowerCase();
const wantedNumber = (process.env.DEMO_EMPLOYEE_NUMBER || "").trim();
const DEMO_DOMAIN = "@example.com";

// The demo employee belongs to ONE company: the first demo company, else the oldest company (an employee login is tied to one company).
let company = null;
for (const name of DEMO_COMPANY_NAMES) if (!company) company = await Company.findByName(name);
if (!company) {
  const oldest = unwrap(await rawSupabase.from("companies").select("id").order("created_at").limit(1))[0];
  company = oldest ? await Company.findById(oldest.id) : null;
}
if (!company) {
  console.error("There is no company yet. Run the migrations and `npm run seed` first.");
  process.exit(1);
}

const fail = (msg) => {
  console.error(msg);
  process.exit(1);
};
const needsMigration = (error) =>
  ["42P01", "PGRST205"].includes(error?.code) || /roles_role_check|violates check|employee_accounts/i.test(error?.message || "");
const migrationHint = "The database is not ready for the employee portal yet. Run supabase/migrations/006_employee_portal.sql in the Supabase SQL editor, then run this again.";

const check = async (promise) => {
  const res = await promise;
  if (res.error) fail(needsMigration(res.error) ? migrationHint : `Database error: ${res.error.message}`);
  return res.data;
};

await runWithCompany(company.id, async () => {
  // ---- which employee ----
  const pickEmployee = async () => {
    if (wantedNumber) {
      const e = await check(supabase.from("employees").select("id, employee_number, first_name, last_name, email, is_active").eq("employee_number", wantedNumber).maybeSingle());
      if (!e) fail(`No employee has the number ${wantedNumber}.`);
      return e;
    }
    const locked = await check(supabase.from("payroll_runs").select("id").eq("status", "locked"));
    if (!locked.length) fail("There are no locked payroll runs, so there would be no payslips to show. Run `npm run seed` first.");
    const lines = await check(supabase.from("payroll_run_lines").select("employee_id").in("run_id", locked.map((r) => r.id)));
    const counts = new Map();
    for (const l of lines) if (l.employee_id) counts.set(l.employee_id, (counts.get(l.employee_id) || 0) + 1);
    const emps = await check(
      supabase.from("employees").select("id, employee_number, first_name, last_name, email, is_active, position:positions(*)").ilike("email", `%${DEMO_DOMAIN}`).eq("is_active", true)
    );
    // a typical staff member (not the CEO), with the most payslips
    const ranked = emps.filter((e) => counts.has(e.id) && !/^chief/i.test(e.position?.title || "")).sort((a, b) => counts.get(b.id) - counts.get(a.id) || a.employee_number.localeCompare(b.employee_number, undefined, { numeric: true }));
    if (!ranked.length) fail("No demo employee has a locked payslip yet. Run `npm run seed` (or `npm run seed -- --reset`) first.");
    return ranked[0];
  };

  const employee = await pickEmployee();
  if (!String(employee.email || "").toLowerCase().endsWith(DEMO_DOMAIN)) {
    fail(`${employee.employee_number} is not a demo employee (its email does not end in ${DEMO_DOMAIN}). The demo button must never open a real person's payslips.`);
  }

  // ---- the login ----
  const existing = await check(supabase.from("users").select("id").eq("email", email).maybeSingle());
  let userId = existing?.id;
  if (userId) {
    const roles = (await check(rawSupabase.from("roles").select("role").eq("user_id", userId))).map((r) => r.role);
    const acct = await check(supabase.from("employee_accounts").select("id, is_demo, employee_id").eq("user_id", userId).maybeSingle());
    if (roles.includes("admin") || roles.includes("viewer") || (acct && !acct.is_demo) || (!acct && roles.length > 0)) {
      fail(`${email} already exists and is not the employee demo account. Refusing to touch it. Pick another DEMO_EMPLOYEE_EMAIL.`);
    }
  } else {
    const passwordHash = await bcrypt.hash(crypto.randomBytes(32).toString("hex"), 10); // random, never shown, never used
    userId = (await check(supabase.from("users").insert({ email, password_hash: passwordHash }).select("id").single())).id;
    await check(supabase.from("profiles").insert({ user_id: userId, full_name: `${employee.first_name} ${employee.last_name}`.trim() || "Demo Employee" }).select());
  }

  if (!(await check(rawSupabase.from("roles").select("id").eq("user_id", userId).eq("role", "employee"))).length) {
    await check(rawSupabase.from("roles").insert({ user_id: userId, role: "employee", company_id: company.id, is_active: true }).select());
  }

  // the employee must not already belong to another login
  const taken = await check(supabase.from("employee_accounts").select("user_id").eq("employee_id", employee.id).maybeSingle());
  if (taken && taken.user_id !== userId) {
    fail(`${employee.employee_number} already has a different portal login. Remove it first or choose another DEMO_EMPLOYEE_NUMBER.`);
  }
  const mine = await check(supabase.from("employee_accounts").select("id").eq("user_id", userId).maybeSingle());
  const row = { employee_id: employee.id, is_demo: true, is_active: true, must_change_password: false };
  if (mine) await check(supabase.from("employee_accounts").update(row).eq("id", mine.id).select());
  else await check(supabase.from("employee_accounts").insert({ user_id: userId, ...row }).select());

  const addedNotifications = await ensureDemoNotifications(userId, "employee"); // a few example notifications for the bell (migration 011)
  console.log(`Employee demo account ready: ${email} (read-only), showing ${employee.first_name} ${employee.last_name} (${employee.employee_number}).${addedNotifications ? ` Added ${addedNotifications} example notifications.` : ""}`);

}, company);
