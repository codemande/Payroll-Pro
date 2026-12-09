// Creates (or repairs) the read-only demo account used by the "Try the demo" button.
//
//   npm run create-demo-user
//
// - Email: DEMO_USER_EMAIL from server/.env, default demo@payrollpro.example
// - The account gets the "viewer" role only. The server blocks every create/update/delete for it.
// - It is a viewer in every demo company the seed script made (or, when there are none, in the oldest company), so the
//   company switcher shows them all.
// - Its password is random, thrown away and never shown: the demo button signs in without a password.
// - Safe to run again. It refuses to touch an existing account that is not already the demo viewer,
//   so your real admin account can never be changed by this script.
// Needs migration 003_viewer_role.sql to have been run in Supabase first.
import "dotenv/config";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { supabase, rawSupabase, unwrap } from "../src/config/db.js";
import { runWithCompany } from "../src/config/companyContext.js";
import Company from "../src/models/Company.model.js";
import { ensureDemoNotifications } from "./demoNotifications.js";
import { DEMO_COMPANY_NAMES } from "./demoCompanies.js";

const email = (process.env.DEMO_USER_EMAIL || "demo@payrollpro.example").trim().toLowerCase();

const existing = unwrap(await supabase.from("users").select("id").eq("email", email).maybeSingle());
let userId = existing?.id;

if (userId) {
  const roles = unwrap(await rawSupabase.from("roles").select("role").eq("user_id", userId)).map((r) => r.role);
  if (roles.includes("admin")) {
    console.error(`${email} is an admin account. Refusing to touch it. Pick another DEMO_USER_EMAIL.`);
    process.exit(1);
  }
  if (roles.length > 0 && !roles.includes("viewer")) {
    console.error(`${email} already exists with an unexpected role. Refusing to touch it.`);
    process.exit(1);
  }
} else {
  const passwordHash = await bcrypt.hash(crypto.randomBytes(32).toString("hex"), 10);
  const user = unwrap(await supabase.from("users").insert({ email, password_hash: passwordHash }).select("id").single());
  userId = user.id;
  unwrap(await supabase.from("profiles").insert({ user_id: userId, full_name: "Demo Visitor" }).select());
}

// which companies: the demo companies, else the oldest one
let companies = [];
for (const name of DEMO_COMPANY_NAMES) {
  const c = await Company.findByName(name);
  if (c) companies.push(c);
}
if (!companies.length) {
  const [first] = await Company.findByIds(await Company.allIds());
  const oldest = unwrap(await rawSupabase.from("companies").select("*").order("created_at").limit(1))[0];
  companies = oldest ? [await Company.findById(oldest.id)] : first ? [first] : [];
}
if (!companies.length) {
  console.error("There is no company yet. Run the migrations and `npm run seed` (or sign up the first administrator) first.");
  process.exit(1);
}

let added = 0;
for (const company of companies) {
  const has = unwrap(await rawSupabase.from("roles").select("id").eq("user_id", userId).eq("role", "viewer").eq("company_id", company.id)).length > 0;
  if (!has) {
    const { error } = await rawSupabase.from("roles").insert({ user_id: userId, role: "viewer", company_id: company.id, is_active: true });
    if (error) {
      console.error(
        /roles_role_check|violates check/i.test(error.message)
          ? "The database does not allow the viewer role yet. Run supabase/migrations/003_viewer_role.sql in the Supabase SQL editor, then run this again."
          : `Could not assign the viewer role: ${error.message}`
      );
      process.exit(1);
    }
  }
  added += await runWithCompany(company.id, () => ensureDemoNotifications(userId, "staff"), company); // a few example notifications for the bell (migration 011)
}
console.log(`Demo account ready: ${email} (read-only viewer in ${companies.map((c) => c.name).join(", ")}).${added ? ` Added ${added} example notifications.` : ""}`);
