// A tiny in-memory stand-in for Supabase's REST API (PostgREST), for API tests.
// Supports what the models use: select with eq filters, order, limit/offset, insert, update, delete,
// `return=representation`, single-object responses and unique indexes.
// It also mimics the payroll-run database triggers (a locked run and its lines cannot be changed),
// so tests can show the API and the "database" agree. The real triggers live in migration 004.
//
// COMPANIES: like the real database after migration 012, every business row has a company_id. To keep older fixtures
// (written before companies existed) working, a row WITHOUT company_id counts as belonging to the default company
// "Company 1" (DEFAULT_COMPANY_ID), which is exactly what migration 012 does to existing data. If `tables.companies`
// does not exist, the default company is answered for reads of that table. Tests about several companies put their
// own companies and company_id values in the tables. The same-company triggers of migration 012 are mimicked too.
import { randomUUID } from "node:crypto";
import { COMPANY_TABLES } from "../config/companyContext.js";

export const DEFAULT_COMPANY_ID = "c0c0c0c0-0000-4000-8000-000000000001";
export const DEFAULT_COMPANY = { id: DEFAULT_COMPANY_ID, name: "Company 1", legal_name: null, country: null, currency: "USD", locale: "en-US", address: null, is_active: true, created_at: "2020-01-01T00:00:00Z", updated_at: "2020-01-01T00:00:00Z" };

// Mimics migration 012's enforce_same_company triggers: [table, column, referenced table]
const SAME_COMPANY = [
  ["employees", "position_id", "positions"],
  ["employee_deductions", "employee_id", "employees"],
  ["employee_deductions", "deduction_type_id", "deduction_types"],
  ["salary_history", "employee_id", "employees"],
  ["leave_requests", "employee_id", "employees"],
  ["leave_requests", "leave_type_id", "leave_types"],
  ["attendance_records", "employee_id", "employees"],
  ["employee_accounts", "employee_id", "employees"],
  ["payroll_run_lines", "run_id", "payroll_runs"],
];
const rowVal = (row, key) => (key === "company_id" ? row.company_id ?? DEFAULT_COMPANY_ID : row[key]);

