import { supabase, unwrap, isUuid, fetchAll } from "../config/db.js";

export const toDeductionType = (r) =>
  r && {
    _id: r.id,
    id: r.id,
    name: r.name,
    description: r.description,
    defaultPercentage: r.default_percentage,
    isActive: r.is_active,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };

const toRow = (b = {}) => {
  const row = {};
  if (b.name !== undefined) row.name = String(b.name).trim();
  if (b.description !== undefined) row.description = b.description;
  if (b.defaultPercentage !== undefined && b.defaultPercentage !== "") row.default_percentage = Number(b.defaultPercentage);
  if (b.isActive !== undefined) row.is_active = Boolean(b.isActive);
  return row;
};

const DeductionType = {
  async findById(id) {
    if (!isUuid(id)) return null;
    return toDeductionType(unwrap(await supabase.from("deduction_types").select("*").eq("id", id).maybeSingle()));
  },

  async update(id, body) {
    if (!isUuid(id)) return null;
    const row = toRow(body);
    if (Object.keys(row).length === 0) return this.findById(id);
    return toDeductionType(
      unwrap(await supabase.from("deduction_types").update(row).eq("id", id).select().maybeSingle())
    );
  },

  async countUsage(id) {
    const { count, error } = await supabase
      .from("employee_deductions")
      .select("id", { count: "exact", head: true })
      .eq("deduction_type_id", id);
    if (error) throw error;
    return count || 0;
  },

  async remove(id) {
    unwrap(await supabase.from("deduction_types").delete().eq("id", id));
  },

  // Map of deduction type id -> number of employee deductions that use it
  async usageCounts() {
    const rows = await fetchAll(() => supabase.from("employee_deductions").select("id, deduction_type_id").order("id"));
    const counts = new Map();
    for (const r of rows) counts.set(r.deduction_type_id, (counts.get(r.deduction_type_id) || 0) + 1);
    return counts;
  },

  async removeMany(ids) {
    unwrap(await supabase.from("deduction_types").delete().in("id", ids));
  },

  async find() {
    return unwrap(await supabase.from("deduction_types").select("*").order("created_at")).map(toDeductionType);
  },

  async create({ name, description, defaultPercentage }) {
    const row = { name, description };
    if (defaultPercentage !== undefined && defaultPercentage !== "") row.default_percentage = Number(defaultPercentage);
    return toDeductionType(unwrap(await supabase.from("deduction_types").insert(row).select().single()));
  },
};

export default DeductionType;
