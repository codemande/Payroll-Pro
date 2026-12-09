import { createClient } from "@supabase/supabase-js";
import { COMPANY_TABLES, currentCompanyId } from "./companyContext.js";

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
// Use `rawSupabase` only for the few queries that must look across companies on purpose (which companies does this
// login belong to?). Everything else goes through `supabase` below.
export const rawSupabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

// ---------- company scoping, in ONE place ----------
// `supabase.from(table)` is the only door the models use. For a company table (see config/companyContext.js) it
//   - refuses to run when no company is current (a bug becomes an error, never a data leak),
//   - adds `company_id = <current>` to every select, update and delete,
//   - stamps `company_id = <current>` on every insert and upsert, and never lets an update change company_id.
// A controller or model therefore cannot read or write another company's rows, even by mistake.
export class NoCompanyError extends Error {
  constructor(table) {
    super(`No company is selected, so the "${table}" table cannot be used.`);
    this.code = "NO_COMPANY";
  }
}

const stamp = (rows, companyId) => (Array.isArray(rows) ? rows.map((r) => ({ ...r, company_id: companyId })) : { ...rows, company_id: companyId });
const unstamp = (values) => {
  const { company_id: _ignored, ...rest } = values ?? {};
  return rest;
};

const scopedTable = (table, companyId) => {
  const qb = rawSupabase.from(table);
  return {
    select: (...args) => qb.select(...args).eq("company_id", companyId),
    insert: (rows, options) => qb.insert(stamp(rows, companyId), options),
    upsert: (rows, options) => qb.upsert(stamp(rows, companyId), options),
    update: (values, options) => qb.update(unstamp(values), options).eq("company_id", companyId),
    delete: (options) => qb.delete(options).eq("company_id", companyId),
  };
};

export const supabase = {
  from(table) {
    if (!COMPANY_TABLES.has(table)) return rawSupabase.from(table);
    const companyId = currentCompanyId();
    if (!companyId) throw new NoCompanyError(table);
    return scopedTable(table, companyId);
  },
};

// A row may only point at rows of its OWN company (an employee's position, a deduction's employee, ...). The database
// enforces it too (migration 012 trigger); this check gives a clear 400 instead of a database error. `what` is for the message.
export const assertOwned = async (table, id, what = "That record") => {
  if (id === null || id === undefined) return;
  const rows = unwrap(await supabase.from(table).select("id").eq("id", id).limit(1));
  if (!rows.length) {
    const error = new Error(`${what} does not exist in this company.`);
    error.code = "23503";
    error.expose = true; // safe to show to the user
    throw error;
  }
};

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
  const { error } = await rawSupabase.from("companies").select("id").limit(1);
  if (error) {
    console.error("Supabase connection failed:", error.message);
    if (/permission denied/i.test(error.message)) {
      console.error("The key is service_role but the tables lack grants. Run supabase/migrations/002_grants.sql in the Supabase SQL editor.");
    } else {
      console.error("Did you run the migrations in supabase/migrations (001 to 012) in the Supabase SQL editor?");
    }
    process.exit(1);
  }
  console.log("Supabase Connected");
};

export default connectDB;
