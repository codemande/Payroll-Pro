import { supabase, unwrap, isUuid, fetchAll } from "../config/db.js";
import { currentCompany } from "../config/companyContext.js";

const num = (v) => (v === null || v === undefined ? v : Number(v));

const toRun = (r) =>
  r && {
    _id: r.id,
    id: r.id,
    period: r.period,
    status: r.status,
    monthsPerYear: r.months_per_year,
    // the currency the figures are in, and (once locked) the exchange rates saved with the run: { NGN: 1540 }
    currency: r.currency ?? currentCompany()?.currency ?? "USD",
    fxRates: r.fx_rates ?? null,
    employeeCount: r.employee_count,
    totals: {
      gross: num(r.total_gross),
      tax: num(r.total_tax),
      totalDeductions: num(r.total_deductions),
      net: num(r.total_net),
      attendanceDeduction: num(r.total_attendance_deduction ?? 0),
      employer: num(r.total_employer ?? 0),
    },
    rules: r.tax_rules ?? null, // the tax rule set this run was made under (a copy)
    skippedInactive: r.skipped_inactive,
    skippedNotHired: r.skipped_not_hired,
    createdBy: r.created_by_email,
    lockedAt: r.locked_at,
    lockedBy: r.locked_by_email,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };

const toLine = (r) =>
  r && {
    _id: r.id,
    id: r.id,
    runId: r.run_id,
    employeeId: r.employee_id,
    employeeNumber: r.employee_number,
    employeeName: r.employee_name,
    positionTitle: r.position_title,
    department: r.department,
    hireDate: r.hire_date,
    taxRate: num(r.tax_rate),
    gross: num(r.gross),
    workingDays: Number(r.working_days ?? 0),
    unpaidLeaveDays: Number(r.unpaid_leave_days ?? 0),
    absentDays: Number(r.absent_days ?? 0),
    dailyRate: num(r.daily_rate ?? 0),
    attendanceDeduction: num(r.attendance_deduction ?? 0),
    tax: num(r.tax),
    taxDetail: r.tax_detail ?? null,
    deductions: (r.deductions || []).map((d) => ({
      name: d.name,
      kind: d.kind ?? "deduction",
      percentage: d.percentage === null || d.percentage === undefined ? null : Number(d.percentage),
      amount: Number(d.amount),
    })),
    totalDeductions: num(r.total_deductions),
    employerContributions: (r.employer_contributions || []).map((d) => ({
      name: d.name,
      percentage: d.percentage === null || d.percentage === undefined ? null : Number(d.percentage),
      amount: Number(d.amount),
    })),
    employerTotal: num(r.employer_total ?? 0),
    net: num(r.net),
  };

const runRow = (period, status, { totals, employeeCount, monthsPerYear, skippedInactive, skippedNotHired, rules }) => ({
  period,
  status,
  months_per_year: monthsPerYear,
  employee_count: employeeCount,
  total_gross: totals.gross,
  total_tax: totals.tax,
  total_deductions: totals.totalDeductions,
  total_net: totals.net,
  total_attendance_deduction: totals.attendanceDeduction ?? 0,
  total_employer: totals.employer ?? 0,
  tax_rules: rules ?? null,
  skipped_inactive: skippedInactive,
  skipped_not_hired: skippedNotHired,
});

const lineRows = (runId, lines) =>
  lines.map((l) => ({
    run_id: runId,
    employee_id: l.employeeId,
    employee_number: l.employeeNumber,
    employee_name: l.employeeName,
    position_title: l.positionTitle,
    department: l.department,
    hire_date: l.hireDate,
    tax_rate: l.taxRate,
    gross: l.gross,
    working_days: l.workingDays ?? 0,
    unpaid_leave_days: l.unpaidLeaveDays ?? 0,
    absent_days: l.absentDays ?? 0,
    daily_rate: l.dailyRate ?? 0,
    attendance_deduction: l.attendanceDeduction ?? 0,
    tax: l.tax,
    tax_detail: l.taxDetail ?? null,
    deductions: l.deductions,
    total_deductions: l.totalDeductions,
    employer_contributions: l.employerContributions ?? [],
    employer_total: l.employerTotal ?? 0,
    net: l.net,
  }));

const insertLines = async (runId, lines) => {
  const rows = lineRows(runId, lines);
  for (let i = 0; i < rows.length; i += 500) {
    unwrap(await supabase.from("payroll_run_lines").insert(rows.slice(i, i + 500)));
  }
};

