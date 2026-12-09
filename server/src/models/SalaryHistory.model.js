import { supabase, unwrap, isUuid, fetchAll, assertOwned } from "../config/db.js";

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
    await assertOwned("employees", employeeId, "That employee");
    return toSalaryHistory(
      unwrap(await supabase.from("salary_history").insert({ employee_id: employeeId, ...toRow(body) }).select().single())
    );
  },

  // Every record for every employee (used by the dashboard overview)
  async findAll() {
    const rows = await fetchAll(() => supabase.from("salary_history").select("*").order("created_at").order("id"));
    return rows.map(toSalaryHistory);
  },

  async findByEmployee(employeeId) {
    return unwrap(
      await supabase.from("salary_history").select("*").eq("employee_id", employeeId).order("effective_date", { ascending: false })
    ).map(toSalaryHistory);
  },

  // employeeId scopes the update so a record can only be changed via its own employee's URL
  async update(id, employeeId, body) {
    if (!isUuid(id) || !isUuid(employeeId)) return null;
    const row = toRow(body);
    if (Object.keys(row).length === 0) {
      return toSalaryHistory(
        unwrap(await supabase.from("salary_history").select("*").eq("id", id).eq("employee_id", employeeId).maybeSingle())
      );
    }
    return toSalaryHistory(
      unwrap(
        await supabase
          .from("salary_history")
          .update(row)
          .eq("id", id)
          .eq("employee_id", employeeId)
          .select()
          .maybeSingle()
      )
    );
  },
};

export default SalaryHistory;
