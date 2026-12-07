import { supabase, unwrap, pick } from "../config/db.js";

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
};

export default Position;
