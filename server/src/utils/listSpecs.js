// What each list can search, filter and sort by. See listQuery.js for how a spec is used.
// Sort and filter names here are part of the API: the client config (client/src/lib/listConfigs.js) mirrors them.

const fullName = (e) => `${e?.firstName ?? ""} ${e?.lastName ?? ""}`.trim();
const lower = (v) => String(v ?? "").trim().toLowerCase();
const day = (v) => (v ? String(v).slice(0, 10) : null);
const inRange = (value, from, to) => {
  const d = day(value);
  return d !== null && (!from || d >= from) && (!to || d <= to);
};

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const monthLabel = (period) => {
  const [y, m] = String(period).split("-").map(Number);
  return MONTH_NAMES[m - 1] ? `${MONTH_NAMES[m - 1]} ${y}` : String(period);
};

const status = (values, test) => ({ values, test });
const activeInactive = (isActive) => status(["active", "inactive"], (row, v) => (isActive(row) ? v === "active" : v === "inactive"));
const yesNo = (test) => status(["yes", "no"], (row, v) => test(row) === (v === "yes"));

export const employeeSpec = {
  search: (e) => [fullName(e), e.employeeNumber, e.email, e.phone, e.position?.title, e.position?.department],
  sorts: {
    name: (e) => fullName(e), // as displayed: first name, then last name
    number: (e) => e.employeeNumber,
    position: (e) => e.position?.title ?? null,
    department: (e) => e.position?.department ?? null,
    salary: (e) => e.baseSalary,
    taxRate: (e) => e.taxRate,
    hireDate: (e) => day(e.hireDate),
    status: (e) => (e.isActive ? 0 : 1),
    createdAt: (e) => e.createdAt ?? null,
  },
  defaultSort: { key: "name", dir: "asc" },
  filters: {
    status: activeInactive((e) => e.isActive),
    positionId: { uuid: true, lenientUuid: true, test: (e, v) => e.position?.id === v },
    department: { text: true, test: (e, v) => lower(e.position?.department) === lower(v) },
    hiredFrom: { date: true, test: (e, v) => inRange(e.hireDate, v, null) },
    hiredTo: { date: true, test: (e, v) => inRange(e.hireDate, null, v) },
  },
};

// Rows get employeeCount attached by the controller.
export const positionSpec = {
  search: (p) => [p.title, p.department],
  sorts: {
    title: (p) => p.title,
    department: (p) => p.department ?? null,
    employees: (p) => p.employeeCount ?? 0,
    createdAt: (p) => p.createdAt ?? null,
  },
  defaultSort: { key: "title", dir: "asc" },
  filters: {
    department: { text: true, test: (p, v) => lower(p.department) === lower(v) },
    inUse: yesNo((p) => (p.employeeCount ?? 0) > 0),
  },
};

// Rows get usageCount (employee deductions using the type) attached by the controller.
export const deductionTypeSpec = {
  search: (t) => [t.name, t.description],
  sorts: {
    name: (t) => t.name,
    rate: (t) => t.defaultPercentage,
    status: (t) => (t.isActive !== false ? 0 : 1),
    usage: (t) => t.usageCount ?? 0,
    createdAt: (t) => t.createdAt ?? null,
  },
  defaultSort: { key: "name", dir: "asc" },
  filters: {
    status: activeInactive((t) => t.isActive !== false),
    inUse: yesNo((t) => (t.usageCount ?? 0) > 0),
  },
};

export const leaveTypeSpec = {
  search: (t) => [t.name, t.isPaid ? "paid" : "unpaid"],
  sorts: {
    name: (t) => t.name,
    allowance: (t) => t.defaultDays, // "no limit" (null) sorts last
    status: (t) => (t.isActive ? 0 : 1),
    createdAt: (t) => t.createdAt ?? null,
  },
  defaultSort: { key: "name", dir: "asc" },
  filters: {
    status: activeInactive((t) => t.isActive),
    paid: yesNo((t) => t.isPaid),
  },
};

