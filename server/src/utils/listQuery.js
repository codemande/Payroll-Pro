// One small toolkit behind every list endpoint: search (q), filters, sorting and pagination.
//
//   GET /api/employees?q=ada&status=active&sort=salary&dir=desc&page=2&pageSize=20
//
// Two response modes, so dashboards, dropdowns and CSV exports keep working unchanged:
//   - page / pageSize present -> { items, total, page, pageSize, pages }   (what the list pages use)
//   - neither present         -> a plain array with EVERY matching row     (exports, dropdowns, "select all matching")
// Filters, q and sort apply in both modes, so an export of "the current view" always covers all matching rows.
//
// Each list describes itself with a spec (see listSpecs.js):
//   search:  (row) => [strings searched by q]
//   sorts:   { key: (row) => string | number | null }
//   defaultSort: { key, dir }
//   filters: { name: { values?: [...], uuid?, date?, text?, test: (row, value) => boolean } }
// Rows are loaded by the models (they already read every page from Supabase) and narrowed here in memory.
// That is fine for the target size (small businesses: hundreds of rows) and keeps one code path for tables
// that are computed in JavaScript anyway (leave balances, payroll lines).

export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;
export const MAX_SEARCH_LENGTH = 100;
const MAX_PAGE = 100000;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

// "" and missing both mean "not set". Repeated params (?q=a&q=b) are rejected.
const read = (query, name) => {
  const v = query?.[name];
  if (v === undefined || v === "") return { absent: true };
  if (typeof v !== "string") return { error: `${name} must be a single value` };
  return { value: v };
};

const parseInteger = (raw, label, min, max) => {
  if (!/^\d+$/.test(raw)) return { error: `${label} must be a whole number from ${min} to ${max}` };
  const n = Number(raw);
  if (n < min || n > max) return { error: `${label} must be a whole number from ${min} to ${max}` };
  return { value: n };
};

const validDate = (s) => {
  if (!DATE_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s; // rejects 2024-13-40 and 2024-02-31
};

// Validates a raw query object against a spec.
// Returns { error } or { value: { q, sort, dir, page, pageSize, paged, filters } }.
export const parseListQuery = (query, spec, { maxPageSize = MAX_PAGE_SIZE } = {}) => {
  const out = { q: "", sort: null, dir: "asc", page: undefined, pageSize: undefined, paged: false, filters: {} };

  const q = read(query, "q");
  if (q.error) return q;
  if (!q.absent) {
    const text = q.value.trim();
    if (text.length > MAX_SEARCH_LENGTH) return { error: `Search text can be at most ${MAX_SEARCH_LENGTH} characters` };
    out.q = text;
  }

  const sort = read(query, "sort");
  if (sort.error) return sort;
  if (!sort.absent) {
    if (!Object.hasOwn(spec.sorts, sort.value)) return { error: `sort must be one of: ${Object.keys(spec.sorts).join(", ")}` };
    out.sort = sort.value;
  }

  const dir = read(query, "dir");
  if (dir.error) return dir;
  if (!dir.absent) {
    if (dir.value !== "asc" && dir.value !== "desc") return { error: "dir must be asc or desc" };
    out.dir = dir.value;
  } else if (out.sort === null && spec.defaultSort) {
    out.dir = spec.defaultSort.dir;
  }

  const page = read(query, "page");
  if (page.error) return page;
  if (!page.absent) {
    const p = parseInteger(page.value, "page", 1, MAX_PAGE);
    if (p.error) return { error: "page must be a whole number of 1 or more" };
    out.page = p.value;
  }

  const size = read(query, "pageSize");
  if (size.error) return size;
  if (!size.absent) {
    const s = parseInteger(size.value, "pageSize", 1, maxPageSize);
    if (s.error) return s;
    out.pageSize = s.value;
  }

  out.paged = out.page !== undefined || out.pageSize !== undefined;
  if (out.paged) out.pageSize ??= spec.defaultPageSize ?? DEFAULT_PAGE_SIZE;

  // A default sort only applies to paged lists (stable pages need a stable order). Unpaged requests keep the
  // order the endpoint always had unless the caller asks for a sort.
  if (out.sort === null && out.paged && spec.defaultSort) {
    out.sort = spec.defaultSort.key;
    if (dir.absent) out.dir = spec.defaultSort.dir;
  }

  for (const [name, rule] of Object.entries(spec.filters ?? {})) {
    const f = read(query, name);
    if (f.error) return f;
    if (f.absent) continue;
    const v = f.value.trim();
    if (rule.values && !rule.values.includes(v)) return { error: `${name} must be one of: ${rule.values.join(", ")}` };
    if (rule.uuid && !UUID_RE.test(v)) {
      if (rule.lenientUuid) {
        out.filters[name] = { value: v, matchNothing: true }; // an id that cannot exist matches no rows (keeps old behaviour)
        continue;
      }
      return { error: `${name} is not valid` };
    }
    if (rule.date && !validDate(v)) return { error: `${name} must be a date (YYYY-MM-DD)` };
    if (rule.month && !MONTH_RE.test(v)) return { error: `${name} must be a month (YYYY-MM)` };
    if (rule.text && v.length > 100) return { error: `${name} can be at most 100 characters` };
    out.filters[name] = { value: v };
  }

  return { value: out };
};

const compare = (a, b) => {
  if (typeof a === "number" && typeof b === "number") return a - b;
  return collator.compare(String(a), String(b));
};

const searchable = (spec, row) =>
  spec
    .search(row)
    .filter((s) => s !== null && s !== undefined && s !== "")
    .join(" ")
    .toLowerCase();

// Applies filters, search and sort. Returns the full matching list (no paging).
export const filterAndSort = (rows, parsed, spec) => {
  let out = rows;

  for (const [name, { value, matchNothing }] of Object.entries(parsed.filters)) {
    out = matchNothing ? [] : out.filter((row) => spec.filters[name].test(row, value));
  }

  if (parsed.q) {
    const tokens = parsed.q.toLowerCase().split(/\s+/).filter(Boolean);
    out = out.filter((row) => {
      const hay = searchable(spec, row);
      return tokens.every((t) => hay.includes(t));
    });
  }

  if (parsed.sort) {
    const get = spec.sorts[parsed.sort];
    const sign = parsed.dir === "desc" ? -1 : 1;
    out = out
      .map((row, index) => ({ row, index, key: get(row) }))
      .sort((x, y) => {
        const xNull = x.key === null || x.key === undefined || x.key === "";
        const yNull = y.key === null || y.key === undefined || y.key === "";
        if (xNull || yNull) return xNull === yNull ? x.index - y.index : xNull ? 1 : -1; // empty values always last
        return compare(x.key, y.key) * sign || x.index - y.index; // ties keep their original order
      })
      .map((x) => x.row);
  }

  return out;
};

// Full pipeline for one list request. Returns an array (unpaged) or the paged envelope.
export const runList = (rows, parsed, spec) => {
  const matching = filterAndSort(rows, parsed, spec);
  if (!parsed.paged) return matching;
  const total = matching.length;
  const pages = Math.max(1, Math.ceil(total / parsed.pageSize));
  const page = Math.min(parsed.page ?? 1, pages); // asking past the end gives the last page (e.g. after deleting its last row)
  const start = (page - 1) * parsed.pageSize;
  return { items: matching.slice(start, start + parsed.pageSize), total, page, pageSize: parsed.pageSize, pages };
};
