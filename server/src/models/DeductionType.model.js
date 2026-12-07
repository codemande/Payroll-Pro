import { supabase, unwrap } from "../config/db.js";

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

const DeductionType = {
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
