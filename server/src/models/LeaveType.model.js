import { supabase, unwrap, isUuid } from "../config/db.js";

export const toLeaveType = (r) =>
  r && {
    _id: r.id,
    id: r.id,
    name: r.name,
    isPaid: r.is_paid,
    defaultDays: r.default_days === null || r.default_days === undefined ? null : Number(r.default_days),
    isActive: r.is_active,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };

const toRow = (b = {}) => {
  const row = {};
  if (b.name !== undefined) row.name = String(b.name).trim();
  if (b.isPaid !== undefined) row.is_paid = Boolean(b.isPaid);
  if (b.defaultDays !== undefined) row.default_days = b.defaultDays === null ? null : Number(b.defaultDays);
  if (b.isActive !== undefined) row.is_active = Boolean(b.isActive);
  return row;
};

const LeaveType = {
  async find() {
    return unwrap(await supabase.from("leave_types").select("*").order("created_at").order("id")).map(toLeaveType);
  },

  async findById(id) {
    if (!isUuid(id)) return null;
    return toLeaveType(unwrap(await supabase.from("leave_types").select("*").eq("id", id).maybeSingle()));
  },

  async create(body) {
    return toLeaveType(unwrap(await supabase.from("leave_types").insert(toRow(body)).select().single()));
  },

  async update(id, body) {
    if (!isUuid(id)) return null;
    const row = toRow(body);
    if (Object.keys(row).length === 0) return this.findById(id);
    return toLeaveType(unwrap(await supabase.from("leave_types").update(row).eq("id", id).select().maybeSingle()));
  },

  async countUsage(id) {
    return unwrap(await supabase.from("leave_requests").select("id").eq("leave_type_id", id)).length;
  },

  async remove(id) {
    if (!isUuid(id)) return;
    unwrap(await supabase.from("leave_types").delete().eq("id", id));
  },
};

export default LeaveType;
