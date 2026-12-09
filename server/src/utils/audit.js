// The audit log: who changed what and when. Controllers call recordAudit(req, { ... }) AFTER a change succeeded.
//
// Rules this file enforces so the controllers cannot get them wrong:
//   - It never throws. A failing audit write is logged to the server console and the user's request still succeeds
//     (so the app keeps working if migration 008 has not been run yet).
//   - Secrets never get in: any key that looks like a password, token or secret is replaced with "[redacted]",
//     at any depth, in `changes` and `metadata`. Callers should not pass secrets in the first place.
//   - The actor (id, email, role) always comes from the signed-in user (req.user), never from the request body.
import { randomUUID } from "node:crypto";
import AuditLog from "../models/AuditLog.model.js";
import User from "../models/User.model.js";
import Role from "../models/Role.model.js";
import { currentCompanyId, currentCompany, runWithCompany } from "../config/companyContext.js";

const SECRET_KEY = /pass(word)?|pwd|hash|token|secret|jwt|authorization|cookie|api[-_]?key|credential/i;
const MAX_STRING = 500;
const MAX_ITEMS = 50;

// Deep copy that redacts secrets and keeps the log compact (long text is cut, long lists are cut).
export const sanitize = (value, depth = 0) => {
  if (value === null || value === undefined) return value ?? null;
  if (typeof value === "string") return value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}…` : value;
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (value instanceof Date) return value.toISOString();
  if (depth > 6) return "[too deep]";
  if (Array.isArray(value)) return value.slice(0, MAX_ITEMS).map((v) => sanitize(v, depth + 1));
  if (typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (k === "_id") continue;
      out[k] = SECRET_KEY.test(k) ? "[redacted]" : sanitize(v, depth + 1);
    }
    return out;
  }
  return String(value);
};

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// { field: { from, to } } for the fields that differ. Pass plain snapshots (see the snapshot helpers below).
// A missing `before` (create) gives only `to`; a missing `after` (delete) gives only `from`.
export const diff = (before, after) => {
  const out = {};
  const keys = new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})]);
  for (const k of keys) {
    if (before && after) {
      if (!same(before[k], after[k])) out[k] = { from: before[k] ?? null, to: after[k] ?? null };
    } else if (after) {
      if (after[k] !== null && after[k] !== undefined) out[k] = { to: after[k] };
    } else if (before[k] !== null && before[k] !== undefined) {
      out[k] = { from: before[k] };
    }
  }
  return out;
};

/* ---------- readable snapshots: only the fields worth showing, in plain values ---------- */
const day = (v) => (v ? String(v).slice(0, 10) : null);
export const snap = {
  employee: (e) => e && ({
    employeeNumber: e.employeeNumber, firstName: e.firstName, lastName: e.lastName, email: e.email ?? null, phone: e.phone ?? null,
    position: e.position?.title ?? null, hireDate: day(e.hireDate), isActive: e.isActive, baseSalary: e.baseSalary, taxRate: e.taxRate,
  }),
  position: (p) => p && ({ title: p.title, department: p.department ?? null }),
  deductionType: (t) => t && ({ name: t.name, description: t.description ?? null, defaultPercentage: t.defaultPercentage ?? null, isActive: t.isActive }),
  leaveType: (t) => t && ({ name: t.name, isPaid: t.isPaid, defaultDays: t.defaultDays, isActive: t.isActive }),
  salary: (h) => h && ({ previousSalary: h.previousSalary, newSalary: h.newSalary, effectiveDate: day(h.effectiveDate), reason: h.reason ?? null }),
  employeeDeduction: (d) => d && ({
    deductionType: d.deductionType?.name ?? d.deductionType, percentage: d.percentage, startDate: day(d.startDate), endDate: day(d.endDate),
  }),
  leaveRequest: (r) => r && ({ startDate: day(r.startDate), endDate: day(r.endDate), days: r.days, reason: r.reason ?? null, status: r.status }),
  taxRule: (r) => r && ({
    name: r.name, description: r.description ?? null, effectiveFrom: r.effectiveFrom, isActive: r.isActive, taxMethod: r.taxMethod,
    flatRate: r.flatRate, annualAllowance: r.annualAllowance,
    brackets: (r.brackets ?? []).map((b) => `${b.from}-${b.to ?? "up"} @ ${b.rate}%`),
    contributions: (r.contributions ?? []).map((c) => `${c.name}: employee ${c.employeeValue}${c.type === "percentage" ? "%" : ""}, employer ${c.employerValue}${c.type === "percentage" ? "%" : ""}`),
  }),
};

// "first name, phone" for a summary line
const FIELD_LABELS = {
  employeeNumber: "employee number", firstName: "first name", lastName: "last name", hireDate: "hire date", isActive: "active status",
  baseSalary: "salary", taxRate: "tax rate", newSalary: "new salary", previousSalary: "previous salary", effectiveDate: "effective date",
  defaultPercentage: "default percentage", defaultDays: "default days", isPaid: "paid", startDate: "start date", endDate: "end date",
  effectiveFrom: "effective from", taxMethod: "tax method", flatRate: "flat rate", annualAllowance: "annual allowance",
};
export const fieldList = (changes) =>
  Object.keys(changes ?? {})
    .map((k) => FIELD_LABELS[k] ?? k.replace(/([A-Z])/g, " $1").toLowerCase())
    .join(", ");

export const employeeLabel = (e) => (e ? `${e.firstName} ${e.lastName}`.trim() + (e.employeeNumber ? ` (#${e.employeeNumber})` : "") : null);
export const monthLabel = (period) => new Date(`${period}-15T00:00:00Z`).toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
// Amounts in audit summaries are plain numbers; the decimals follow the company's currency (JPY 0, USD 2).
export const money = (n) => (n === null || n === undefined ? "?" : Number(n).toLocaleString("en-US", { maximumFractionDigits: currentCompany()?.decimals ?? 2 }));

/* ---------- who did it ---------- */
export const whoIs = async (userId) => {
  if (!userId) return { actorId: null, actorEmail: null, actorRole: null };
  const [user, role] = await Promise.all([User.findById(userId).catch(() => null), Role.roleOf(userId).catch(() => null)]);
  return { actorId: userId, actorEmail: user?.email ?? null, actorRole: role ?? null };
};

// Repeated, low-value events (demo sign-ins, failed sign-ins) are written at most once per `throttleMs` for the same
// key, so a loop of requests cannot flood the log. Kept in memory: it resets when the server restarts.
const lastWritten = new Map();
const throttled = (key, ms) => {
  const now = Date.now();
  if (now - (lastWritten.get(key) ?? 0) < ms) return true;
  lastWritten.set(key, now);
  if (lastWritten.size > 2000) for (const [k, t] of lastWritten) if (now - t > ms) lastWritten.delete(k);
  return false;
};
export const resetAuditThrottle = () => lastWritten.clear();

const buildEntry = (actor, e) => {
  const changes = e.changes && Object.keys(e.changes).length ? sanitize(e.changes) : null;
  return {
    ...actor,
    action: e.action,
    entityType: e.entityType,
    entityId: e.entityId ?? null,
    entityLabel: e.entityLabel ? String(e.entityLabel).slice(0, 200) : null,
    employeeId: e.employeeId ?? null,
    summary: String(e.summary).slice(0, 500),
    changes,
    metadata: e.metadata ? sanitize(e.metadata) : null,
    ...(e.createdAt ? { createdAt: e.createdAt } : {}),
  };
};

let lastErrorAt = 0;
const logFailure = (error) => {
  if (Date.now() - lastErrorAt < 60_000) return;
  lastErrorAt = Date.now();
  const hint = /audit_log|relation|does not exist|schema cache/i.test(error?.message ?? "") ? " (has supabase/migrations/008_audit_log.sql been run?)" : "";
  console.error(`Audit log write failed${hint}:`, error?.message || error);
};

// req: the Express request of the signed-in user (or { user: { id } }), or pass { actor } to name the actor yourself
// (sign-in, where there is no cookie yet). One entry or a list of entries (bulk actions) can be given.
export const recordAudit = async (req, entry, { actor, throttleKey, throttleMs = 10 * 60 * 1000 } = {}) => {
  try {
    const list = [].concat(entry);
    if (list.length === 0) return;
    if (throttleKey && throttled(throttleKey, throttleMs)) return;
    const who = actor ?? (await whoIs(req?.user?.id));
    const entries = list.map((e) => buildEntry(who, e));
    const write = async () => (entries.length === 1 ? AuditLog.create(entries[0]) : AuditLog.createMany(entries));
    if (currentCompanyId()) return await write(); // inside a request: the log of the current company
    // Outside a company (signing in): the entry goes into the log of EVERY company the login belongs to,
    // so each company's administrators can see that person's sign-ins.
    for (const m of await Role.membershipsOf(who.actorId)) await runWithCompany(m.companyId, write);
  } catch (error) {
    logFailure(error);
  }
};

/* ---------- what the API shows ---------- */
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
export const maskEmail = (email) => {
  const [name, domain] = String(email).split("@");
  return `${name.slice(0, 2)}***@${domain}`;
};

// The read-only demo account is for strangers visiting the live site: hide real e-mail addresses from what it sees.
export const forViewer = (entry) => JSON.parse(JSON.stringify(entry).replace(EMAIL_RE, (m) => (m.toLowerCase().endsWith("@payrollpro.example") ? m : maskEmail(m))));

// Bulk actions: one entry per affected record (so each employee's History is complete), all sharing a batch id.
export const newBatchId = () => randomUUID();
