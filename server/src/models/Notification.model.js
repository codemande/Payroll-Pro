import { supabase, unwrap, isUuid } from "../config/db.js";

export const toNotification = (r) =>
  r && {
    id: r.id,
    userId: r.user_id,
    kind: r.kind,
    title: r.title,
    body: r.body ?? null,
    link: r.link ?? null,
    entityType: r.entity_type ?? null,
    entityId: r.entity_id ?? null,
    readAt: r.read_at ?? null,
    createdAt: r.created_at,
  };

const Notification = {
  // rows: [{ userId, kind, title, body, link, entityType, entityId }]
  async createMany(rows) {
    if (!rows.length) return [];
    const data = unwrap(
      await supabase
        .from("notifications")
        .insert(rows.map((r) => ({ user_id: r.userId, kind: r.kind, title: r.title, body: r.body ?? null, link: r.link ?? null, entity_type: r.entityType ?? null, entity_id: r.entityId ?? null, read_at: null })))
        .select()
    );
    return data.map(toNotification);
  },

  async findById(id) {
    if (!isUuid(id)) return null;
    return toNotification(unwrap(await supabase.from("notifications").select("*").eq("id", id).maybeSingle()));
  },

  // Newest first. Returns { items, total }.
  async listFor(userId, { unreadOnly = false, page = 1, pageSize = 20 } = {}) {
    let q = supabase.from("notifications").select("*", { count: "exact" }).eq("user_id", userId);
    if (unreadOnly) q = q.is("read_at", null);
    const from = (page - 1) * pageSize;
    const res = await q.order("created_at", { ascending: false }).order("id", { ascending: false }).range(from, from + pageSize - 1);
    if (res.error) throw res.error;
    return { items: res.data.map(toNotification), total: res.count ?? res.data.length };
  },

  async unreadCount(userId) {
    const res = await supabase.from("notifications").select("id", { count: "exact", head: true }).eq("user_id", userId).is("read_at", null);
    if (res.error) throw res.error;
    return res.count ?? 0;
  },

  // Only the owner's own notification can be marked. Returns the row, or null when it is not theirs / missing.
  async markRead(userId, id) {
    if (!isUuid(id)) return null;
    const existing = unwrap(await supabase.from("notifications").select("*").eq("id", id).eq("user_id", userId).maybeSingle());
    if (!existing) return null;
    if (existing.read_at) return toNotification(existing);
    return toNotification(unwrap(await supabase.from("notifications").update({ read_at: new Date().toISOString() }).eq("id", id).eq("user_id", userId).select().maybeSingle()));
  },

  async markAllRead(userId) {
    const rows = unwrap(await supabase.from("notifications").update({ read_at: new Date().toISOString() }).eq("user_id", userId).is("read_at", null).select("id"));
    return rows.length;
  },
};

export default Notification;
