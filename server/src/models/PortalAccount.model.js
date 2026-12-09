import { supabase, unwrap, isUuid } from "../config/db.js";

export const toAccount = (r) =>
  r && {
    id: r.id,
    userId: r.user_id,
    employeeId: r.employee_id,
    isActive: r.is_active,
    mustChangePassword: r.must_change_password,
    isDemo: r.is_demo,
    passwordChangedAt: r.password_changed_at,
    lastLoginAt: r.last_login_at,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };

const PortalAccount = {
  async findByUser(userId) {
    if (!isUuid(userId)) return null;
    return toAccount(unwrap(await supabase.from("employee_accounts").select("*").eq("user_id", userId).maybeSingle()));
  },

  async findByEmployee(employeeId) {
    if (!isUuid(employeeId)) return null;
    return toAccount(unwrap(await supabase.from("employee_accounts").select("*").eq("employee_id", employeeId).maybeSingle()));
  },

  // Every working (active, not the demo) employee login: the people who are told "your payslip is ready"
  async listActive() {
    const rows = unwrap(await supabase.from("employee_accounts").select("*").eq("is_active", true));
    return rows.filter((r) => !r.is_demo).map(toAccount);
  },

  // Map of employeeId -> account for many employees at once
  async byEmployees(employeeIds) {
    const ids = [...new Set(employeeIds.filter(isUuid))];
    const out = new Map();
    for (let i = 0; i < ids.length; i += 100) {
      for (const r of unwrap(await supabase.from("employee_accounts").select("*").in("employee_id", ids.slice(i, i + 100)))) out.set(r.employee_id, toAccount(r));
    }
    return out;
  },

  async create({ userId, employeeId, mustChangePassword = true, isDemo = false }) {
    return toAccount(
      unwrap(
        await supabase
          .from("employee_accounts")
          .insert({ user_id: userId, employee_id: employeeId, is_active: true, must_change_password: mustChangePassword, is_demo: isDemo })
          .select()
          .single()
      )
    );
  },

  async update(id, patch) {
    const row = {};
    if (patch.isActive !== undefined) row.is_active = Boolean(patch.isActive);
    if (patch.mustChangePassword !== undefined) row.must_change_password = Boolean(patch.mustChangePassword);
    if (patch.passwordChangedAt !== undefined) row.password_changed_at = patch.passwordChangedAt;
    if (patch.lastLoginAt !== undefined) row.last_login_at = patch.lastLoginAt;
    return toAccount(unwrap(await supabase.from("employee_accounts").update(row).eq("id", id).select().maybeSingle()));
  },

  // Deletes the login (users row). The account, role and profile rows go with it (ON DELETE CASCADE).
  async removeUser(userId) {
    unwrap(await supabase.from("users").delete().eq("id", userId));
  },

  // Called when employees are deleted: their logins must not outlive them.
  async removeForEmployees(employeeIds) {
    const ids = employeeIds.filter(isUuid);
    if (!ids.length) return;
    const rows = unwrap(await supabase.from("employee_accounts").select("user_id").in("employee_id", ids));
    if (rows.length) unwrap(await supabase.from("users").delete().in("id", rows.map((r) => r.user_id)));
  },
};

export default PortalAccount;
