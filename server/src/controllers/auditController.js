// Read side of the audit log. There is no write endpoint: entries are only ever added by the server itself
// (utils/audit.js) when something changes, and can never be edited or deleted.
import AuditLog from "../models/AuditLog.model.js";
import Role from "../models/Role.model.js";
import { isUuid } from "../config/db.js";
import { sendDbError } from "../utils/httpErrors.js";
import { forViewer, maskEmail } from "../utils/audit.js";
import { AUDIT_ACTIONS, AUDIT_ENTITY_TYPES, ACTION_VALUES, ENTITY_TYPE_VALUES } from "../utils/auditCatalog.js";

export const EXPORT_MAX = 5000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const validDate = (s) => DATE_RE.test(s) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;

const one = (query, name) => {
  const v = query?.[name];
  if (v === undefined || v === "") return { absent: true };
  if (typeof v !== "string") return { error: `${name} must be a single value` };
  return { value: v.trim() };
};

// Returns { error } or { value: { filters, page, pageSize } }
export const parseAuditQuery = (query, { forEmployee } = {}) => {
  const filters = {};
  const text = (name, max = 100) => {
    const r = one(query, name);
    if (r.error) return r;
    if (!r.absent) {
      if (r.value.length > max) return { error: `${name} can be at most ${max} characters` };
      filters[name] = r.value;
    }
    return {};
  };
  for (const name of ["q", "actor"]) {
    const r = text(name);
    if (r.error) return r;
  }
  const action = one(query, "action");
  if (action.error) return action;
  if (!action.absent) {
    const wanted = action.value.split(",").filter(Boolean);
    if (wanted.length > 20 || wanted.some((a) => !ACTION_VALUES.includes(a))) return { error: "action is not valid" };
    filters.action = wanted;
  }
  const type = one(query, "entityType");
  if (type.error) return type;
  if (!type.absent) {
    if (!ENTITY_TYPE_VALUES.includes(type.value)) return { error: `entityType must be one of: ${ENTITY_TYPE_VALUES.join(", ")}` };
    filters.entityType = type.value;
  }
  const emp = one(query, "employeeId");
  if (emp.error) return emp;
  if (!emp.absent) {
    if (!isUuid(emp.value)) return { error: "employeeId is not valid" };
    filters.employeeId = emp.value;
  }
  for (const name of ["from", "to"]) {
    const r = one(query, name);
    if (r.error) return r;
    if (!r.absent) {
      if (!validDate(r.value)) return { error: `${name} must be a date (YYYY-MM-DD)` };
      filters[name] = r.value;
    }
  }
  if (filters.from && filters.to && filters.to < filters.from) return { error: "The end date cannot be before the start date" };
  if (forEmployee) filters.employeeId = forEmployee;

  // The only sortable column is the time (the page's "When" header); newest first unless dir=asc
  const sort = one(query, "sort");
  if (sort.error) return sort;
  if (!sort.absent && sort.value !== "time") return { error: "sort must be: time" };
  const dir = one(query, "dir");
  if (dir.error) return dir;
  if (!dir.absent && dir.value !== "asc" && dir.value !== "desc") return { error: "dir must be asc or desc" };
  const ascending = dir.value === "asc";

  const num = (name, min, max, fallback) => {
    const r = one(query, name);
    if (r.error) return r;
    if (r.absent) return { value: fallback };
    if (!/^\d+$/.test(r.value) || Number(r.value) < min || Number(r.value) > max) return { error: `${name} must be a whole number from ${min} to ${max}` };
    return { value: Number(r.value) };
  };
  const page = num("page", 1, 100000, 1);
  if (page.error) return page;
  const pageSize = num("pageSize", 1, 100, 20);
  if (pageSize.error) return pageSize;
  return { value: { filters, page: page.value, pageSize: pageSize.value, ascending } };
};

const isViewer = async (req) => (await Role.roleOf(req.user.id)) === "viewer";
const present = (items, viewer) => (viewer ? items.map(forViewer) : items);

const respondPaged = async (req, res, parsed) => {
  const viewer = await isViewer(req);
  const { items, total } = await AuditLog.search(parsed.filters, { page: parsed.page, pageSize: parsed.pageSize, ascending: parsed.ascending });
  const pages = Math.max(1, Math.ceil(total / parsed.pageSize));
  res.json({ items: present(items, viewer), total, page: parsed.page, pageSize: parsed.pageSize, pages });
};

// GET /api/audit-log?q=&actor=&action=a,b&entityType=&employeeId=&from=&to=&page=&pageSize=
export const listAudit = async (req, res) => {
  try {
    const parsed = parseAuditQuery(req.query);
    if (parsed.error) return res.status(400).json({ message: parsed.error });
    await respondPaged(req, res, parsed.value);
  } catch (error) {
    sendDbError(res, error, "Failed to load the audit log");
  }
};

// GET /api/audit-log/export?(same filters) -> every matching entry, at most EXPORT_MAX (the page turns it into a CSV)
export const exportAudit = async (req, res) => {
  try {
    const parsed = parseAuditQuery(req.query);
    if (parsed.error) return res.status(400).json({ message: parsed.error });
    const viewer = await isViewer(req);
    const items = await AuditLog.searchAll(parsed.value.filters, EXPORT_MAX + 1, parsed.value.ascending);
    res.json({ items: present(items.slice(0, EXPORT_MAX), viewer), truncated: items.length > EXPORT_MAX, max: EXPORT_MAX });
  } catch (error) {
    sendDbError(res, error, "Failed to export the audit log");
  }
};

// GET /api/audit-log/meta -> the lists behind the filter drop-downs
export const auditMeta = async (req, res) => {
  try {
    const viewer = await isViewer(req);
    const actors = (await AuditLog.actors()).map((a) => ({ ...a, email: viewer && !a.email.endsWith("@payrollpro.example") ? maskEmail(a.email) : a.email }));
    res.json({ actions: AUDIT_ACTIONS, entityTypes: AUDIT_ENTITY_TYPES, actors });
  } catch (error) {
    sendDbError(res, error, "Failed to load the audit filters");
  }
};

// GET /api/employees/:id/history?page=&pageSize=&action=... -> the changes that concern one employee
export const employeeHistory = async (req, res) => {
  try {
    const empty = { items: [], total: 0, page: 1, pageSize: 20, pages: 1 };
    if (!isUuid(req.params.id)) return res.json(empty);
    const parsed = parseAuditQuery({ ...req.query, employeeId: undefined }, { forEmployee: req.params.id });
    if (parsed.error) return res.status(400).json({ message: parsed.error });
    await respondPaged(req, res, parsed.value);
  } catch (error) {
    sendDbError(res, error, "Failed to load the history");
  }
};
