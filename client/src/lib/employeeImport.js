// Employee import (CSV / Excel), the parts that need no browser and no server, so they can be unit tested:
// turning a sheet into a table, guessing which column is which, cleaning values, building the template and the problem report.
//
// The browser only prepares rows. The server checks every row again (server/src/utils/employeeImport.js) and has the last word.
import { toCsv } from "./csv.js";

export const IMPORT_MAX_ROWS = 1000;
export const IMPORT_MAX_BYTES = 2 * 1024 * 1024; // 2 MB: a thousand employees is well under 200 KB
export const IMPORT_ACCEPT = ".csv,.tsv,.txt,.xlsx";

// What a file can fill. `aliases` are header names (spaces, case and punctuation ignored) that are recognised automatically.
export const IMPORT_COLUMNS = [
  { key: "employeeNumber", label: "Employee number", required: true, example: ["EMP-2001", "EMP-2002"], hint: "Must be unique. It is how existing employees are recognised.",
    aliases: ["employeenumber", "employeeno", "employeeid", "empnumber", "empno", "empid", "staffnumber", "staffno", "staffid", "id", "number", "code", "employeecode", "payrollnumber"] },
  { key: "firstName", label: "First name", required: true, example: ["Ngozi", "Tunde"],
    aliases: ["firstname", "first", "givenname", "forename", "fname"] },
  { key: "lastName", label: "Last name", required: true, example: ["Eze", "Bello"],
    aliases: ["lastname", "last", "surname", "familyname", "lname"] },
  { key: "email", label: "Email", required: false, example: ["ngozi.eze@example.com", ""],
    aliases: ["email", "emailaddress", "workemail", "mail", "eaddress"] },
  { key: "phone", label: "Phone", required: false, example: ["+234 801 234 5678", ""],
    aliases: ["phone", "phonenumber", "mobile", "mobilenumber", "telephone", "tel", "cell", "cellphone", "contactnumber"] },
  { key: "position", label: "Position", required: false, example: ["Cashier", "Driver"], hint: "Must match a position you already have (Positions page).",
    aliases: ["position", "jobtitle", "title", "role", "designation", "job", "positiontitle"] },
  { key: "hireDate", label: "Hire date", required: false, example: ["2024-03-15", "2023-11-01"], hint: "Today is used when empty.",
    aliases: ["hiredate", "startdate", "dateofhire", "datehired", "hired", "joindate", "datejoined", "joined", "dateofjoining", "employmentdate", "dateofemployment"] },
  { key: "baseSalary", label: "Monthly salary", required: false, example: ["150000", "120000.50"], hint: "A number, no currency symbol. 0 is used when empty.",
    aliases: ["basesalary", "salary", "monthlysalary", "basicsalary", "basicpay", "basepay", "grosssalary", "wage", "pay", "monthlypay"] },
  { key: "taxRate", label: "Tax rate (%)", required: false, example: ["10", "7.5"], hint: "0 to 100.",
    aliases: ["taxrate", "tax", "taxpercent", "taxpercentage", "taxratepercent", "taxrate%", "tax%"] },
  { key: "isActive", label: "Active (yes/no)", required: false, example: ["yes", "yes"], hint: "yes, no, active or inactive. Active is used when empty.",
    aliases: ["active", "isactive", "status", "employmentstatus", "activestatus"] },
];

export const REQUIRED_KEYS = IMPORT_COLUMNS.filter((c) => c.required).map((c) => c.key);

const norm = (h) => String(h ?? "").toLowerCase().replace(/[^a-z0-9%]/g, "");

/* ---------- sheet -> table ---------- */

const isBlankCell = (v) => v === null || v === undefined || (typeof v === "string" && v.trim() === "");

// matrix: rows of cells as read from the file (strings, numbers, booleans, Dates). The first non-empty row is the header.
// Returns { headers: [text], rows: [{ row: <line number in the file>, cells: [...] }] }.
export const tableFromMatrix = (matrix) => {
  const list = Array.isArray(matrix) ? matrix : [];
  const headerAt = list.findIndex((r) => Array.isArray(r) && r.some((c) => !isBlankCell(c)));
  if (headerAt === -1) return { headers: [], rows: [] };

  const width = Math.max(...list.slice(headerAt).map((r) => (Array.isArray(r) ? r.length : 0)));
  const seen = new Map();
  const headers = Array.from({ length: width }, (_, i) => {
    let name = isBlankCell(list[headerAt][i]) ? `Column ${i + 1}` : String(list[headerAt][i]).trim();
    const n = (seen.get(name.toLowerCase()) ?? 0) + 1; // two columns with the same title stay distinguishable
    seen.set(name.toLowerCase(), n);
    if (n > 1) name = `${name} (${n})`;
    return name;
  });

  const rows = [];
  for (let i = headerAt + 1; i < list.length; i++) {
    const r = Array.isArray(list[i]) ? list[i] : [];
    if (r.every(isBlankCell)) continue; // empty lines (often at the end of a sheet) are not employees
    rows.push({ row: i + 1, cells: Array.from({ length: width }, (_, k) => r[k] ?? null) });
  }
  return { headers, rows };
};

