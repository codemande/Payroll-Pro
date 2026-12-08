import { supabase, unwrap } from "../config/db.js";

export const toEntry = (r) =>
  r && {
    id: r.id,
    createdAt: r.created_at,
    actorId: r.actor_id ?? null,
    actorEmail: r.actor_email ?? null,
    actorRole: r.actor_role ?? null,
    action: r.action,
    entityType: r.entity_type,
    entityId: r.entity_id ?? null,
    entityLabel: r.entity_label ?? null,
    employeeId: r.employee_id ?? null,
    summary: r.summary,
    changes: r.changes ?? null,
    metadata: r.metadata ?? null,
  };

const toRow = (e) => ({
  ...(e.createdAt ? { created_at: e.createdAt } : {}),
  actor_id: e.actorId ?? null,
  actor_email: e.actorEmail ?? null,
  actor_role: e.actorRole ?? null,
  action: e.action,
  entity_type: e.entityType,
  entity_id: e.entityId ?? null,
  entity_label: e.entityLabel ?? null,
  employee_id: e.employeeId ?? null,
  summary: e.summary,
  changes: e.changes ?? null,
  metadata: e.metadata ?? null,
});

// Characters that would break a PostgREST filter value inside .or(...) are removed from search text.
const cleanSearch = (s) => String(s).replace(/[,()*%\\"]/g, " ").trim();

// The audit log has ONLY these operations: add entries and read them. There is deliberately no update or remove
// (the database refuses them too, see migration 008).
const AuditLog = {
  async create(entry) {
    unwrap(await supabase.from("audit_log").insert(toRow(entry)));
  },

  async createMany(entries) {
    if (!entries.length) return;
    for (let i = 0; i < entries.length; i += 200) {
      unwrap(await supabase.from("audit_log").insert(entries.slice(i, i + 200).map(toRow)));
    }
  },

  // Filtered, newest first (or oldest first with ascending), in the database (the log grows forever, so it is never loaded whole).
  // filters: { q, actor, action, entityType, employeeId, from: "YYYY-MM-DD", to: "YYYY-MM-DD" } (UTC days, inclusive)
  // Returns { items, total }.
  async search(filters = {}, { page = 1, pageSize = 20, ascending = false } = {}) {
    let query = supabase.from("audit_log").select("*", { count: "exact" });
    if (filters.employeeId) query = query.eq("employee_id", filters.employeeId);
    if (filters.action) query = query.in("action", [].concat(filters.action));
    if (filters.entityType) query = query.eq("entity_type", filters.entityType);
    if (filters.actor) query = query.ilike("actor_email", `*${cleanSearch(filters.actor)}*`);
    if (filters.from) query = query.gte("created_at", `${filters.from}T00:00:00.000Z`);
    if (filters.to) {
      const next = new Date(`${filters.to}T00:00:00.000Z`);
      next.setUTCDate(next.getUTCDate() + 1);
      query = query.lt("created_at", next.toISOString());
    }
    const q = cleanSearch(filters.q ?? "");
    if (q) query = query.or(`summary.ilike.*${q}*,entity_label.ilike.*${q}*,actor_email.ilike.*${q}*`);
    const from = (page - 1) * pageSize;
    const { data, error, count } = await query
      .order("created_at", { ascending })
      .order("id", { ascending })
      .range(from, from + pageSize - 1);
    if (error) throw error;
    return { items: data.map(toEntry), total: count ?? data.length };
  },

  // Every entry matching the filters (CSV export), newest first, read in pages of 1000 up to `max`.
  async searchAll(filters = {}, max = 5000, ascending = false) {
    const items = [];
    for (let page = 1; items.length < max; page++) {
      const { items: batch, total } = await this.search(filters, { page, pageSize: 1000, ascending });
      items.push(...batch);
      if (batch.length < 1000 || items.length >= total) break;
    }
    return items.slice(0, max);
  },

  // The people who appear in the log (for the "person" filter), most recent first.
  async actors(limit = 1000) {
    const rows = unwrap(await supabase.from("audit_log").select("actor_email, actor_role").not("actor_email", "is", null).order("created_at", { ascending: false }).limit(limit));
    const seen = new Map();
    for (const r of rows) if (r.actor_email && !seen.has(r.actor_email)) seen.set(r.actor_email, r.actor_role ?? null);
    return [...seen].map(([email, role]) => ({ email, role }));
  },

  async hasSeed(email) {
    return unwrap(await supabase.from("audit_log").select("id").eq("actor_email", email).limit(1)).length > 0;
  },
};

export default AuditLog;