export const installFakeSupabase = (tables, { unique = {}, missingTables = [] } = {}) => {
  const realFetch = globalThis.fetch;
  const calls = [];

  const respond = (status, body, headers = {}) =>
    new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });
  const dbError = (status, code, message) => respond(status, { code, message, details: null, hint: null });

  const matches = (row, params) => {
    for (const [key, val] of params) {
      if (["select", "order", "limit", "offset", "columns", "on_conflict", "or"].includes(key)) continue;
      const m = /^eq\.(.*)$/.exec(val);
      if (m && String(rowVal(row, key)) !== decodeURIComponent(m[1])) return false;
      const ne = /^neq\.(.*)$/.exec(val);
      if (ne && String(rowVal(row, key)) === decodeURIComponent(ne[1])) return false;
      const is = /^is\.(null|true|false)$/.exec(val);
      if (is) {
        const v = rowVal(row, key);
        if (is[1] === "null" ? !(v === null || v === undefined) : v !== (is[1] === "true")) return false;
      }
      const c = /^(gte|lte|gt|lt)\.(.*)$/.exec(val);
      if (c) {
        const v = decodeURIComponent(c[2]);
        const x = String(rowVal(row, key));
        if (c[1] === "gte" && !(x >= v)) return false;
        if (c[1] === "lte" && !(x <= v)) return false;
        if (c[1] === "gt" && !(x > v)) return false;
        if (c[1] === "lt" && !(x < v)) return false;
      }
      const lk = /^(i?like)\.(.*)$/.exec(val);
      if (lk) {
        const re = new RegExp("^" + lk[2].replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/[%*]/g, ".*") + "$", lk[1] === "ilike" ? "i" : "");
        if (!re.test(String(row[key] ?? ""))) return false;
      }
      const inn = /^in\.\((.*)\)$/.exec(val);
      if (inn && !inn[1].split(",").map((x) => decodeURIComponent(x).replace(/^"|"$/g, "")).includes(String(rowVal(row, key)))) return false;
    }
    return true;
  };

  const sortRows = (rows, order) => {
    if (!order) return rows;
    const keys = order.split(",").map((o) => {
      const [col, dir] = o.split(".");
      return { col, dir: dir === "desc" ? -1 : 1 };
    });
    return [...rows].sort((a, b) => {
      for (const { col, dir } of keys) {
        if (a[col] < b[col]) return -1 * dir;
        if (a[col] > b[col]) return 1 * dir;
      }
      return 0;
    });
  };

  // Mimics migration 004's triggers
  const lockedGuard = (table, row) => {
    if (table === "payroll_runs" && row.status === "locked") return "Payroll run is locked and cannot be changed or deleted";
    if (table === "payroll_run_lines") {
      const run = tables.payroll_runs?.find((r) => r.id === row.run_id);
      if (run?.status === "locked") return "Payroll run is locked: its payslip lines cannot be changed";
    }
    return null;
  };

  // migration 012: a row can only point at rows of its own company
  const crossCompany = (table, row) => {
    for (const [t, col, ref] of SAME_COMPANY) {
      if (t !== table || row[col] === null || row[col] === undefined) continue;
      const target = (tables[ref] || []).find((x) => x.id === row[col]);
      if (target && rowVal(target, "company_id") !== rowVal(row, "company_id")) return `Cross-company reference refused: ${col} does not belong to this company`;
    }
    return null;
  };

  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input?.url ?? input));
    if (url.origin !== "https://test.supabase.co") return realFetch(input, init);
    const table = /\/rest\/v1\/([a-z_]+)/.exec(url.pathname)?.[1];
    if (!table) return respond(404, { message: "not found" });
    const method = (init.method || input.method || "GET").toUpperCase();
    // A table whose migration has not been run: PostgREST answers with this error (tests use it for "migration missing" paths)
    if (missingTables.includes(table)) return dbError(404, "PGRST205", `Could not find the table 'public.${table}' in the schema cache`);
    const headers = new Headers(init.headers || {});
    const wantsObject = (headers.get("accept") || "").includes("vnd.pgrst.object");
    const wantsRows = (headers.get("prefer") || "").includes("return=representation");
    // Reading a table nobody has written to must not create it (tests compare whole-database snapshots)
    const rows = method === "GET" || method === "HEAD" ? (tables[table] ?? (table === "companies" ? [DEFAULT_COMPANY] : [])) : (tables[table] ??= (table === "companies" ? [structuredClone(DEFAULT_COMPANY)] : []));
    const params = [...url.searchParams.entries()];
    calls.push({ method, table, url: url.href });

    // Embedded rows, e.g. select=*,position:positions(*): look the related row up by "<table minus s>_id".
    // Applied to reads and to writes that ask for the row back (like PostgREST does).
    const embeds = [...(url.searchParams.get("select") || "").matchAll(/(\w+):(\w+)\(\*\)/g)];
    const withEmbeds = (r) => {
      const copy = structuredClone(r);
      if (COMPANY_TABLES.has(table) && copy.company_id === undefined) copy.company_id = DEFAULT_COMPANY_ID; // what migration 012 would have stored
      for (const [, alias, other] of embeds) {
        if (copy[alias] === undefined) copy[alias] = structuredClone((tables[other] || []).find((x) => x.id === r[`${other.replace(/s$/, "")}_id`]) ?? null);
      }
      return copy;
    };

    const sendRows = (list, status = 200) => {
      if (wantsObject) {
        if (list.length !== 1) return dbError(406, "PGRST116", "The result contains " + list.length + " rows");
        return respond(status, list[0]);
      }
      return respond(status, list, sendRows.headers);
    };

    // or=(summary.ilike.*x*,actor_email.ilike.*x*): each part is column.operator.value; supports ilike / like / eq
    const orMatches = (row) => {
      const raw = url.searchParams.get("or");
      if (!raw) return true;
      return raw.replace(/^\(|\)$/g, "").split(",").some((part) => {
        const [col, op, ...rest] = part.split(".");
        return matches(row, [[col, `${op}.${rest.join(".")}`]]);
      });
    };

    if (method === "GET" || method === "HEAD") {
      let out = sortRows(rows.filter((r) => matches(r, params) && orMatches(r)), url.searchParams.get("order"));
      const total = out.length; // for Prefer: count=exact
      const offset = Number(url.searchParams.get("offset") || 0);
      const limit = url.searchParams.get("limit");
      out = out.slice(offset, limit ? offset + Number(limit) : undefined);
      const counted = (headers.get("prefer") || "").includes("count=exact") ? { "Content-Range": `${offset}-${Math.max(offset, offset + out.length - 1)}/${total}` } : {};
      sendRows.headers = counted;
      return sendRows(out.map(withEmbeds));
    }

    const body = init.body ? JSON.parse(init.body) : undefined;

    if (method === "POST" && url.searchParams.get("on_conflict")) {
      // upsert (Prefer: resolution=merge-duplicates)
      const cols = url.searchParams.get("on_conflict").split(",");
      const out = [];
      for (const b of Array.isArray(body) ? body : [body]) {
        const hit = rows.find((r) => cols.every((c) => rowVal(r, c) === rowVal(b, c)));
        if (hit) {
          Object.assign(hit, b, { updated_at: new Date().toISOString() });
          out.push(hit);
        } else {
          const item = { id: randomUUID(), created_at: new Date().toISOString(), updated_at: new Date().toISOString(), ...b };
          rows.push(item);
          out.push(item);
        }
      }
      return wantsRows ? sendRows(out.map((r) => structuredClone(r)), 201) : respond(201);
    }

    if (method === "POST") {
      const items = (Array.isArray(body) ? body : [body]).map((b) => ({
        id: randomUUID(),
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        ...(table === "payroll_runs" ? { status: "draft", locked_at: null, locked_by: null, locked_by_email: null } : {}),
        ...b,
      }));
      for (const item of items) {
        for (const cols of unique[table] || []) {
          if (rows.some((r) => cols.every((c) => rowVal(r, c) === rowVal(item, c)))) {
            return dbError(409, "23505", `duplicate key value violates unique constraint on ${table}`);
          }
        }
        const blocked = table === "payroll_run_lines" && lockedGuard(table, item);
        if (blocked) return dbError(400, "P0001", blocked);
        const cross = crossCompany(table, item);
        if (cross) return dbError(409, "23503", cross);
      }
      rows.push(...items);
      return wantsRows ? sendRows(items.map(withEmbeds), 201) : respond(201);
    }

    // Mimics migration 008: the audit log refuses UPDATE and DELETE
    if (table === "audit_log") return dbError(400, "P0001", "The audit log is append-only: entries cannot be changed or deleted");

    const targets = rows.filter((r) => matches(r, params));
    for (const t of targets) {
      const blocked = lockedGuard(table, t);
      if (blocked) return dbError(400, "P0001", blocked);
    }

    if (method === "PATCH") {
      for (const t of targets) {
        const cross = crossCompany(table, { ...t, ...body });
        if (cross) return dbError(409, "23503", cross);
      }
      for (const t of targets) Object.assign(t, body, { updated_at: new Date().toISOString() });
      return wantsRows ? sendRows(targets.map(withEmbeds)) : respond(204);
    }

    if (method === "DELETE") {
      for (const t of targets) rows.splice(rows.indexOf(t), 1);
      if (table === "users") {
        // on delete cascade: a login's profile, roles and portal account go with it (migrations 001 and 006)
        const gone = new Set(targets.map((t) => t.id));
        for (const child of ["roles", "profiles", "employee_accounts"]) {
          if (tables[child]) tables[child] = tables[child].filter((r) => !gone.has(r.user_id));
        }
      }
      if (table === "employees") {
        const gone = new Set(targets.map((t) => t.id));
        if (tables.employee_accounts) tables.employee_accounts = tables.employee_accounts.filter((r) => !gone.has(r.employee_id));
      }
      if (table === "payroll_runs") {
        const gone = new Set(targets.map((t) => t.id));
        tables.payroll_run_lines = (tables.payroll_run_lines || []).filter((l) => !gone.has(l.run_id)); // on delete cascade
      }
      return wantsRows ? sendRows(targets) : respond(204);
    }

    return respond(405, { message: "method not allowed" });
  };

  return {
    calls,
    restore: () => {
      globalThis.fetch = realFetch;
    },
  };
};
