// Creates (or repairs) the read-only demo account used by the "Try the demo" button.
//
//   npm run create-demo-user
//
// - Email: DEMO_USER_EMAIL from server/.env, default demo@payrollpro.example
// - The account gets the "viewer" role only. The server blocks every create/update/delete for it.
// - Its password is random, thrown away and never shown: the demo button signs in without a password.
// - Safe to run again. It refuses to touch an existing account that is not already the demo viewer,
//   so your real admin account can never be changed by this script.
// Needs migration 003_viewer_role.sql to have been run in Supabase first.
import "dotenv/config";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { supabase, unwrap } from "../src/config/db.js";
import { ensureDemoNotifications } from "./demoNotifications.js";

const email = (process.env.DEMO_USER_EMAIL || "demo@payrollpro.example").trim().toLowerCase();

const existing = unwrap(await supabase.from("users").select("id").eq("email", email).maybeSingle());
let userId = existing?.id;

if (userId) {
  const roles = unwrap(await supabase.from("roles").select("role").eq("user_id", userId)).map((r) => r.role);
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

const hasViewer = unwrap(await supabase.from("roles").select("id").eq("user_id", userId).eq("role", "viewer")).length > 0;
if (!hasViewer) {
  const { error } = await supabase.from("roles").insert({ user_id: userId, role: "viewer" });
  if (error) {
    console.error(
      /roles_role_check|violates check/i.test(error.message)
        ? "The database does not allow the viewer role yet. Run supabase/migrations/003_viewer_role.sql in the Supabase SQL editor, then run this again."
        : `Could not assign the viewer role: ${error.message}`
    );
    process.exit(1);
  }
}

const added = await ensureDemoNotifications(userId, "staff"); // a few example notifications for the bell (migration 011)
console.log(`Demo account ready: ${email} (read-only viewer).${added ? ` Added ${added} example notifications.` : ""}`);
