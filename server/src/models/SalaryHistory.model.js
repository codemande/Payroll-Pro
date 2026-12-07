import { supabase, unwrap, isUuid } from "../config/db.js";

const toSalaryHistory = (r) =>
  r && {
    _id: r.id,
    id: r.id,
    employee: r.employee_id,
    previousSalary: r.previous_salary === null ? null : Number(r.previous_salary),
    newSalary: r.new_salary === null ? null : Number(r.new_salary),
    effectiveDate: r.effective_date,
    reason: r.reason,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };

const toRow = (b = {}) => {
  const row = {};
  if (b.previousSalary !== undefined && b.previousSalary !== "") row.previous_salary = Number(b.previousSalary);
  if (b.newSalary !== undefined && b.newSalary !== "") row.new_salary = Number(b.newSalary);
  if (b.effectiveDate) row.effective_date = b.effectiveDate;
  if (b.reason !== undefined) row.reason = b.reason;
  return row;
};

const SalaryHistory = {
  async create({ employeeId, ...body }) {
    return toSalaryHistory(
      unwrap(await supabase.from("salary_history").insert({ employee_id: employeeId, ...toRow(body) }).select().single())
    );
  },

  async findByEmployee(employeeId) {
    return unwrap(
      await supabase.from("salary_history").select("*").eq("employee_id", employeeId).order("effective_date", { ascending: false })
    ).map(toSalaryHistory);
  },

  async update(id, body) {
    if (!isUuid(id)) return null;
    return toSalaryHistory(
      unwrap(await supabase.from("salary_history").update(toRow(body)).eq("id", id).select().maybeSingle())
    );
  },
};

export default SalaryHistory;
