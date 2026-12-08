import { supabase, unwrap } from "../config/db.js";
import StaffAccount from "./StaffAccount.model.js";
import { STAFF_ROLES } from "../utils/permissions.js";

const RANK = ["admin", "hr", "viewer", "employee"];
const best = (roles) => RANK.find((r) => roles.includes(r)) ?? null;

const Role = {
  async create({ userId, role = "admin" }) {
    return unwrap(await supabase.from("roles").insert({ user_id: userId, role }).select().single());
  },

  async findByUser(userId) {
    const data = unwrap(await supabase.from("roles").select("role").eq("user_id", userId).limit(1));
    return data[0] ? { role: data[0].role } : null;
  },

  // "admin", "hr", "viewer" (read-only demo), "employee" (self-service portal) or null.
  // If a user somehow has several, the most powerful wins (admin, then hr, viewer, employee).
  async roleOf(userId) {
    const data = unwrap(await supabase.from("roles").select("role").eq("user_id", userId));
    return best(data.map((r) => r.role));
  },

  // Role plus the state of a staff login: { role, active, mustChangePassword }.
  // A deactivated login keeps its role but active is false, so every guard can refuse it with a clear message.
  async accessOf(userId) {
    const role = await this.roleOf(userId);
    if (!STAFF_ROLES.includes(role)) return { role, active: true, mustChangePassword: false };
    const staff = await StaffAccount.findByUser(userId);
    return { role, active: staff ? staff.isActive : true, mustChangePassword: staff ? staff.mustChangePassword : false };
  },

  // Changes the staff role of a login (creates the row if the user has none). Employee roles are never touched.
  async setStaffRole(userId, role) {
    const data = unwrap(await supabase.from("roles").select("id,role").eq("user_id", userId).in("role", STAFF_ROLES));
    if (data.length) unwrap(await supabase.from("roles").update({ role }).eq("user_id", userId).in("role", STAFF_ROLES));
    else unwrap(await supabase.from("roles").insert({ user_id: userId, role }));
  },

  async isAdmin(userId) {
    const data = unwrap(
      await supabase.from("roles").select("id").eq("user_id", userId).eq("role", "admin").limit(1)
    );
    return data.length > 0;
  },
};

export default Role;
