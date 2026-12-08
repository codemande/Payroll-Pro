// Pure helpers for the audit log screens (no React): readable changes, labels and the CSV export.
import { toCsv } from "./csv.js";

const FIELD_LABELS = {
  employeeNumber: "Employee number", firstName: "First name", lastName: "Last name", hireDate: "Hire date", isActive: "Active",
  baseSalary: "Salary", taxRate: "Tax rate (%)", newSalary: "New salary", previousSalary: "Previous salary", effectiveDate: "Effective date",
  defaultPercentage: "Default percentage", defaultDays: "Yearly allowance (days)", isPaid: "Paid leave", startDate: "Start date", endDate: "End date",
  effectiveFrom: "Effective from", taxMethod: "Tax method", flatRate: "Flat rate (%)", annualAllowance: "Annual allowance",
  mustChangePassword: "Must change password at next sign-in", deductionType: "Deduction type", percentage: "Percentage",
};

const humanize = (key) => key.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase());
export const fieldLabel = (key) => FIELD_LABELS[key] ?? humanize(key);

// One value as readable text. Lists (tax brackets, contributions) are joined; nothing is ever shown as "[object Object]".
export const formatValue = (value) => {
  if (value === null || value === undefined || value === "") return "(empty)";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "number") return Number.isFinite(value) ? value.toLocaleString("en-US", { maximumFractionDigits: 4 }) : String(value);
  if (Array.isArray(value)) return value.length ? value.map(formatValue).join("; ") : "(none)";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
};

// { field: { from, to } } -> rows for display. `kind` says whether the value was set, removed or changed.
export const changeRows = (changes) =>
  Object.entries(changes ?? {})
    .filter(([, c]) => c && typeof c === "object")
    .map(([field, c]) => {
      const hasFrom = Object.hasOwn(c, "from");
      const hasTo = Object.hasOwn(c, "to");
      return {
        field,
        label: fieldLabel(field),
        from: hasFrom ? formatValue(c.from) : null,
        to: hasTo ? formatValue(c.to) : null,
        kind: hasFrom && hasTo ? "changed" : hasTo ? "set" : "removed",
      };
    });

// "Phone: (empty) -> 0801; Salary: 2,000 -> 2,500" (for the CSV)
export const changesText = (changes) =>
  changeRows(changes)
    .map((r) => (r.kind === "changed" ? `${r.label}: ${r.from} -> ${r.to}` : r.kind === "set" ? `${r.label}: ${r.to}` : `${r.label}: was ${r.from}`))
    .join("; ");

export const ROLE_LABELS = { admin: "Administrator", hr: "HR", viewer: "Viewer", employee: "Employee" };
export const roleLabel = (role) => ROLE_LABELS[role] ?? "";

// The label of an action ("employee.update" -> "Edited employee"); unknown ones are made readable instead of failing.
export const actionLabel = (value, actions = []) =>
  actions.find((a) => a.value === value)?.label ?? humanize(String(value).replace(/[._]/g, " ")).toLowerCase().replace(/^./, (c) => c.toUpperCase());

export const entityTypeLabel = (value, types = []) => types.find((t) => t.value === value)?.label ?? humanize(String(value).replace(/_/g, " ")).toLowerCase().replace(/^./, (c) => c.toUpperCase());

// Colour of the small badge by what kind of event it is.
export const actionTone = (value) => {
  if (/\.(delete|disable|deactivate|reject|login_failed)$/.test(value)) return "danger";
  if (/\.(create|add|approve|enable|lock|reactivate|invite)$/.test(value)) return "success";
  return "neutral";
};

export const formatWhen = (iso) =>
  new Date(iso).toLocaleString(undefined, { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

// Options for the dynamic filters: [{ value, label }]. Actions are grouped by prefixing the label with the group.
export const filterOptionsFromMeta = (meta) => ({
  actor: (meta?.actors ?? []).map((a) => ({ value: a.email, label: a.role ? `${a.email} (${roleLabel(a.role).toLowerCase()})` : a.email })),
  action: (meta?.actions ?? []).map((a) => ({ value: a.value, label: `${a.group}: ${a.label}` })),
  entityType: (meta?.entityTypes ?? []).map((t) => ({ value: t.value, label: t.label })),
});

export const AUDIT_CSV_COLUMNS = (meta) => [
  { header: "When (UTC)", value: (e) => e.createdAt },
  { header: "Person", value: (e) => e.actorEmail ?? "" },
  { header: "Role", value: (e) => roleLabel(e.actorRole) },
  { header: "Action", value: (e) => actionLabel(e.action, meta?.actions) },
  { header: "Record type", value: (e) => entityTypeLabel(e.entityType, meta?.entityTypes) },
  { header: "Record", value: (e) => e.entityLabel ?? "" },
  { header: "What happened", value: (e) => e.summary },
  { header: "Changes", value: (e) => changesText(e.changes) },
];

export const auditToCsv = (items, meta) => toCsv(items, AUDIT_CSV_COLUMNS(meta));
