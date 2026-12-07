import { createClient } from "@supabase/supabase-js";

const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error(
    "Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY. Copy server/.env.example to server/.env and fill them in."
  );
  process.exit(1);
}

// Server-side client using the service-role key (bypasses RLS). Never expose this to the browser.
export const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

// Throws the Supabase error (if any), otherwise returns data.
export const unwrap = ({ data, error }) => {
  if (error) throw error;
  return data;
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v) => typeof v === "string" && UUID_RE.test(v);

// Picks only allowed keys from an object (stops clients writing arbitrary columns).
export const pick = (obj = {}, keys) =>
  Object.fromEntries(keys.filter((k) => obj[k] !== undefined).map((k) => [k, obj[k]]));

const connectDB = async () => {
  const { error } = await supabase.from("positions").select("id").limit(1);
  if (error) {
    console.error("Supabase connection failed:", error.message);
    console.error("Did you run supabase/migrations/001_init_schema.sql in the Supabase SQL editor?");
    process.exit(1);
  }
  console.log("Supabase Connected");
};

export default connectDB;
