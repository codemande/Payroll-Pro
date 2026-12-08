import { supabase, unwrap, isUuid } from "../config/db.js";

const toUser = (r) =>
  r && {
    _id: r.id,
    id: r.id,
    email: r.email,
    passwordHash: r.password_hash,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };

// Public shape (never includes the password hash)
export const publicUser = (u) => u && { _id: u._id, id: u.id, email: u.email, createdAt: u.createdAt, updatedAt: u.updatedAt };

const User = {
  async findByEmail(email) {
    const data = unwrap(
      await supabase.from("users").select("*").eq("email", String(email).trim().toLowerCase()).maybeSingle()
    );
    return toUser(data);
  },

  async findById(id) {
    if (!isUuid(id)) return null;
    return toUser(unwrap(await supabase.from("users").select("*").eq("id", id).maybeSingle()));
  },

  async create({ email, passwordHash }) {
    return toUser(
      unwrap(
        await supabase
          .from("users")
          .insert({ email: String(email).trim().toLowerCase(), password_hash: passwordHash })
          .select()
          .single()
      )
    );
  },

  async setPassword(id, passwordHash) {
    unwrap(await supabase.from("users").update({ password_hash: passwordHash }).eq("id", id));
  },

  async remove(id) {
    unwrap(await supabase.from("users").delete().eq("id", id));
  },

  async hasAny() {
    const data = unwrap(await supabase.from("users").select("id").limit(1));
    return data.length > 0;
  },
};

export default User;