/* ---------- column guessing ---------- */

// -> { employeeNumber: <column index or -1>, ... }. Each file column is used at most once; exact names win over partial ones.
export const guessMapping = (headers) => {
  const used = new Set();
  const mapping = Object.fromEntries(IMPORT_COLUMNS.map((c) => [c.key, -1]));
  const normalized = headers.map(norm);
  for (const c of IMPORT_COLUMNS) {
    const i = normalized.findIndex((h, idx) => !used.has(idx) && c.aliases.includes(h) );
    if (i !== -1) {
      mapping[c.key] = i;
      used.add(i);
    }
  }
  // the label itself ("Monthly salary", "Tax rate (%)") is also recognised
  for (const c of IMPORT_COLUMNS) {
    if (mapping[c.key] !== -1) continue;
    const i = normalized.findIndex((h, idx) => !used.has(idx) && h === norm(c.label));
    if (i !== -1) {
      mapping[c.key] = i;
      used.add(i);
    }
  }
  return mapping;
};

export const missingRequired = (mapping) => IMPORT_COLUMNS.filter((c) => c.required && !(mapping[c.key] >= 0)).map((c) => c.label);

/* ---------- values ---------- */

export const DATE_FORMATS = [
  { value: "ymd", label: "Year-month-day (2024-03-15)" },
  { value: "dmy", label: "Day/month/year (15/03/2024)" },
  { value: "mdy", label: "Month/day/year (03/15/2024)" },
];

const pad = (n) => String(n).padStart(2, "0");
const isoDay = (y, m, d) => {
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? `${y}-${pad(m)}-${pad(d)}` : null;
};
const SLASHED = /^(\d{1,4})[/.\-\s](\d{1,2})[/.\-\s](\d{1,4})$/;

// Which order do the dates in this column use? Decided from the data where it is unambiguous (a day above 12 gives it away).
export const detectDateFormat = (values) => {
  let dmy = false;
  let mdy = false;
  let other = false; // slashed dates that could be read either way
  for (const v of values) {
    if (typeof v !== "string") continue;
    const m = SLASHED.exec(v.trim());
    if (!m) continue;
    const [a, b] = [Number(m[1]), Number(m[2])];
    if (m[1].length === 4) continue; // year first is never ambiguous
    if (a > 12 && b <= 12) dmy = true;
    else if (b > 12 && a <= 12) mdy = true;
    else other = true;
  }
  if (dmy && !mdy) return { format: "dmy", certain: true };
  if (mdy && !dmy) return { format: "mdy", certain: true };
  if (dmy && mdy) return { format: "dmy", certain: false }; // the column mixes both: the user must look
  if (other) return { format: "dmy", certain: false }; // day first unless the user says otherwise
  return { format: "ymd", certain: true }; // ISO dates, or no dates at all
};

// Excel stores dates as numbers of days since 1899-12-30; a date cell that lost its date format arrives like this
const fromSerial = (n) => {
  if (!Number.isFinite(n) || n < 20000 || n > 80000) return null;
  const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(n) * 86400000);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
};

// A date cell -> "YYYY-MM-DD". Anything that cannot be read is passed on unchanged so the server reports it by name.
export const toIsoDate = (v, format = "ymd") => {
  if (isBlankCell(v)) return "";
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? "" : `${v.getUTCFullYear()}-${pad(v.getUTCMonth() + 1)}-${pad(v.getUTCDate())}`;
  if (typeof v === "number") return fromSerial(v) ?? String(v);
  const s = String(v).trim();
  if (/^\d{4}-\d{2}-\d{2}(T.*)?$/.test(s)) return s.slice(0, 10);
  const m = SLASHED.exec(s);
  if (!m) return s;
  const [a, b, c] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const year = (y) => (y < 100 ? (y > 50 ? 1900 + y : 2000 + y) : y);
  if (m[1].length === 4) return isoDay(a, b, c) ?? s;
  if (format === "mdy") return isoDay(year(c), a, b) ?? s;
  return isoDay(year(c), b, a) ?? s; // day first
};

