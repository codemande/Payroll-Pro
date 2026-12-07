// Client-side form checks. They mirror the server's rules (server/src/utils/schemas.js) so people see
// a problem before submitting. Each function returns an error message, or "" when the form is fine.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MONEY_MAX = 999999999999.99;

const blank = (v) => v === undefined || v === null || String(v).trim() === "";
const decimals = (v) => (String(v).trim().split(".")[1] || "").length;

const text = (label, v, { required = false, max, email = false } = {}) => {
  if (blank(v)) return required ? `${label} is required` : "";
  const s = String(v).trim();
  if (max && s.length > max) return `${label} must be at most ${max} characters`;
  if (email && !EMAIL_RE.test(s)) return `${label} is not a valid email address`;
  return "";
};

const num = (label, v, { required = false, min = 0, max = MONEY_MAX } = {}) => {
  if (blank(v)) return required ? `${label} is required` : "";
  const n = Number(v);
  if (!Number.isFinite(n)) return `${label} must be a number`;
  if (n < min) return `${label} must be ${min} or more`;
  if (n > max) return `${label} must be ${max} or less`;
  if (decimals(v) > 2) return `${label} can have at most 2 decimal places`;
  return "";
};

const date = (label, v, { required = false } = {}) => {
  if (blank(v)) return required ? `${label} is required` : "";
  const s = String(v).trim();
  const d = new Date(s);
  if (!/^\d{4}-\d{2}-\d{2}/.test(s) || Number.isNaN(d.getTime()) || d.getUTCFullYear() < 1900 || d.getUTCFullYear() > 2100) {
    return `${label} is not a valid date`;
  }
  return "";
};

const first = (...errors) => errors.find(Boolean) || "";

export const validateEmployee = (f) =>
  first(
    text("Employee number", f.employeeNumber, { required: true, max: 50 }),
    text("First name", f.firstName, { required: true, max: 100 }),
    text("Last name", f.lastName, { required: true, max: 100 }),
    text("Email", f.email, { max: 254, email: true }),
    text("Phone", f.phone, { max: 30 }),
    date("Hire date", f.hireDate),
    "baseSalary" in f ? num("Base salary", f.baseSalary) : "",
    num("Tax rate", f.taxRate, { max: 100 })
  );

export const validatePosition = (f) =>
  first(text("Title", f.title, { required: true, max: 100 }), text("Department", f.department, { max: 100 }));

export const validateDeductionType = (f) =>
  first(
    text("Name", f.name, { required: true, max: 100 }),
    text("Description", f.description, { max: 500 }),
    num("Default percentage", f.defaultPercentage, { required: true, max: 100 })
  );

export const validateEmployeeDeduction = (f) =>
  first(
    blank(f.deductionType) ? "Choose a deduction type" : "",
    num("Percentage", f.percentage, { required: true, max: 100 }),
    date("Start date", f.startDate),
    date("End date", f.endDate),
    !blank(f.startDate) && !blank(f.endDate) && new Date(f.endDate) < new Date(f.startDate)
      ? "End date cannot be before the start date"
      : ""
  );

export const validateSalaryChange = (f) =>
  first(num("New salary", f.newSalary, { required: true }), date("Effective date", f.effectiveDate), text("Reason", f.reason, { max: 500 }));

export const validateRegister = (f) =>
  first(
    text("Full name", f.fullName, { required: true, max: 100 }),
    text("Email", f.email, { required: true, max: 254, email: true }),
    blank(f.password) ? "Password is required" : "",
    String(f.password || "").length < 8 ? "Password must be at least 8 characters" : "",
    String(f.password || "").length > 72 ? "Password must be at most 72 characters" : ""
  );
