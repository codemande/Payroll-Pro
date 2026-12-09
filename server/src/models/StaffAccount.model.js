import { supabase, unwrap, isUuid } from "../config/db.js";
import { STAFF_ROLES } from "../utils/permissions.js";

export const toStaff = (r) =>
  r && {
    id: r.id,
    userId: r.user_id,
    isActive: r.is_active !== false,
    mustChangePassword: Boolean(r.must_change_password),
    invitedBy: r.invited_by ?? null,
    invitedByEmail: r.invited_by_email ?? null,
    passwordChangedAt: r.password_changed_at ?? null,
    lastLoginAt: r.last_login_at ?? null,
    deactivatedAt: r.deactivated_at ?? null,
    createdAt: r.created_at,
  };

// If migration 009 has not been run, the table does not exist. Treat that as "no staff accounts" so the app keeps
// working for the logins that exist (everyone counts as active).
const missingTable = (error) => /staff_accounts|PGRST205|42P01|does not exist|schema cache/i.test(`${error?.code} ${error?.message}`);

const StaffAccount = {
  async findByUser(userId) {
    if (!isUuid(userId)) return null;
    try {
      return toStaff(unwrap(await supabase.from("staff_accounts").select("*").eq("user_id", userId).maybeSingle()));
    } catch (error) {
      if (missingTable(error)) return null;
      throw error;
    }
  },

  async create({ userId, mustChangePassword = false, invitedBy = null, invitedByEmail = null }) {
    return toStaff(
      unwrap(
        await supabase
          .from("staff_accounts")
          .insert({ user_id: userId, is_active: true, must_change_password: mustChangePassword, invited_by: invitedBy, invited_by_email: invitedByEmail })
          .select()
          .single()
      )
    );
  },

  // Updates (or creates, for logins made before migration 009) the row for a user.
  async upsert(userId, patch) {
    const row = {};
    if (patch.isActive !== undefined) {
      row.is_active = Boolean(patch.isActive);
      row.deactivated_at = patch.isActive ? null : new Date().toISOString();
    }
    if (patch.mustChangePassword !== undefined) row.must_change_password = Boolean(patch.mustChangePassword);
    if (patch.passwordChangedAt !== undefined) row.password_changed_at = patch.passwordChangedAt;
    if (patch.lastLoginAt !== undefined) row.last_login_at = patch.lastLoginAt;
    const existing = await this.findByUser(userId);
    if (existing) return toStaff(unwrap(await supabase.from("staff_accounts").update(row).eq("user_id", userId).select().maybeSingle()));
    return toStaff(unwrap(await supabase.from("staff_accounts").insert({ user_id: userId, is_active: true, must_change_password: false, ...row }).select().single()));
  },

  // Every staff login (admin / hr / viewer) with its email, name and status, oldest first.
  async list() {
    // The staff of the CURRENT company: the roles table is the membership table (scoped by config/db.js).
    const roleRows = unwrap(await supabase.from("roles").select("user_id,role,is_active").in("role", STAFF_ROLES));
    const best = new Map();
    const memberActive = new Map();
    const rank = { admin: 0, hr: 1, viewer: 2 };
    for (const r of roleRows) {
      if (!best.has(r.user_id) || rank[r.role] < rank[best.get(r.user_id)]) {
        best.set(r.user_id, r.role);
        memberActive.set(r.user_id, r.is_active !== false);
      }
    }
    const ids = [...best.keys()];
    if (!ids.length) return [];
    const inList = `(${ids.join(",")})`;
    const users = unwrap(await supabase.from("users").select("id,email,created_at").filter("id", "in", inList));
    const profiles = unwrap(await supabase.from("profiles").select("user_id,full_name").filter("user_id", "in", inList));
    let accounts = [];
    try {
      accounts = unwrap(await supabase.from("staff_accounts").select("*").filter("user_id", "in", inList));
    } catch (error) {
      if (!missingTable(error)) throw error;
    }
    return users
      .map((u) => {
        const acct = toStaff(accounts.find((a) => a.user_id === u.id));
        return {
          id: u.id,
          email: u.email,
          fullName: profiles.find((p) => p.user_id === u.id)?.full_name ?? null,
          role: best.get(u.id),
          isActive: memberActive.get(u.id) !== false && (acct ? acct.isActive : true),
          mustChangePassword: acct ? acct.mustChangePassword : false,
          invitedByEmail: acct?.invitedByEmail ?? null,
          lastLoginAt: acct?.lastLoginAt ?? null,
          createdAt: u.created_at,
        };
      })
      .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)) || a.email.localeCompare(b.email));
  },

  // Active administrators (an admin with no staff row counts as active).
  async countActiveAdmins() {
    return (await this.list()).filter((u) => u.role === "admin" && u.isActive).length;
  },
};

export default StaffAccount;
