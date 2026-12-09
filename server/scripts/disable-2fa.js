// Emergency way back in: turns two-factor sign-in off for one login, when nobody who is signed in (or no other
// administrator) can do it from the Users page. Run on your own machine with server/.env set up:
//
//   npm run disable-2fa -- someone@example.com
//
import "dotenv/config";

const email = (process.argv[2] || "").trim().toLowerCase();
if (!email) {
  console.error("Usage: npm run disable-2fa -- <email of the login>");
  process.exit(1);
}

const { supabase, unwrap } = await import("../src/config/db.js");
const user = unwrap(await supabase.from("users").select("id,email").eq("email", email).maybeSingle());
if (!user) {
  console.error(`No login with the email ${email}.`);
  process.exit(1);
}
const rows = unwrap(await supabase.from("user_mfa").delete().eq("user_id", user.id).select("id"));
console.log(rows.length ? `Two-factor sign-in is now OFF for ${email}. They can sign in with their password and set it up again.` : `${email} did not have two-factor sign-in turned on.`);

const { recordAudit } = await import("../src/utils/audit.js");
const { runWithCompany } = await import("../src/config/companyContext.js");
const { default: Role } = await import("../src/models/Role.model.js");
// written into the log of every company the login belongs to
for (const m of await Role.membershipsOf(user.id)) await runWithCompany(m.companyId, () => recordAudit(null, { action: "user.disable_2fa", entityType: "user", entityId: user.id, entityLabel: user.email, summary: `Two-factor sign-in turned off for ${user.email} from the server command line` }, { actor: { actorId: null, actorEmail: "server command line", actorRole: null } }));
process.exit(0);
