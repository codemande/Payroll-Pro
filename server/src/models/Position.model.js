import { supabase, unwrap, pick, isUuid } from "../config/db.js";

export const toPosition = (r) =>
  r && {
    _id: r.id,
    id: r.id,
    title: r.title,
    department: r.department,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };

const Position = {
  async find() {
    return unwrap(await supabase.from("positions").select("*").order("created_at")).map(toPosition);
  },

  async create(body) {
    const { title, department } = pick(body, ["title", "department"]);
    const row = { title };
    if (department) row.department = department;
    return toPosition(unwrap(await supabase.from("positions").insert(row).select().single()));
  },

  async findById(id) {
    if (!isUuid(id)) return null;
    return toPosition(unwrap(await supabase.from("positions").select("*").eq("id", id).maybeSingle()));
  },

  async update(id, body) {
    if (!isUuid(id)) return null;
    const row = pick(body, ["title", "department"]);
    if (Object.keys(row).length === 0) return this.findById(id);
    return toPosition(unwrap(await supabase.from("positions").update(row).eq("id", id).select().maybeSingle()));
  },

  async countEmployees(id) {
    const { count, error } = await supabase
      .from("employees")
      .select("id", { count: "exact", head: true })
      .eq("position_id", id);
    if (error) throw error;
    return count || 0;
  },

  async remove(id) {
    unwrap(await supabase.from("positions").delete().eq("id", id));
  },
};

export default Position;
