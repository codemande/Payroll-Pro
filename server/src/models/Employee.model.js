import { supabase, unwrap, isUuid, fetchAll, assertOwned } from "../config/db.js";
import { toPosition } from "./Position.model.js";
import PortalAccount from "./PortalAccount.model.js";

const SELECT = "*, position:positions(*)";

const toEmployee = (r) =>
  r && {
    _id: r.id,
    id: r.id,
    employeeNumber: r.employee_number,
    firstName: r.first_name,
    lastName: r.last_name,
    email: r.email,
    phone: r.phone,
    position: toPosition(r.position),
    hireDate: r.hire_date,
    isActive: r.is_active,
    baseSalary: Number(r.base_salary),
    taxRate: Number(r.tax_rate),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };

// Only these client fields may be written. Maps API names -> DB columns.
const toRow = (b = {}) => {
  const row = {};
  const map = {
    employeeNumber: "employee_number",
    firstName: "first_name",
    lastName: "last_name",
    email: "email",
    phone: "phone",
    hireDate: "hire_date",
    isActive: "is_active",
  };
  for (const [k, col] of Object.entries(map)) if (b[k] !== undefined && b[k] !== "") row[col] = b[k];
  // an empty email / phone means "clear it"
  for (const [k, col] of [["email", "email"], ["phone", "phone"]]) if (b[k] === "" || b[k] === null) row[col] = null;
  if (b.position !== undefined) {
    const p = b.position && typeof b.position === "object" ? b.position._id || b.position.id : b.position;
    row.position_id = p ? p : null;
  }
  if (b.baseSalary !== undefined && b.baseSalary !== "") row.base_salary = Number(b.baseSalary);
  if (b.taxRate !== undefined && b.taxRate !== "") row.tax_rate = Number(b.taxRate);
  return row;
};

const Employee = {
  async find() {
    const rows = await fetchAll(() => supabase.from("employees").select(SELECT).order("created_at").order("id"));
    return rows.map(toEmployee);
  },

  async findById(id) {
    if (!isUuid(id)) return null;
    return toEmployee(unwrap(await supabase.from("employees").select(SELECT).eq("id", id).maybeSingle()));
  },

  async create(body) {
    await assertOwned("positions", toRow(body).position_id, "That position");
    return toEmployee(unwrap(await supabase.from("employees").insert(toRow(body)).select(SELECT).single()));
  },

  // Several employees in one statement (the import). Every row sends every column so none is left to a null default.
  async createMany(bodies) {
    if (bodies.length === 0) return [];
    for (const id of new Set(bodies.map((b) => toRow(b).position_id).filter(Boolean))) await assertOwned("positions", id, "That position");
    const rows = unwrap(await supabase.from("employees").insert(bodies.map(toRow), { defaultToNull: false }).select(SELECT));
    return rows.map(toEmployee);
  },

  async update(id, body) {
    if (!isUuid(id)) return null;
    const row = toRow(body);
    if (Object.keys(row).length === 0) return this.findById(id); // nothing to change
    await assertOwned("positions", row.position_id, "That position");
    return toEmployee(
      unwrap(await supabase.from("employees").update(row).eq("id", id).select(SELECT).maybeSingle())
    );
  },

  async setBaseSalary(id, baseSalary) {
    unwrap(await supabase.from("employees").update({ base_salary: Number(baseSalary) }).eq("id", id));
  },

  async remove(id) {
    if (!isUuid(id)) return;
    await PortalAccount.removeForEmployees([id]).catch(() => {}); // the portal login goes with the employee
    unwrap(await supabase.from("employees").delete().eq("id", id));
  },

  // Bulk: one statement per call (callers send chunks of ids)
  async setActiveMany(ids, isActive) {
    unwrap(await supabase.from("employees").update({ is_active: Boolean(isActive) }).in("id", ids));
  },

  async removeMany(ids) {
    await PortalAccount.removeForEmployees(ids).catch(() => {});
    unwrap(await supabase.from("employees").delete().in("id", ids));
  },
};

export default Employee;
