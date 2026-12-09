import { supabase, unwrap, fetchAll, assertOwned } from "../config/db.js";
import { toDeductionType } from "./DeductionType.model.js";

const SELECT = "*, deduction_type:deduction_types(*)";

const toEmployeeDeduction = (r) =>
  r && {
    _id: r.id,
    id: r.id,
    employee: r.employee_id,
    deductionType: r.deduction_type ? toDeductionType(r.deduction_type) : r.deduction_type_id,
    percentage: Number(r.percentage),
    startDate: r.start_date,
    endDate: r.end_date,
    isActive: r.is_active,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };

const EmployeeDeduction = {
  async create({ employeeId, deductionType, percentage, startDate, endDate }) {
    await assertOwned("employees", employeeId, "That employee");
    await assertOwned("deduction_types", deductionType, "That deduction type");
    const row = { employee_id: employeeId, deduction_type_id: deductionType, percentage: Number(percentage) };
    if (startDate) row.start_date = startDate;
    if (endDate) row.end_date = endDate;
    return toEmployeeDeduction(unwrap(await supabase.from("employee_deductions").insert(row).select(SELECT).single()));
  },

  // All active deductions for every employee (used by the payroll summary)
  async findAllActive() {
    const rows = await fetchAll(() =>
      supabase.from("employee_deductions").select(SELECT).eq("is_active", true).order("created_at").order("id")
    );
    return rows.map(toEmployeeDeduction);
  },

  async findByEmployee(employeeId, { activeOnly = false } = {}) {
    let q = supabase.from("employee_deductions").select(SELECT).eq("employee_id", employeeId).order("created_at");
    if (activeOnly) q = q.eq("is_active", true);
    return unwrap(await q).map(toEmployeeDeduction);
  },
};

export default EmployeeDeduction;