const PayrollRun = {
  async list() {
    const rows = unwrap(await supabase.from("payroll_runs").select("*").order("period", { ascending: false }));
    return rows.map(toRun);
  },

  async findById(id) {
    if (!isUuid(id)) return null;
    return toRun(unwrap(await supabase.from("payroll_runs").select("*").eq("id", id).maybeSingle()));
  },

  async findByPeriod(period) {
    return toRun(unwrap(await supabase.from("payroll_runs").select("*").eq("period", period).maybeSingle()));
  },

  async lines(runId) {
    const rows = await fetchAll(() =>
      supabase.from("payroll_run_lines").select("*").eq("run_id", runId).order("employee_number").order("id")
    );
    return rows.map(toLine);
  },

  // The employee's stored payslip line for a LOCKED run of that month, or null.
  async lockedLineFor(period, employeeId) {
    const run = await this.findLockedByPeriod(period);
    if (!run) return null;
    const rows = unwrap(
      await supabase.from("payroll_run_lines").select("*").eq("run_id", run.id).eq("employee_id", employeeId).limit(1)
    );
    return rows[0] ? { run, line: toLine(rows[0]) } : null;
  },

  // Every payslip line stored for one employee across LOCKED runs only, newest month first: [{ run, line }].
  // Filtering by employee_id happens in the database query, so other employees' lines are never loaded.
  async lockedLinesForEmployee(employeeId) {
    if (!isUuid(employeeId)) return [];
    const [locked, rows] = await Promise.all([
      this.listLocked(),
      fetchAll(() => supabase.from("payroll_run_lines").select("*").eq("employee_id", employeeId).order("id")),
    ]);
    const runs = new Map(locked.map((r) => [r.id, r]));
    return rows
      .filter((l) => runs.has(l.run_id))
      .map((l) => ({ run: runs.get(l.run_id), line: toLine(l) }))
      .sort((a, b) => b.run.period.localeCompare(a.run.period));
  },

  async findLockedByPeriod(period) {
    return toRun(
      unwrap(await supabase.from("payroll_runs").select("*").eq("period", period).eq("status", "locked").maybeSingle())
    );
  },

  // Locked months only (the dashboard chart prefers these figures over live calculation).
  async listLocked() {
    const rows = unwrap(await supabase.from("payroll_runs").select("*").eq("status", "locked").order("period"));
    return rows.map(toRun);
  },

  // Creates a draft run with its lines. If saving the lines fails the run is removed again.
  async create({ period, snapshot, monthsPerYear, user }) {
    const row = {
      ...runRow(period, "draft", { ...snapshot, employeeCount: snapshot.lines.length, monthsPerYear }),
      currency: currentCompany()?.currency ?? "USD",
      created_by: user?.id ?? null,
      created_by_email: user?.email ?? null,
    };
    const run = unwrap(await supabase.from("payroll_runs").insert(row).select().single());
    try {
      await insertLines(run.id, snapshot.lines);
    } catch (error) {
      await supabase.from("payroll_runs").delete().eq("id", run.id);
      throw error;
    }
    return toRun(run);
  },

  // Draft only (the guard in SQL and the status filter here both refuse a locked run). Returns null when not a draft.
  async recalculate(id, { snapshot, monthsPerYear }) {
    const current = unwrap(await supabase.from("payroll_runs").select("period,status").eq("id", id).maybeSingle());
    if (!current || current.status !== "draft") return null;
    unwrap(await supabase.from("payroll_run_lines").delete().eq("run_id", id));
    await insertLines(id, snapshot.lines);
    const updated = unwrap(
      await supabase
        .from("payroll_runs")
        .update(runRow(current.period, "draft", { ...snapshot, employeeCount: snapshot.lines.length, monthsPerYear }))
        .eq("id", id)
        .eq("status", "draft")
        .select()
        .maybeSingle()
    );
    return toRun(updated);
  },

  // draft -> locked. Returns null when the run is missing or not a draft.
  // fxRates: the company's exchange rates at this moment, copied onto the run for good ({ NGN: 1540 } or null).
  async lock(id, user, fxRates = null) {
    if (!isUuid(id)) return null;
    const row = unwrap(
      await supabase
        .from("payroll_runs")
        .update({
          status: "locked",
          locked_at: new Date().toISOString(),
          locked_by: user?.id ?? null,
          locked_by_email: user?.email ?? null,
          fx_rates: fxRates && Object.keys(fxRates).length ? fxRates : null,
        })
        .eq("id", id)
        .eq("status", "draft")
        .select()
        .maybeSingle()
    );
    return toRun(row);
  },

  // Draft only. Returns true when something was deleted.
  async removeDraft(id) {
    if (!isUuid(id)) return false;
    const rows = unwrap(await supabase.from("payroll_runs").delete().eq("id", id).eq("status", "draft").select("id"));
    return rows.length > 0;
  },
};

export default PayrollRun;