// Requests arrive decorated with { employee, leaveType } (see leaveController).
export const leaveRequestSpec = {
  search: (r) => [fullName(r.employee), r.employee?.employeeNumber, r.leaveType?.name, r.reason, r.status],
  sorts: {
    employee: (r) => (r.employee ? fullName(r.employee) : null),
    type: (r) => r.leaveType?.name ?? null,
    start: (r) => r.startDate,
    end: (r) => r.endDate,
    days: (r) => r.days,
    status: (r) => r.status,
    createdAt: (r) => r.createdAt ?? null,
  },
  defaultSort: { key: "start", dir: "desc" },
  filters: {
    status: status(["pending", "approved", "rejected"], (r, v) => r.status === v),
    employeeId: { uuid: true, lenientUuid: true, test: (r, v) => r.employeeId === v },
    leaveTypeId: { uuid: true, lenientUuid: true, test: (r, v) => r.leaveTypeId === v },
    // Requests that touch the window [from, to]
    from: { date: true, test: (r, v) => r.endDate >= v },
    to: { date: true, test: (r, v) => r.startDate <= v },
  },
};

// Balance rows: { employeeId, employeeNumber, name, balances: { [typeId]: { allowance, remaining, ... } } }
export const leaveBalanceSpec = {
  search: (r) => [r.name, r.employeeNumber],
  sorts: {
    name: (r) => r.name,
    number: (r) => r.employeeNumber,
  },
  defaultSort: { key: "number", dir: "asc" },
  filters: {
    low: yesNo((r) => Object.values(r.balances).some((b) => b.allowance !== null && b.remaining === 0)),
  },
};

export const payrollRunSpec = {
  search: (r) => [r.period, monthLabel(r.period), r.status, r.createdBy],
  sorts: {
    period: (r) => r.period,
    status: (r) => r.status,
    employees: (r) => r.employeeCount,
    gross: (r) => r.totals.gross,
    tax: (r) => r.totals.tax,
    deductions: (r) => r.totals.totalDeductions,
    net: (r) => r.totals.net,
    createdAt: (r) => r.createdAt ?? null,
  },
  defaultSort: { key: "period", dir: "desc" },
  filters: {
    status: status(["draft", "locked"], (r, v) => r.status === v),
    from: { month: true, test: (r, v) => r.period >= v },
    to: { month: true, test: (r, v) => r.period <= v },
  },
};

export const payrollLineSpec = {
  search: (l) => [l.employeeName, l.employeeNumber, l.positionTitle, l.department],
  sorts: {
    name: (l) => l.employeeName,
    number: (l) => l.employeeNumber,
    position: (l) => l.positionTitle ?? null,
    gross: (l) => l.gross,
    absence: (l) => l.attendanceDeduction,
    tax: (l) => l.tax,
    deductions: (l) => l.totalDeductions,
    net: (l) => l.net,
  },
  defaultSort: { key: "number", dir: "asc" },
  filters: {
    position: { text: true, test: (l, v) => lower(l.positionTitle) === lower(v) },
    absence: yesNo((l) => l.attendanceDeduction > 0),
  },
};

// One employee's deductions. "ended" = switched off or past its end date.
const deductionEnded = (d, now = Date.now()) => d.isActive === false || Boolean(d.endDate && new Date(d.endDate).getTime() < now);
export const employeeDeductionSpec = {
  search: (d) => [d.deductionType?.name, d.deductionType?.description],
  sorts: {
    name: (d) => d.deductionType?.name ?? null,
    rate: (d) => d.percentage,
    start: (d) => day(d.startDate),
    end: (d) => day(d.endDate), // "ongoing" (no end date) sorts last
  },
  defaultSort: { key: "start", dir: "desc" },
  filters: {
    status: status(["active", "ended"], (d, v) => (deductionEnded(d) ? v === "ended" : v === "active")),
  },
};

export const salaryHistorySpec = {
  search: (h) => [h.reason, String(h.newSalary), String(h.previousSalary)],
  sorts: {
    effective: (h) => day(h.effectiveDate),
    salary: (h) => h.newSalary,
    reason: (h) => h.reason ?? null,
  },
  defaultSort: { key: "effective", dir: "desc" },
  filters: {
    from: { date: true, test: (h, v) => inRange(h.effectiveDate, v, null) },
    to: { date: true, test: (h, v) => inRange(h.effectiveDate, null, v) },
  },
};
