import { supabase, unwrap, isUuid } from "../config/db.js";

export const DEFAULT_PREFS = { emailNotifications: true, emailPayslips: true };
const toPrefs = (r) => ({ emailNotifications: r?.email_notifications !== false, emailPayslips: r?.email_payslips !== false });

// No row = everything on (the default). Rows exist only for logins that changed a setting.
const NotificationPrefs = {
  async get(userId) {
    if (!isUuid(userId)) return { ...DEFAULT_PREFS };
    return toPrefs(unwrap(await supabase.from("notification_preferences").select("*").eq("user_id", userId).maybeSingle()));
  },

  // Map of userId -> prefs for many logins (missing = defaults)
  async getMany(userIds) {
    const ids = [...new Set(userIds.filter(isUuid))];
    const out = new Map(ids.map((id) => [id, { ...DEFAULT_PREFS }]));
    for (let i = 0; i < ids.length; i += 100) {
      const rows = unwrap(await supabase.from("notification_preferences").select("*").in("user_id", ids.slice(i, i + 100)));
      for (const r of rows) out.set(r.user_id, toPrefs(r));
    }
    return out;
  },

  async set(userId, patch) {
    const row = { user_id: userId };
    if (patch.emailNotifications !== undefined) row.email_notifications = Boolean(patch.emailNotifications);
    if (patch.emailPayslips !== undefined) row.email_payslips = Boolean(patch.emailPayslips);
    const current = await this.get(userId);
    const merged = { user_id: userId, email_notifications: current.emailNotifications, email_payslips: current.emailPayslips, ...row };
    unwrap(await supabase.from("notification_preferences").upsert(merged, { onConflict: "user_id" }));
    return toPrefs(merged);
  },
};

export default NotificationPrefs;
