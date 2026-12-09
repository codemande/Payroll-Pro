import { supabase, rawSupabase, unwrap } from "../config/db.js";
import { currentCompanyId } from "../config/companyContext.js";
import StaffAccount from "./StaffAccount.model.js";
import { STAFF_ROLES } from "../utils/permissions.js";

// The "roles" table is the MEMBERSHIP table: one row = one login's role IN one company (company_id, user_id, role,
// is_active). A login can have rows in several companies, with a different role in each.
//
// Inside a request the company is the current one (set by middleware/company.js) and every query below is limited to
// it by config/db.js. Outside a company (signing in, the company list) the *Across functions use rawSupabase on purpose.
const RANK = ["admin", "hr", "viewer", "employee"];
const best = (roles) => RANK.find((r) => roles.includes(r)) ?? null;
const rankOf = (r) => RANK.indexOf(r.role);
const isActive = (r) => r.is_active !== false;

// The membership rows of a login that count: those of the current company, or all of them when no company is selected yet.
const rowsOf = async (userId) => {
  if (currentCompanyId()) return unwrap(await supabase.from("roles").select("*").eq("user_id", userId));
  return unwrap(await rawSupabase.from("roles").select("*").eq("user_id", userId));
};

const Role = {
  // companyId given: add the membership to that company (used when a company is created, outside its context).
  async create({ userId, role = "admin", companyId = null }) {
    if (companyId) return unwrap(await rawSupabase.from("roles").insert({ user_id: userId, role, company_id: companyId, is_active: true }).select().single());
    return unwrap(await supabase.from("roles").insert({ user_id: userId, role, is_active: true }).select().single());
  },

  async findByUser(userId) {
    const data = (await rowsOf(userId)).slice(0, 1);
    return data[0] ? { role: data[0].role } : null;
  },

  // Every company the login belongs to: [{ companyId, role, isActive }], oldest first. Deliberately across companies.
  async membershipsOf(userId) {
    const rows = unwrap(await rawSupabase.from("roles").select("*").eq("user_id", userId));
    rows.sort((a, b) => String(a.created_at ?? "").localeCompare(String(b.created_at ?? "")));
    const byCompany = new Map();
    for (const r of rows) {
      const cur = byCompany.get(r.company_id);
      if (!cur || rankOf(r) < rankOf(cur)) byCompany.set(r.company_id, r);
    }
    return [...byCompany.values()].map((r) => ({ companyId: r.company_id, role: r.role, isActive: isActive(r) }));
  },

  // "admin", "hr", "viewer" (read-only), "employee" (self-service portal) or null: the role in the CURRENT company,
  // or (before a company is chosen, at sign-in) the strongest role the login has anywhere. Active memberships win.
  async roleOf(userId) {
    const rows = await rowsOf(userId);
    const live = rows.filter(isActive);
    return best((live.length ? live : rows).map((r) => r.role));
  },

  // Role plus the state of a staff login: { role, active, mustChangePassword }.
  // active = the membership is active (in this company) and the login itself has not been switched off globally.
  async accessOf(userId) {
    const rows = await rowsOf(userId);
    const live = rows.filter(isActive);
    const role = best((live.length ? live : rows).map((r) => r.role));
    if (!STAFF_ROLES.includes(role)) return { role, active: live.length > 0 || rows.length === 0, mustChangePassword: false };
    const staff = await StaffAccount.findByUser(userId);
    return { role, active: live.length > 0 && (staff ? staff.isActive : true), mustChangePassword: staff ? staff.mustChangePassword : false };
  },

  // Changes the staff role of a login in the current company (adds the membership if there is none). Employee rows are never touched.
  async setStaffRole(userId, role) {
    const data = unwrap(await supabase.from("roles").select("id,role").eq("user_id", userId).in("role", STAFF_ROLES));
    if (data.length) unwrap(await supabase.from("roles").update({ role }).eq("user_id", userId).in("role", STAFF_ROLES));
    else unwrap(await supabase.from("roles").insert({ user_id: userId, role, is_active: true }));
  },

  // Deactivate / reactivate a login IN THE CURRENT COMPANY only
  async setActive(userId, active) {
    unwrap(await supabase.from("roles").update({ is_active: Boolean(active) }).eq("user_id", userId).in("role", STAFF_ROLES));
  },

  // Takes a login out of the current company (the login itself and its other companies stay)
  async removeMembership(userId) {
    unwrap(await supabase.from("roles").delete().eq("user_id", userId));
  },

  async isAdmin(userId) {
    const data = unwrap(await supabase.from("roles").select("id").eq("user_id", userId).eq("role", "admin").limit(1));
    return data.length > 0;
  },
};

export default Role;
