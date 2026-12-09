import { MONEY_MAX } from "./validators.js";

// currency: true = the decimals allowed are those of the current company's currency (see validators.js)
const money = (label, extra = {}) => ({ type: "number", label, min: 0, max: MONEY_MAX, currency: true, ...extra });
const percent = (label, extra = {}) => ({ type: "number", label, min: 0, max: 100, maxDecimals: 2, ...extra });

export const registerSchema = {
  email: { type: "string", label: "Email", required: true, max: 254, email: true },
  password: { type: "string", label: "Password", required: true, min: 8, max: 72, noTrim: true }, // bcrypt only uses 72 bytes
  fullName: { type: "string", label: "Full name", required: true, max: 100 },
  role: { type: "string", label: "Role", max: 20 },
};

export const loginSchema = {
  email: { type: "string", label: "Email", required: true, max: 254 },
  password: { type: "string", label: "Password", required: true, max: 72, noTrim: true },
};

export const employeeSchema = {
  employeeNumber: { type: "string", label: "Employee number", required: true, max: 50 },
  firstName: { type: "string", label: "First name", required: true, max: 100 },
  lastName: { type: "string", label: "Last name", required: true, max: 100 },
  email: { type: "string", label: "Email", max: 254, email: true, nullable: true },
  phone: { type: "string", label: "Phone", max: 30, nullable: true },
  position: { type: "uuid", label: "Position", nullable: true },
  hireDate: { type: "date", label: "Hire date" },
  isActive: { type: "boolean", label: "Active status" },
  baseSalary: money("Base salary"),
  taxRate: percent("Tax rate"),
};

export const positionSchema = {
  title: { type: "string", label: "Title", required: true, max: 100 },
  department: { type: "string", label: "Department", max: 100 },
};

export const deductionTypeSchema = {
  name: { type: "string", label: "Name", required: true, max: 100 },
  description: { type: "string", label: "Description", max: 500, nullable: true },
  defaultPercentage: percent("Default percentage"),
  isActive: { type: "boolean", label: "Active status" },
};

export const employeeDeductionSchema = {
  deductionType: { type: "uuid", label: "Deduction type", required: true },
  percentage: percent("Percentage", { required: true }),
  startDate: { type: "date", label: "Start date" },
  endDate: { type: "date", label: "End date", nullable: true },
};

export const salaryHistorySchema = {
  newSalary: money("New salary", { required: true }),
  effectiveDate: { type: "date", label: "Effective date" },
  reason: { type: "string", label: "Reason", max: 500, nullable: true },
};

export const leaveTypeSchema = {
  name: { type: "string", label: "Name", required: true, max: 100 },
  isPaid: { type: "boolean", label: "Paid flag" },
  defaultDays: { type: "number", label: "Yearly allowance", min: 0, max: 366, integer: true, nullable: true }, // empty = no limit
  isActive: { type: "boolean", label: "Active status" },
};

export const leaveRequestSchema = {
  employeeId: { type: "uuid", label: "Employee", required: true },
  leaveTypeId: { type: "uuid", label: "Leave type", required: true },
  startDate: { type: "date", label: "Start date", required: true, dateOnly: true },
  endDate: { type: "date", label: "End date", required: true, dateOnly: true },
  reason: { type: "string", label: "Reason", max: 500, nullable: true },
};

export const leaveDecisionSchema = {
  note: { type: "string", label: "Note", max: 500, nullable: true },
};

// ---- Employee portal ----
const PASSWORD_RULE = { type: "string", min: 8, max: 72, noTrim: true }; // bcrypt only uses 72 bytes

export const portalAccountSchema = {
  email: { type: "string", label: "Login email", max: 254, email: true },
  password: { ...PASSWORD_RULE, label: "Password" },
};

export const changePasswordSchema = {
  currentPassword: { type: "string", label: "Current password", required: true, max: 72, noTrim: true },
  newPassword: { ...PASSWORD_RULE, label: "New password", required: true },
};

export const portalAccountUpdateSchema = {
  isActive: { type: "boolean", label: "Active status", required: true },
};

export const myProfileSchema = {
  phone: { type: "string", label: "Phone", max: 30, nullable: true },
};

// What a phone number may contain (digits, spaces and + - ( ) .), at least 7 digits
export const PHONE_RE = /^\+?[\d\s().-]{7,30}$/;

// The employee's own leave request: the employee is never taken from the body.
export const myLeaveRequestSchema = {
  leaveTypeId: leaveRequestSchema.leaveTypeId,
  startDate: leaveRequestSchema.startDate,
  endDate: leaveRequestSchema.endDate,
  reason: leaveRequestSchema.reason,
};
