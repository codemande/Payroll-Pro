// Deterministic starting data for the end-to-end tests. Every test begins from exactly this (see POST /__e2e/reset).
// Ids are fixed so tests never depend on random values. Dates are far in the past so "today" never matters.
import bcrypt from "bcryptjs";
import { DEFAULT_COMPANY, DEFAULT_COMPANY_ID } from "../../server/src/testSupport/fakeSupabase.js";

export const PASSWORD = "Correct-horse-1";

export const ACCOUNTS = {
  admin: { email: "admin@e2e.test", name: "Ada Admin" },
  hr: { email: "hr@e2e.test", name: "Hana Resources" },
  hr2: { email: "secure@e2e.test", name: "Sam Secure" }, // the account the 2FA journey turns two-factor on for
  demo: { email: "demo@payrollpro.example" }, // the server's default demo address (read-only viewer, no password)
  employee: { email: "ada.okafor@e2e.test", name: "Ada Okafor" }, // portal login of employee EMP-1001
  multi: { email: "multi@e2e.test", name: "Mia Multi" }, // administrator of Company 1 AND HR in Sakura Foods (two companies, two currencies)
  sakura: { email: "sakura@e2e.test", name: "Sora Sakura" }, // administrator of Sakura Foods only
};

// The first company is the one every older test uses ("Company 1", USD: rows without a company_id belong to it).
// The second one is only for the multi-company tests: Japanese yen, its own people, its own users.
export const COMPANY_1 = { id: DEFAULT_COMPANY_ID, name: DEFAULT_COMPANY.name, currency: "USD" };
export const SAKURA = { id: "99000000-0000-4000-8000-000000000002", name: "Sakura Foods KK", currency: "JPY" };
export const SAKURA_EMPLOYEES = [
  { id: "e9000000-0000-4000-8000-000000000001", number: "EMP-2001", first: "Haru", last: "Tanaka", salary: 300000 },
  { id: "e9000000-0000-4000-8000-000000000002", number: "EMP-2002", first: "Yui", last: "Sato", salary: 250000 },
];

const ids = {
  admin: "a0000000-0000-4000-8000-000000000001",
  hr: "a0000000-0000-4000-8000-000000000002",
  hr2: "a0000000-0000-4000-8000-000000000003",
  demo: "a0000000-0000-4000-8000-000000000004",
  employee: "a0000000-0000-4000-8000-000000000005",
  multi: "a0000000-0000-4000-8000-000000000006",
  sakura: "a0000000-0000-4000-8000-000000000007",
  posSakura: "b9000000-0000-4000-8000-000000000001",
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
  companies: [
    { ...DEFAULT_COMPANY },
    { id: SAKURA.id, name: SAKURA.name, legal_name: "Sakura Foods Kabushiki Kaisha", country: "Japan", currency: "JPY", locale: "ja-JP", address: null, is_active: true, created_at: at, updated_at: at },
  ],
  company_exchange_rates: [
    { id: "9a000000-0000-4000-8000-000000000001", company_id: SAKURA.id, currency: "USD", rate: 0.0067, updated_by: null, updated_at: at },
  ],
  users: [
    { id: ids.admin, email: ACCOUNTS.admin.email, password_hash: hash, created_at: at },
    { id: ids.hr, email: ACCOUNTS.hr.email, password_hash: hash, created_at: at },
    { id: ids.hr2, email: ACCOUNTS.hr2.email, password_hash: hash, created_at: at },
    { id: ids.demo, email: ACCOUNTS.demo.email, password_hash: "not-a-password", created_at: at },
    { id: ids.employee, email: ACCOUNTS.employee.email, password_hash: hash, created_at: at },
    { id: ids.multi, email: ACCOUNTS.multi.email, password_hash: hash, created_at: at },
    { id: ids.sakura, email: ACCOUNTS.sakura.email, password_hash: hash, created_at: at },
  ],
  roles: [
    { id: "d0000000-0000-4000-8000-000000000001", user_id: ids.admin, role: "admin" },
    { id: "d0000000-0000-4000-8000-000000000002", user_id: ids.hr, role: "hr" },
    { id: "d0000000-0000-4000-8000-000000000003", user_id: ids.hr2, role: "hr" },
    { id: "d0000000-0000-4000-8000-000000000004", user_id: ids.demo, role: "viewer" },
    { id: "d0000000-0000-4000-8000-000000000005", user_id: ids.employee, role: "employee" },
    { id: "d0000000-0000-4000-8000-000000000006", user_id: ids.multi, role: "admin", company_id: DEFAULT_COMPANY_ID, is_active: true, created_at: at },
    { id: "d0000000-0000-4000-8000-000000000007", user_id: ids.multi, role: "hr", company_id: SAKURA.id, is_active: true, created_at: at },
    { id: "d0000000-0000-4000-8000-000000000008", user_id: ids.sakura, role: "admin", company_id: SAKURA.id, is_active: true, created_at: at },
  ],
  profiles: [
    { id: "f0000000-0000-4000-8000-000000000001", user_id: ids.admin, full_name: ACCOUNTS.admin.name },
    { id: "f0000000-0000-4000-8000-000000000002", user_id: ids.hr, full_name: ACCOUNTS.hr.name },
    { id: "f0000000-0000-4000-8000-000000000003", user_id: ids.hr2, full_name: ACCOUNTS.hr2.name },
    { id: "f0000000-0000-4000-8000-000000000006", user_id: ids.multi, full_name: ACCOUNTS.multi.name },
    { id: "f0000000-0000-4000-8000-000000000007", user_id: ids.sakura, full_name: ACCOUNTS.sakura.name },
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
    { id: ids.posSakura, company_id: SAKURA.id, title: "Packer", department: "Factory", created_at: at },
  ],
  employees: [...EMPLOYEES.map((e) => ({
    id: empId(e.n), employee_number: e.number, first_name: e.first, last_name: e.last, email: e.email, phone: null,
    position_id: e.pos, hire_date: "2020-01-01T00:00:00Z", is_active: true, base_salary: e.salary, tax_rate: TAX_RATE, created_at: at,
  })), ...SAKURA_EMPLOYEES.map((e) => ({
    id: e.id, company_id: SAKURA.id, employee_number: e.number, first_name: e.first, last_name: e.last, email: `${e.first.toLowerCase()}@sakura.test`, phone: null,
    position_id: ids.posSakura, hire_date: "2020-01-01T00:00:00Z", is_active: true, base_salary: e.salary, tax_rate: TAX_RATE, created_at: at,
  }))],
  leave_types: [
    { id: ids.typeAnnual, name: "Annual leave", is_paid: true, default_days: 20, is_active: true, created_at: "2026-01-01T00:00:00Z" },
    { id: ids.typeUnpaid, name: "Unpaid leave", is_paid: false, default_days: null, is_active: true, created_at: "2026-01-02T00:00:00Z" },
    { id: "c9000000-0000-4000-8000-000000000001", company_id: SAKURA.id, name: "Annual leave", is_paid: true, default_days: 10, is_active: true, created_at: "2026-01-01T00:00:00Z" },
  ],
  employee_deductions: [], deduction_types: [], salary_history: [], tax_rule_sets: [],
  payroll_runs: [], payroll_run_lines: [], leave_requests: [], attendance_records: [], audit_log: [], user_mfa: [],
});

export const UNIQUE = {
  users: [["email"]],
  payroll_runs: [["company_id", "period"]],
  employees: [["company_id", "employee_number"]],
  staff_accounts: [["user_id"]],
  leave_types: [["company_id", "name"]],
};
