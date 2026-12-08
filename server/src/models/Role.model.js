import { supabase, unwrap } from "../config/db.js";

const Role = {
  async create({ userId, role = "admin" }) {
    return unwrap(await supabase.from("roles").insert({ user_id: userId, role }).select().single());
  },

  async findByUser(userId) {
    const data = unwrap(await supabase.from("roles").select("role").eq("user_id", userId).limit(1));
    return data[0] ? { role: data[0].role } : null;
  },

  // "admin", "viewer" (read-only demo) or null. If a user somehow has several, admin wins.
  async roleOf(userId) {
    const data = unwrap(await supabase.from("roles").select("role").eq("user_id", userId));
    const roles = data.map((r) => r.role);
    return roles.includes("admin") ? "admin" : roles.includes("viewer") ? "viewer" : null;
  },

  async isAdmin(userId) {
    const data = unwrap(
      await supabase.from("roles").select("id").eq("user_id", userId).eq("role", "admin").limit(1)
    );
    return data.length > 0;
  },
};

export default Role;
