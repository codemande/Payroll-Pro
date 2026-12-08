// Employee import (CSV / Excel): the rules, with no database and no HTTP, so they can be unit tested.
//
// The browser reads the file and sends the rows as JSON. NOTHING the browser says is trusted: this file re-validates
// every row with the same rules as "Add employee" (utils/schemas.js), finds duplicates inside the file and against
// the employees already saved, resolves position names, and decides what would happen to each row:
//
//   create  a new employee        update  an existing employee (matched by employee number, else by email)
//   skip    left alone (exists and the choice is "skip", or nothing would change)
//   error   cannot be imported, with every problem listed
//
// Both the preview and the real import call planImport(), so what the preview promised is what the import does.
import { validate } from "./validators.js";
import { employeeSchema } from "./schemas.js";

export const IMPORT_MAX_ROWS = 1000;
export const IMPORT_MAX_CELL = 500; // characters per cell
export const IMPORT_BODY_LIMIT = "1mb";

// The columns a file can fill. `required` ones must have a value on every row.
export const IMPORT_FIELDS = ["employeeNumber", "firstName", "lastName", "email", "phone", "position", "hireDate", "baseSalary", "taxRate", "isActive"];

// Same rules as the "Add employee" form; position is resolved by name below, isActive is read from words (yes / no / active ...).
const RULES = {
  employeeNumber: { ...employeeSchema.employeeNumber },
  firstName: { ...employeeSchema.firstName },
  lastName: { ...employeeSchema.lastName },
  email: employeeSchema.email,
  phone: employeeSchema.phone,
  hireDate: { ...employeeSchema.hireDate, dateOnly: true },
  baseSalary: employeeSchema.baseSalary,
  taxRate: employeeSchema.taxRate,
};

const blank = (v) => v === undefined || v === null || (typeof v === "string" && v.trim() === "");
const lower = (v) => String(v ?? "").trim().toLowerCase();

// "1,500.50" -> "1500.50" (only when the commas are real thousands separators; "1,5" stays and is rejected as not a number)
const THOUSANDS = /^\d{1,3}(,\d{3})+(\.\d+)?$/;
const cleanNumber = (s) => (THOUSANDS.test(s) ? s.replace(/,/g, "") : s);

const ACTIVE_WORDS = { true: true, yes: true, y: true, active: true, "1": true, false: false, no: false, n: false, inactive: false, "0": false };

// Turns what the browser sent for one cell into trimmed text ("" when empty), or { error }.
const cell = (v, label) => {
  if (blank(v)) return "";
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : { error: `${label} is not a valid number` };
  if (typeof v === "boolean") return String(v);
  if (typeof v !== "string") return { error: `${label} must be text` };
  const s = v.trim();
  if (s.length > IMPORT_MAX_CELL) return { error: `${label} is too long (at most ${IMPORT_MAX_CELL} characters)` };
  return s;
};

// Checks the request body of preview and import. Returns { error } or { rows, options, fileName }.
export const parseImportRequest = (body) => {
  if (body === null || typeof body !== "object" || Array.isArray(body)) return { error: "Request body must be a JSON object" };
  const { rows, options = {}, fileName } = body;
  if (!Array.isArray(rows)) return { error: "rows must be a list" };
  if (rows.length === 0) return { error: "The file has no employee rows" };
  if (rows.length > IMPORT_MAX_ROWS) return { error: `A file can have at most ${IMPORT_MAX_ROWS} rows (this one has ${rows.length}). Split it into smaller files.` };
  if (options === null || typeof options !== "object" || Array.isArray(options)) return { error: "options must be an object" };

  const onExisting = options.onExisting ?? "skip";
  if (!["skip", "update"].includes(onExisting)) return { error: "onExisting must be skip or update" };
  const onError = options.onError ?? "skip";
  if (!["skip", "stop"].includes(onError)) return { error: "onError must be skip or stop" };

  const name = typeof fileName === "string" ? fileName.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 200) : "";

  return { rows, options: { onExisting, onError }, fileName: name };
};

// Reads the position column: matched to a saved position by title (not case sensitive). Empty = no position.
const resolvePosition = (text, byTitle) => {
  if (!text) return { id: null };
  const hit = byTitle.get(lower(text));
  return hit ? { id: hit.id, title: hit.title } : { error: `Position "${text.length > 60 ? `${text.slice(0, 60)}…` : text}" does not exist. Add it on the Positions page first, or fix the spelling` };
};

