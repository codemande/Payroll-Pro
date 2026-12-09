// The "current company" of the code that is running, kept in AsyncLocalStorage so it follows a request through every
// await without being passed around. The company middleware (middleware/company.js) sets it once per request after it
// has checked the login's membership; config/db.js reads it to scope EVERY query on a company table.
import { AsyncLocalStorage } from "node:async_hooks";

const storage = new AsyncLocalStorage();

// Tables whose rows belong to one company (they all have a company_id column, see migration 012).
// Everything else (users, profiles, staff_accounts, user_mfa, notification_preferences, companies, ...) is shared.
export const COMPANY_TABLES = new Set([
  "roles", // one row per login per company: the membership and the role in that company
  "positions", "employees", "deduction_types", "employee_deductions", "salary_history",
  "payroll_runs", "payroll_run_lines", "leave_types", "leave_requests", "attendance_records",
  "tax_rule_sets", "audit_log", "notifications", "email_jobs", "employee_accounts",
]);

export const currentCompanyId = () => storage.getStore()?.companyId ?? null;

// { id, name, currency, locale, decimals } of the current company, when known (set by the company middleware).
export const currentCompany = () => storage.getStore()?.company ?? null;

// Runs fn with `companyId` as the current company (background jobs, seeding, the all-companies overview).
// `company` (optional) is the company record, so money helpers know the currency without another query.
export const runWithCompany = (companyId, fn, company = null) => storage.run({ companyId, company }, fn);

// Runs fn with NO company: reading or writing a company table then throws. Used to be sure nothing leaks.
export const runWithoutCompany = (fn) => storage.run({ companyId: null }, fn);
