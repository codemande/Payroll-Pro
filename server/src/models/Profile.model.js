import { supabase, unwrap } from "../config/db.js";

const toProfile = (r) =>
  r && { _id: r.id, id: r.id, user: r.user_id, fullName: r.full_name, createdAt: r.created_at, updatedAt: r.updated_at };

const Profile = {
  async create({ userId, fullName }) {
    return toProfile(
      unwrap(await supabase.from("profiles").insert({ user_id: userId, full_name: fullName }).select().single())
    );
  },

  async findByUser(userId) {
    return toProfile(unwrap(await supabase.from("profiles").select("*").eq("user_id", userId).maybeSingle()));
  },
};

export default Profile;
