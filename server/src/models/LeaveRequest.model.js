import { supabase, unwrap, isUuid, fetchAll, assertOwned } from "../config/db.js";

// Flat rows (no joins): controllers attach the employee and leave type they already loaded.
export const toLeaveRequest = (r) =>
  r && {
    _id: r.id,
    id: r.id,
    employeeId: r.employee_id,
    leaveTypeId: r.leave_type_id,
    startDate: r.start_date,
    endDate: r.end_date,
    days: Number(r.days),
    reason: r.reason,
    status: r.status,
    decidedAt: r.decided_at,
    decidedBy: r.decided_by_email,
    decisionNote: r.decision_note,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };

const LeaveRequest = {
  // Newest first. Filters: employeeId, leaveTypeId, status (all optional).
  async find({ employeeId, leaveTypeId, status } = {}) {
    const rows = await fetchAll(() => {
      let q = supabase.from("leave_requests").select("*");
      if (employeeId) q = q.eq("employee_id", employeeId);
      if (leaveTypeId) q = q.eq("leave_type_id", leaveTypeId);
      if (status) q = q.eq("status", status);
      return q.order("start_date", { ascending: false }).order("id");
    });
    return rows.map(toLeaveRequest);
  },

  async findById(id) {
    if (!isUuid(id)) return null;
    return toLeaveRequest(unwrap(await supabase.from("leave_requests").select("*").eq("id", id).maybeSingle()));
  },

  // Approved requests that touch [from, to] (inclusive dates). Used by payroll and the attendance grid.
  async findApprovedOverlapping(from, to, { employeeId } = {}) {
    const rows = await fetchAll(() => {
      let q = supabase.from("leave_requests").select("*").eq("status", "approved").lte("start_date", to).gte("end_date", from);
      if (employeeId) q = q.eq("employee_id", employeeId);
      return q.order("start_date").order("id");
    });
    return rows.map(toLeaveRequest);
  },

  async create({ employeeId, leaveTypeId, startDate, endDate, days, reason, status = "pending", decidedBy }) {
    await assertOwned("employees", employeeId, "That employee");
    await assertOwned("leave_types", leaveTypeId, "That leave type");
    const row = {
      employee_id: employeeId,
      leave_type_id: leaveTypeId,
      start_date: startDate,
      end_date: endDate,
      days,
      reason: reason ?? null,
      status,
    };
    if (status !== "pending") {
      row.decided_at = new Date().toISOString();
      row.decided_by_email = decidedBy ?? null;
    }
    return toLeaveRequest(unwrap(await supabase.from("leave_requests").insert(row).select().single()));
  },

  // Only pending requests can be edited (the .eq("status") makes it safe against a race).
  async updatePending(id, { leaveTypeId, startDate, endDate, days, reason }) {
    if (!isUuid(id)) return null;
    const row = { leave_type_id: leaveTypeId, start_date: startDate, end_date: endDate, days, reason: reason ?? null };
    return toLeaveRequest(
      unwrap(await supabase.from("leave_requests").update(row).eq("id", id).eq("status", "pending").select().maybeSingle())
    );
  },

  // pending -> approved / rejected. Returns null when it was not pending any more.
  async decide(id, status, { by, note }) {
    if (!isUuid(id)) return null;
    const row = { status, decided_at: new Date().toISOString(), decided_by_email: by ?? null, decision_note: note ?? null };
    return toLeaveRequest(
      unwrap(await supabase.from("leave_requests").update(row).eq("id", id).eq("status", "pending").select().maybeSingle())
    );
  },

  // Cancel by the employee: deletes the request only while it is still pending (and belongs to them).
  async removePending(id, employeeId) {
    if (!isUuid(id)) return false;
    return unwrap(await supabase.from("leave_requests").delete().eq("id", id).eq("employee_id", employeeId).eq("status", "pending").select("id")).length > 0;
  },

  async remove(id) {
    if (!isUuid(id)) return false;
    return unwrap(await supabase.from("leave_requests").delete().eq("id", id).select("id")).length > 0;
  },
};

export default LeaveRequest;
