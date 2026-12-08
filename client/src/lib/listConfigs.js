// What each list can sort and filter by. Names match the server (server/src/utils/listSpecs.js).
// See listState.js for how a config is used.

const activeInactive = { label: "Status", allLabel: "All statuses", options: [{ value: "active", label: "Active" }, { value: "inactive", label: "Inactive" }] };
const yesNo = (label, allLabel, yes, no) => ({ label, allLabel, options: [{ value: "yes", label: yes }, { value: "no", label: no }] });

export const employeesList = {
  defaultSort: { key: "name", dir: "asc" },
  sorts: {
    name: { label: "Name", kind: "text" },
    number: { label: "Employee number", kind: "text" },
    position: { label: "Position", kind: "text" },
    salary: { label: "Monthly salary", kind: "number", startDir: "desc" },
    taxRate: { label: "Tax rate", kind: "number" },
    hireDate: { label: "Hire date", kind: "date", startDir: "desc" },
    status: { label: "Status", kind: "text" },
  },
  filters: {
    status: activeInactive,
    positionId: { label: "Position", allLabel: "All positions", dynamic: true },
  },
};

export const positionsList = {
  defaultSort: { key: "title", dir: "asc" },
  sorts: {
    title: { label: "Title", kind: "text" },
    department: { label: "Department", kind: "text" },
    employees: { label: "Employees", kind: "number", startDir: "desc" },
  },
  filters: {
    department: { label: "Department", allLabel: "All departments", dynamic: true },
    inUse: yesNo("Usage", "In use or not", "Has employees", "No employees"),
  },
};

export const deductionTypesList = {
  defaultSort: { key: "name", dir: "asc" },
  sorts: {
    name: { label: "Name", kind: "text" },
    rate: { label: "Default rate", kind: "number", startDir: "desc" },
    usage: { label: "Times used", kind: "number", startDir: "desc" },
    status: { label: "Status", kind: "text" },
  },
  filters: {
    status: activeInactive,
    inUse: yesNo("Usage", "In use or not", "Used by employees", "Not used"),
  },
};

export const leaveRequestsList = {
  defaultSort: { key: "start", dir: "desc" },
  sorts: {
    employee: { label: "Employee", kind: "text" },
    type: { label: "Leave type", kind: "text" },
    start: { label: "Start date", kind: "date", startDir: "desc" },
    days: { label: "Days", kind: "number", startDir: "desc" },
    status: { label: "Status", kind: "text" },
  },
  filters: {
    status: {
      label: "Status",
      allLabel: "All statuses",
      options: [{ value: "pending", label: "Pending" }, { value: "approved", label: "Approved" }, { value: "rejected", label: "Rejected" }],
    },
    employeeId: { label: "Employee", allLabel: "All employees", dynamic: true },
    leaveTypeId: { label: "Leave type", allLabel: "All leave types", dynamic: true },
  },
};

export const leaveBalancesList = {
  defaultSort: { key: "number", dir: "asc" },
  sorts: {
    number: { label: "Employee number", kind: "text" },
    name: { label: "Name", kind: "text" },
  },
  filters: {
    low: yesNo("Allowance", "Any allowance", "Has used up an allowance", "Has days left"),
  },
};

export const leaveTypesList = {
  defaultSort: { key: "name", dir: "asc" },
  sorts: {
    name: { label: "Name", kind: "text" },
    allowance: { label: "Yearly allowance", kind: "number", startDir: "desc" },
    status: { label: "Status", kind: "text" },
  },
  filters: {
    status: activeInactive,
    paid: yesNo("Pay", "Paid and unpaid", "Paid leave", "Unpaid leave"),
  },
};

export const payrollRunsList = {
  defaultSort: { key: "period", dir: "desc" },
  sorts: {
    period: { label: "Month", kind: "date", startDir: "desc" },
    status: { label: "Status", kind: "text" },
    employees: { label: "Employees", kind: "number", startDir: "desc" },
    gross: { label: "Gross", kind: "number", startDir: "desc" },
    tax: { label: "Tax", kind: "number", startDir: "desc" },
    deductions: { label: "Deductions", kind: "number", startDir: "desc" },
    net: { label: "Net pay", kind: "number", startDir: "desc" },
  },
  filters: {
    status: { label: "Status", allLabel: "Draft and locked", options: [{ value: "draft", label: "Draft" }, { value: "locked", label: "Locked" }] },
  },
};

export const payrollLinesList = {
  defaultSort: { key: "number", dir: "asc" },
  defaultPageSize: 20,
  sorts: {
    number: { label: "Employee number", kind: "text" },
    name: { label: "Name", kind: "text" },
    position: { label: "Position", kind: "text" },
    gross: { label: "Gross", kind: "number", startDir: "desc" },
    absence: { label: "Absence deduction", kind: "number", startDir: "desc" },
    tax: { label: "Tax", kind: "number", startDir: "desc" },
    deductions: { label: "Deductions", kind: "number", startDir: "desc" },
    net: { label: "Net pay", kind: "number", startDir: "desc" },
  },
  filters: {
    position: { label: "Position", allLabel: "All positions", dynamic: true },
    absence: yesNo("Absence", "With or without", "Has an absence deduction", "No absence deduction"),
  },
};

export const employeeDeductionsList = {
  defaultSort: { key: "start", dir: "desc" },
  defaultPageSize: 10,
  sorts: {
    name: { label: "Name", kind: "text" },
    rate: { label: "Percentage", kind: "number", startDir: "desc" },
    start: { label: "Start date", kind: "date", startDir: "desc" },
  },
  filters: {
    status: { label: "Status", allLabel: "Active and ended", options: [{ value: "active", label: "Active" }, { value: "ended", label: "Ended" }] },
  },
};

export const salaryHistoryList = {
  defaultSort: { key: "effective", dir: "desc" },
  defaultPageSize: 10,
  sorts: {
    effective: { label: "Effective date", kind: "date", startDir: "desc" },
    salary: { label: "New salary", kind: "number", startDir: "desc" },
  },
  filters: {},
};

// Audit log (server: utils/auditCatalog.js + controllers/auditController.js). Only the time can be sorted.
export const auditLogList = {
  defaultSort: { key: "time", dir: "desc" },
  defaultPageSize: 20,
  sorts: { time: { label: "When", kind: "date", startDir: "desc" } },
  filters: {
    actor: { label: "Person", allLabel: "Everyone", dynamic: true },
    action: { label: "Action", allLabel: "All actions", dynamic: true },
    entityType: { label: "Record type", allLabel: "All record types", dynamic: true },
    from: { label: "From", type: "date" },
    to: { label: "To", type: "date" },
  },
};

// The history shown on one employee's page: no filters, newest first
export const employeeHistoryList = {
  defaultSort: { key: "time", dir: "desc" },
  defaultPageSize: 10,
  sorts: { time: { label: "When", kind: "date", startDir: "desc" } },
  filters: {
    action: { label: "Action", allLabel: "All changes", dynamic: true },
  },
};