// One cell as the server wants it: text stays text, numbers stay numbers, Dates become text, empty becomes "".
const plain = (v) => {
  if (isBlankCell(v)) return "";
  if (v instanceof Date) return toIsoDate(v);
  if (typeof v === "string") return v.trim();
  return v;
};

// mapping: { key: column index | -1 }. Returns the rows to send: [{ row, employeeNumber, firstName, ... }]
export const buildRecords = (table, mapping, { dateFormat = "ymd" } = {}) =>
  table.rows.map(({ row, cells }) => {
    const rec = { row };
    for (const c of IMPORT_COLUMNS) {
      const i = mapping[c.key];
      if (!(i >= 0)) continue;
      const raw = cells[i];
      // Excel stores a phone number or employee number typed as digits as a number: keep it as text (whole numbers only)
      rec[c.key] = c.key === "hireDate" ? toIsoDate(raw, dateFormat) : (c.key === "employeeNumber" || c.key === "phone") && typeof raw === "number" ? String(raw) : plain(raw);
    }
    return rec;
  });

// A few values of one file column, for the mapping step ("does this look right?")
export const sampleValues = (table, index, count = 3) => {
  if (!(index >= 0)) return [];
  const out = [];
  for (const { cells } of table.rows) {
    const v = plain(cells[index]);
    if (v !== "") out.push(String(v));
    if (out.length >= count) break;
  }
  return out;
};

/* ---------- template and report ---------- */

export const templateCsv = () =>
  toCsv([0, 1], IMPORT_COLUMNS.map((c) => ({ header: c.label, value: (i) => c.example[i] })));

export const TEMPLATE_FILE_NAME = "employee-import-template.csv";

export const STATUS_LABELS = { create: "Will be added", update: "Will be updated", skip: "Skipped", error: "Problem" };
export const RESULT_LABELS = { created: "Added", updated: "Updated", skipped: "Skipped", error: "Not imported", "not imported": "Not imported" };

// Rows that did not get in, with the reason, plus the values from the file so the user can fix the file and upload again.
export const problemReportCsv = (resultRows, records) => {
  const byRow = new Map(records.map((r) => [r.row, r]));
  const bad = resultRows.filter((r) => r.errors.length > 0 || r.result === "error");
  const columns = [
    { header: "File row", value: (r) => r.row },
    { header: "Problem", value: (r) => r.errors.join("; ") },
    ...IMPORT_COLUMNS.map((c) => ({ header: c.label, value: (r) => byRow.get(r.row)?.[c.key] ?? "" })),
  ];
  return { csv: toCsv(bad, columns), count: bad.length };
};

// Every row with what happened to it (for a full record of the import)
export const fullReportCsv = (resultRows, records) => {
  const byRow = new Map(records.map((r) => [r.row, r]));
  const columns = [
    { header: "File row", value: (r) => r.row },
    { header: "Result", value: (r) => RESULT_LABELS[r.result] ?? STATUS_LABELS[r.status] ?? r.status },
    { header: "Notes", value: (r) => [...r.errors, ...r.warnings].join("; ") },
    ...IMPORT_COLUMNS.map((c) => ({ header: c.label, value: (r) => byRow.get(r.row)?.[c.key] ?? "" })),
  ];
  return toCsv(resultRows, columns);
};

// Plain-English problems for a file that cannot be read at all
export const checkFileBasics = (file) => {
  if (!file) return "Choose a file first";
  const name = String(file.name || "").toLowerCase();
  if (name.endsWith(".xls")) return "Old Excel files (.xls) are not supported. In Excel choose File > Save As > Excel Workbook (.xlsx) or CSV, then upload that.";
  if (!/\.(csv|tsv|txt|xlsx)$/.test(name)) return "Upload a .csv or .xlsx file";
  if (file.size === 0) return "That file is empty";
  if (file.size > IMPORT_MAX_BYTES) return `That file is too large (${(file.size / 1024 / 1024).toFixed(1)} MB). The limit is ${IMPORT_MAX_BYTES / 1024 / 1024} MB.`;
  return "";
};

export const checkTable = (table) => {
  if (table.headers.length === 0) return "The file has no data. The first row must contain column names.";
  if (table.rows.length === 0) return "The file has column names but no employee rows.";
  if (table.rows.length > IMPORT_MAX_ROWS) return `The file has ${table.rows.length} employee rows. The limit is ${IMPORT_MAX_ROWS} per file; split it into smaller files.`;
  return "";
};
