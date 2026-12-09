import { supabase, unwrap, isUuid } from "../config/db.js";
import { currencyDecimals } from "../utils/currency.js";

export const toCompany = (r) =>
  r && {
    id: r.id,
    name: r.name,
    legalName: r.legal_name ?? null,
    country: r.country ?? null,
    currency: r.currency,
    locale: r.locale || "en-US",
    decimals: currencyDecimals(r.currency),
    address: r.address ?? null,
    isActive: r.is_active !== false,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };

const toRow = (b = {}) => {
  const row = {};
  if (b.name !== undefined) row.name = b.name;
  if (b.legalName !== undefined) row.legal_name = b.legalName;
  if (b.country !== undefined) row.country = b.country;
  if (b.currency !== undefined) row.currency = b.currency;
  if (b.locale !== undefined) row.locale = b.locale;
  if (b.address !== undefined) row.address = b.address;
  if (b.isActive !== undefined) row.is_active = Boolean(b.isActive);
  return row;
};

// The shared "companies" table. It is not scoped (a company is the scope itself); who may see or change which company
// is decided by the membership checks in middleware/company.js and the company routes.
const Company = {
  async findById(id) {
    if (!isUuid(id)) return null;
    return toCompany(unwrap(await supabase.from("companies").select("*").eq("id", id).maybeSingle()));
  },

  async findByIds(ids) {
    const list = [...new Set(ids.filter(isUuid))];
    if (!list.length) return [];
    return unwrap(await supabase.from("companies").select("*").in("id", list)).map(toCompany).sort((a, b) => a.name.localeCompare(b.name) || String(a.createdAt).localeCompare(String(b.createdAt)));
  },

  async findByName(name) {
    return toCompany(unwrap(await supabase.from("companies").select("*").eq("name", name).limit(1).maybeSingle()));
  },

  // Every company id (the mail worker walks through them)
  async allIds() {
    return unwrap(await supabase.from("companies").select("id").order("created_at")).map((r) => r.id);
  },

  async create(body) {
    return toCompany(unwrap(await supabase.from("companies").insert(toRow(body)).select().single()));
  },

  async update(id, body) {
    if (!isUuid(id)) return null;
    const row = toRow(body);
    if (!Object.keys(row).length) return this.findById(id);
    return toCompany(unwrap(await supabase.from("companies").update(row).eq("id", id).select().maybeSingle()));
  },
};

export default Company;
