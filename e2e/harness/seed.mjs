// Deterministic starting data for the end-to-end tests. Every test begins from exactly this (see POST /__e2e/reset).
// Ids are fixed so tests never depend on random values. Dates are far in the past so "today" never matters.
import bcrypt from "bcryptjs";

export const PASSWORD = "Correct-horse-1";

export const ACCOUNTS = {
  admin: { email: "admin@e2e.test", name: "Ada Admin" },
  hr: { email: "hr@e2e.test", name: "Hana Resources" },
  hr2: { email: "secure@e2e.test", name: "Sam Secure" }, // the account the 2FA journey turns two-factor on for
  demo: { email: "demo@payrollpro.example" }, // the server's default demo address (read-only viewer, no password)
  employee: { email: "ada.okafor@e2e.test", name: "Ada Okafor" }, // portal login of employee EMP-1001
};

const ids = {
  admin: "a0000000-0000-4000-8000-000000000001",
  hr: "a0000000-0000-4000-8000-000000000002",
  hr2: "a0000000-0000-4000-8000-000000000003",
  demo: "a0000000-0000-4000-8000-000000000004",
  employee: "a0000000-0000-4000-8000-000000000005",
  posCashier: "b0000000-0000-4000-8000-000000000001",
  posEngineer: "b0000000-0000-4000-8000-000000000002",
  typeAnnual: "c0000000-0000-4000-8000-000000000001",
  typeUnpaid: "c0000000-0000-4000-8000-000000000002",
};
const empId = (n) => `e0000000-0000-4000-8000-00000000000${n}`;
export const EMPLOYEES = [
  { n: 1, number: "EMP-1001", first: "Ada", last: "Okafor", email: "ada.okafor@e2e.test", pos: ids.posCashier, salary: 3000 },
  { n: 2, number: "EMP-1002", first: "Ben", last: "Carter", email: "ben.carter@e2e.test", pos: ids.posEngineer, salary: 4000 },
  { n: 3, number: "EMP-1003", first: "Chidi", last: "Eze", email: "chidi.eze@e2e.test", pos: ids.posCashier, salary: 2500 },
  { n: 4, number: "EMP-1004", first: "Dana", last: "Lopez", email: "dana.lopez@e2e.test", pos: ids.posEngineer, salary: 5000 },
];
export const TAX_RATE = 10; // percent, same for everyone, so net pay is easy to check: salary x 0.9
export const ID = ids;

// Cost 4 keeps password hashing fast (the real server uses 10)
const hash = bcrypt.hashSync(PASSWORD, 4);
const at = "2026-01-01T00:00:00Z";

export const seedTables = () => ({
  users: [
    { id: ids.admin, email: ACCOUNTS.admin.email, password_hash: hash, created_at: at },
    { id: ids.hr, email: ACCOUNTS.hr.email, password_hash: hash, created_at: at },
    { id: ids.hr2, email: ACCOUNTS.hr2.email, password_hash: hash, created_at: at },
    { id: ids.demo, email: ACCOUNTS.demo.email, password_hash: "not-a-password", created_at: at },
    { id: ids.employee, email: ACCOUNTS.employee.email, password_hash: hash, created_at: at },
  ],
  roles: [
    { id: "d0000000-0000-4000-8000-000000000001", user_id: ids.admin, role: "admin" },
    { id: "d0000000-0000-4000-8000-000000000002", user_id: ids.hr, role: "hr" },
    { id: "d0000000-0000-4000-8000-000000000003", user_id: ids.hr2, role: "hr" },
    { id: "d0000000-0000-4000-8000-000000000004", user_id: ids.demo, role: "viewer" },
    { id: "d0000000-0000-4000-8000-000000000005", user_id: ids.employee, role: "employee" },
  ],
  profiles: [
    { id: "f0000000-0000-4000-8000-000000000001", user_id: ids.admin, full_name: ACCOUNTS.admin.name },
    { id: "f0000000-0000-4000-8000-000000000002", user_id: ids.hr, full_name: ACCOUNTS.hr.name },
    { id: "f0000000-0000-4000-8000-000000000003", user_id: ids.hr2, full_name: ACCOUNTS.hr2.name },
  ],
  staff_accounts: [ids.hr, ids.hr2].map((user_id, i) => ({
    id: `f1000000-0000-4000-8000-00000000000${i + 1}`, user_id, is_active: true, must_change_password: false, invited_by_email: ACCOUNTS.admin.email, last_login_at: null, created_at: at,
  })),
  employee_accounts: [
    { id: "f2000000-0000-4000-8000-000000000001", user_id: ids.employee, employee_id: empId(1), is_active: true, must_change_password: false, is_demo: false },
  ],
  positions: [
    { id: ids.posCashier, title: "Cashier", department: "Retail", created_at: at },
    { id: ids.posEngineer, title: "Engineer", department: "Technology", created_at: at },
  ],
  employees: EMPLOYEES.map((e) => ({
    id: empId(e.n), employee_number: e.number, first_name: e.first, last_name: e.last, email: e.email, phone: null,
    position_id: e.pos, hire_date: "2020-01-01T00:00:00Z", is_active: true, base_salary: e.salary, tax_rate: TAX_RATE, created_at: at,
  })),
  leave_types: [
    { id: ids.typeAnnual, name: "Annual leave", is_paid: true, default_days: 20, is_active: true, created_at: "2026-01-01T00:00:00Z" },
    { id: ids.typeUnpaid, name: "Unpaid leave", is_paid: false, default_days: null, is_active: true, created_at: "2026-01-02T00:00:00Z" },
  ],
  employee_deductions: [], deduction_types: [], salary_history: [], tax_rule_sets: [],
  payroll_runs: [], payroll_run_lines: [], leave_requests: [], attendance_records: [], audit_log: [], user_mfa: [],
});

export const UNIQUE = {
  users: [["email"]],
  payroll_runs: [["period"]],
  employees: [["employee_number"]],
  staff_accounts: [["user_id"]],
  leave_types: [["name"]],
};
