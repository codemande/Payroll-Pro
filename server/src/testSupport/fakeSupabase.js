// A tiny in-memory stand-in for Supabase's REST API (PostgREST), for API tests.
// Supports what the models use: select with eq filters, order, limit/offset, insert, update, delete,
// `return=representation`, single-object responses and unique indexes.
// It also mimics the payroll-run database triggers (a locked run and its lines cannot be changed),
// so tests can show the API and the "database" agree. The real triggers live in migration 004.
import { randomUUID } from "node:crypto";

export const installFakeSupabase = (tables, { unique = {} } = {}) => {
  const realFetch = globalThis.fetch;
  const calls = [];

  const respond = (status, body) =>
    new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  const dbError = (status, code, message) => respond(status, { code, message, details: null, hint: null });

  const matches = (row, params) => {
    for (const [key, val] of params) {
      if (["select", "order", "limit", "offset", "columns"].includes(key)) continue;
      const m = /^eq\.(.*)$/.exec(val);
      if (m && String(row[key]) !== decodeURIComponent(m[1])) return false;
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

  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input?.url ?? input));
    if (url.origin !== "https://test.supabase.co") return realFetch(input, init);
    const table = /\/rest\/v1\/([a-z_]+)/.exec(url.pathname)?.[1];
    if (!table) return respond(404, { message: "not found" });
    const method = (init.method || input.method || "GET").toUpperCase();
    const headers = new Headers(init.headers || {});
    const wantsObject = (headers.get("accept") || "").includes("vnd.pgrst.object");
    const wantsRows = (headers.get("prefer") || "").includes("return=representation");
    const rows = (tables[table] ??= []);
    const params = [...url.searchParams.entries()];
    calls.push({ method, table, url: url.href });

    const sendRows = (list, status = 200) => {
      if (wantsObject) {
        if (list.length !== 1) return dbError(406, "PGRST116", "The result contains " + list.length + " rows");
        return respond(status, list[0]);
      }
      return respond(status, list);
    };

    if (method === "GET" || method === "HEAD") {
      let out = sortRows(rows.filter((r) => matches(r, params)), url.searchParams.get("order"));
      const offset = Number(url.searchParams.get("offset") || 0);
      const limit = url.searchParams.get("limit");
      out = out.slice(offset, limit ? offset + Number(limit) : undefined);
      return sendRows(out.map((r) => structuredClone(r)));
    }

    const body = init.body ? JSON.parse(init.body) : undefined;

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
          if (rows.some((r) => cols.every((c) => r[c] === item[c]))) {
            return dbError(409, "23505", `duplicate key value violates unique constraint on ${table}`);
          }
        }
        const blocked = table === "payroll_run_lines" && lockedGuard(table, item);
        if (blocked) return dbError(400, "P0001", blocked);
      }
      rows.push(...items);
      return wantsRows ? sendRows(items.map((r) => structuredClone(r)), 201) : respond(201);
    }

    const targets = rows.filter((r) => matches(r, params));
    for (const t of targets) {
      const blocked = lockedGuard(table, t);
      if (blocked) return dbError(400, "P0001", blocked);
    }

    if (method === "PATCH") {
      for (const t of targets) Object.assign(t, body, { updated_at: new Date().toISOString() });
      return wantsRows ? sendRows(targets.map((r) => structuredClone(r))) : respond(204);
    }

    if (method === "DELETE") {
      for (const t of targets) rows.splice(rows.indexOf(t), 1);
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
