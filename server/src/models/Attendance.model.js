import { supabase, unwrap, fetchAll, assertOwned } from "../config/db.js";

export const toRecord = (r) => r && { id: r.id, employeeId: r.employee_id, date: r.work_date, status: r.status, note: r.note };

const Attendance = {
  // Marks between two dates (inclusive). `statuses` limits the kinds (payroll only needs "absent").
  async findInRange(from, to, { statuses, employeeId } = {}) {
    const rows = await fetchAll(() => {
      let q = supabase.from("attendance_records").select("*").gte("work_date", from).lte("work_date", to);
      if (employeeId) q = q.eq("employee_id", employeeId);
      if (statuses?.length === 1) q = q.eq("status", statuses[0]);
      else if (statuses?.length) q = q.in("status", statuses);
      return q.order("work_date").order("id");
    });
    return rows.map(toRecord);
  },

  // pairs: [{ employeeId, date }]. Sets one status for each (one mark per employee per day).
  async mark(pairs, status) {
    for (const id of new Set(pairs.map((p) => p.employeeId))) await assertOwned("employees", id, "That employee");
    const rows = pairs.map((p) => ({ employee_id: p.employeeId, work_date: p.date, status }));
    for (let i = 0; i < rows.length; i += 500) {
      unwrap(await supabase.from("attendance_records").upsert(rows.slice(i, i + 500), { onConflict: "employee_id,work_date" }));
    }
    return rows.length;
  },

  // Removes the marks (back to "not recorded").
  async clear(pairs) {
    const byEmployee = new Map();
    for (const p of pairs) (byEmployee.get(p.employeeId) ?? byEmployee.set(p.employeeId, []).get(p.employeeId)).push(p.date);
    for (const [employeeId, dates] of byEmployee) {
      unwrap(await supabase.from("attendance_records").delete().eq("employee_id", employeeId).in("work_date", dates));
    }
    return pairs.length;
  },
};

export default Attendance;