const day = (v) => (v ? String(v).slice(0, 10) : null);

// What would change on an existing employee. Empty cells never clear anything. The employee number is never changed.
const changesFor = (existing, clean) => {
  const out = [];
  const set = (field, label, from, to) => out.push({ field, label, from, to });
  if (clean.firstName !== undefined && clean.firstName !== existing.firstName) set("firstName", "first name", existing.firstName, clean.firstName);
  if (clean.lastName !== undefined && clean.lastName !== existing.lastName) set("lastName", "last name", existing.lastName, clean.lastName);
  if (clean.email !== undefined && lower(clean.email) !== lower(existing.email)) set("email", "email", existing.email ?? null, clean.email);
  if (clean.phone !== undefined && clean.phone !== (existing.phone ?? "")) set("phone", "phone", existing.phone ?? null, clean.phone);
  if (clean.position !== undefined && clean.position !== (existing.position?.id ?? null)) set("position", "position", existing.position?.title ?? null, clean.positionTitle ?? null);
  if (clean.hireDate !== undefined && clean.hireDate !== day(existing.hireDate)) set("hireDate", "hire date", day(existing.hireDate), clean.hireDate);
  if (clean.taxRate !== undefined && clean.taxRate !== existing.taxRate) set("taxRate", "tax rate", existing.taxRate, clean.taxRate);
  if (clean.isActive !== undefined && clean.isActive !== existing.isActive) set("isActive", "active status", existing.isActive, clean.isActive);
  if (clean.baseSalary !== undefined && clean.baseSalary !== existing.baseSalary) set("baseSalary", "salary", existing.baseSalary, clean.baseSalary);
  return out;
};

const label = (clean, raw) => {
  const name = `${clean.firstName ?? ""} ${clean.lastName ?? ""}`.trim();
  return name || raw || "(no name)";
};

// Validates one raw row. Returns { errors: [..], clean } where clean has only the fields that had a value.
const readRow = (raw, byTitle) => {
  const errors = [];
  const clean = {};
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return { errors: ["This row is not valid"], clean };

  // text columns, numbers and dates: one rule at a time so every problem is reported, not only the first
  for (const [field, rule] of Object.entries(RULES)) {
    const text = cell(raw[field], rule.label);
    if (text && typeof text === "object") {
      errors.push(text.error);
      continue;
    }
    if (text === "") {
      if (rule.required) errors.push(`${rule.label} is required`);
      continue;
    }
    const value = field === "baseSalary" ? cleanNumber(text) : field === "taxRate" ? cleanNumber(text.replace(/\s*%$/, "")) : text;
    const parsed = validate({ [field]: value }, { [field]: rule });
    if (parsed.error) errors.push(parsed.error);
    else clean[field] = parsed.value[field];
  }
  if (clean.email) clean.email = clean.email.trim();

  // position
  const posText = cell(raw.position, "Position");
  if (posText && typeof posText === "object") errors.push(posText.error);
  else if (posText) {
    const p = resolvePosition(posText, byTitle);
    if (p.error) errors.push(p.error);
    else {
      clean.position = p.id;
      clean.positionTitle = p.title;
    }
  }

  // active status
  const activeText = cell(raw.isActive, "Active status");
  if (activeText && typeof activeText === "object") errors.push(activeText.error);
  else if (activeText) {
    const v = ACTIVE_WORDS[lower(activeText)];
    if (v === undefined) errors.push("Active status must be yes, no, active or inactive");
    else clean.isActive = v;
  }
  return { errors, clean };
};

