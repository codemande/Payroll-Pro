import { supabase, unwrap, isUuid } from "../config/db.js";

const num = (v) => (v === null || v === undefined ? v : Number(v));

export const toRuleSet = (r) =>
  r && {
    _id: r.id,
    id: r.id,
    name: r.name,
    description: r.description ?? null,
    effectiveFrom: String(r.effective_from).slice(0, 10),
    isActive: r.is_active !== false,
    isExample: r.is_example === true,
    presetKey: r.preset_key ?? null,
    taxMethod: r.tax_method,
    flatRate: num(r.flat_rate ?? 0),
    annualAllowance: num(r.annual_allowance ?? 0),
    brackets: (r.brackets || []).map((b) => ({ from: Number(b.from), to: b.to == null ? null : Number(b.to), rate: Number(b.rate) })),
    contributions: (r.contributions || []).map((c) => ({
      name: c.name,
      type: c.type,
      employeeValue: Number(c.employeeValue ?? 0),
      employerValue: Number(c.employerValue ?? 0),
      baseCap: c.baseCap == null ? null : Number(c.baseCap),
      reducesTaxableIncome: !!c.reducesTaxableIncome,
    })),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };

const toRow = (v) => ({
  name: v.name,
  description: v.description ?? null,
  effective_from: v.effectiveFrom,
  is_active: v.isActive !== false,
  tax_method: v.taxMethod,
  flat_rate: v.flatRate ?? 0,
  annual_allowance: v.annualAllowance ?? 0,
  brackets: v.brackets ?? [],
  contributions: v.contributions ?? [],
});

const TaxRuleSet = {
  // Newest effective date first.
  // If migration 007 has not been run yet the table is missing: act as if there are no rule sets, so payroll keeps
  // working with each employee's own tax rate.
  async list() {
    try {
      const rows = unwrap(
        await supabase.from("tax_rule_sets").select("*").order("effective_from", { ascending: false }).order("created_at", { ascending: false })
      );
      return rows.map(toRuleSet);
    } catch (error) {
      if (error?.code === "42P01" || error?.code === "PGRST205" || error?.code === "PGRST200") return [];
      throw error;
    }
  },

  async findById(id) {
    if (!isUuid(id)) return null;
    return toRuleSet(unwrap(await supabase.from("tax_rule_sets").select("*").eq("id", id).maybeSingle()));
  },

  async create(value, { isExample = false, presetKey = null } = {}) {
    return toRuleSet(
      unwrap(await supabase.from("tax_rule_sets").insert({ ...toRow(value), is_example: isExample, preset_key: presetKey }).select().single())
    );
  },

  async update(id, value) {
    if (!isUuid(id)) return null;
    return toRuleSet(unwrap(await supabase.from("tax_rule_sets").update(toRow(value)).eq("id", id).select().maybeSingle()));
  },

  async remove(id) {
    if (!isUuid(id)) return false;
    return unwrap(await supabase.from("tax_rule_sets").delete().eq("id", id).select("id")).length > 0;
  },
};

export default TaxRuleSet;
