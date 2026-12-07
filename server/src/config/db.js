import { createClient } from "@supabase/supabase-js";

const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error(
    "Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY. Copy server/.env.example to server/.env and fill them in."
  );
  process.exit(1);
}

// Make sure the key is the SERVER key (service_role / secret), not the public anon/publishable one.
const detectKeyRole = (key) => {
  if (key.startsWith("sb_secret_")) return "service_role";
  if (key.startsWith("sb_publishable_")) return "anon";
  try {
    const payload = JSON.parse(Buffer.from(key.split(".")[1], "base64url").toString());
    return payload.role || "unknown";
  } catch {
    return "unknown";
  }
};

const keyRole = detectKeyRole(SUPABASE_SERVICE_ROLE_KEY);
if (keyRole !== "service_role") {
  console.error(
    `SUPABASE_SERVICE_ROLE_KEY looks like a "${keyRole}" key, not the service_role/secret key.\n` +
      "Use Supabase Dashboard -> Project Settings -> API Keys -> the secret key (starts with sb_secret_) or the legacy service_role key (click Reveal)."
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

// Supabase returns at most 1000 rows per request; this reads every page.
// build() must return a fresh query with a stable order.
export const fetchAll = async (build, pageSize = 1000) => {
  const rows = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await build().range(from, from + pageSize - 1);
    if (error) throw error;
    rows.push(...data);
    if (data.length < pageSize) return rows;
  }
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
    if (/permission denied/i.test(error.message)) {
      console.error("The key is service_role but the tables lack grants. Run supabase/migrations/002_grants.sql in the Supabase SQL editor.");
    } else {
      console.error("Did you run supabase/migrations/001_init_schema.sql in the Supabase SQL editor?");
    }
    process.exit(1);
  }
  console.log("Supabase Connected");
};

export default connectDB;