// The plan for the whole file.
//   rows       raw rows from the request
//   employees  every saved employee (Employee.find())
//   positions  every saved position (Position.find())
//   options    { onExisting: "skip" | "update" }
// Returns { rows: [{ index, row, label, status, errors, warnings, matchedBy, existing, changes, clean }], counts }.
export const planImport = ({ rows, employees, positions, options }) => {
  const byTitle = new Map(positions.map((p) => [lower(p.title), p]));
  const byNumber = new Map(employees.map((e) => [lower(e.employeeNumber), e]));
  const byEmail = new Map();
  for (const e of employees) if (e.email && !byEmail.has(lower(e.email))) byEmail.set(lower(e.email), e);

  const seenNumber = new Map(); // number -> file row
  const seenEmail = new Map();
  const claimed = new Map(); // existing employee id -> file row that refers to it

  const plan = rows.map((raw, index) => {
    const rowNumber = Number.isInteger(raw?.row) && raw.row > 0 && raw.row < 1e7 ? raw.row : index + 2; // +2: row 1 is the header
    const { errors, clean } = readRow(raw, byTitle);
    const warnings = [];
    const entry = { index, row: rowNumber, label: label(clean, ""), status: "error", errors, warnings, matchedBy: null, existing: null, changes: [], clean };

    // duplicates inside the file (the first row wins, the later ones are flagged)
    if (clean.employeeNumber) {
      const key = lower(clean.employeeNumber);
      if (seenNumber.has(key)) errors.push(`Employee number ${clean.employeeNumber} is also used on row ${seenNumber.get(key)}`);
      else seenNumber.set(key, rowNumber);
    }
    if (clean.email) {
      const key = lower(clean.email);
      if (seenEmail.has(key)) errors.push(`Email ${clean.email} is also used on row ${seenEmail.get(key)}`);
      else seenEmail.set(key, rowNumber);
    }

    // does it already exist? By employee number first, then by email
    const numberHit = clean.employeeNumber ? byNumber.get(lower(clean.employeeNumber)) : undefined;
    const emailHit = clean.email ? byEmail.get(lower(clean.email)) : undefined;
    let existing = numberHit ?? emailHit ?? null;
    if (numberHit && emailHit && numberHit.id !== emailHit.id) {
      errors.push(`Employee number ${numberHit.employeeNumber} belongs to ${numberHit.firstName} ${numberHit.lastName}, but the email belongs to ${emailHit.firstName} ${emailHit.lastName}. Fix one of them`);
      existing = null;
    }
    if (existing) {
      entry.matchedBy = numberHit ? "employeeNumber" : "email";
      entry.existing = { id: existing.id, label: `${existing.firstName} ${existing.lastName}`.trim() + ` (#${existing.employeeNumber})` };
      if (claimed.has(existing.id)) errors.push(`Row ${claimed.get(existing.id)} already refers to the same employee (${entry.existing.label})`);
      else claimed.set(existing.id, rowNumber);
    }

    if (errors.length > 0) return entry;

    if (!existing) {
      entry.status = "create";
      if (clean.hireDate === undefined) warnings.push("No hire date: today's date will be used");
      if (clean.baseSalary === undefined) warnings.push("No salary: it will be saved as 0");
      return entry;
    }

    if (options.onExisting !== "update") {
      entry.status = "skip";
      entry.warnings.push(`Already exists as ${entry.existing.label} (matched by ${entry.matchedBy === "email" ? "email" : "employee number"}); left unchanged`);
      return entry;
    }
    if (entry.matchedBy === "email" && lower(clean.employeeNumber) !== lower(existing.employeeNumber)) {
      warnings.push(`Matched by email. The employee number stays ${existing.employeeNumber} (the file says ${clean.employeeNumber})`);
    }
    entry.changes = changesFor(existing, clean);
    if (entry.changes.length === 0) {
      entry.status = "skip";
      warnings.push("Already up to date; nothing to change");
    } else entry.status = "update";
    return entry;
  });

  const counts = { total: plan.length, create: 0, update: 0, skip: 0, error: 0 };
  for (const p of plan) counts[p.status] += 1;
  return { rows: plan, counts };
};

// What the API sends back about a planned row (no internals, no cleaned values the browser already has)
export const publicRow = (p) => ({
  row: p.row,
  label: p.label,
  status: p.status,
  errors: p.errors,
  warnings: p.warnings,
  matchedBy: p.matchedBy,
  existing: p.existing?.label ?? null,
  changes: p.changes.map((c) => c.label),
});

// Runs `work(item)` for every item, at most `limit` at a time. Never rejects: each result is { value } or { error }.
export const pool = async (items, limit, work) => {
  const results = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      try {
        results[i] = { value: await work(items[i], i) };
      } catch (error) {
        results[i] = { error };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
};
