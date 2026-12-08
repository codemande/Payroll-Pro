// Pure helpers behind every list page (no React, no imports, so they are easy to test).
// The state of a list lives in the URL query string, which makes a filtered view shareable and keeps the
// browser's back / forward buttons working:
//
//   /employees?q=ada&status=active&sort=salary&dir=desc&page=2&pageSize=50
//
// Defaults are never written to the URL, so a clean list has a clean URL.
// A list can use a namespace (ns) so two lists on one page do not clash: "ded.page", "sal.sort", ...
//
// A list config describes one list:
//   {
//     defaultSort: { key: "name", dir: "asc" },
//     defaultPageSize: 20,                       // optional
//     sorts:   { name: { label: "Name", kind: "text" | "number" | "date" } },
//     filters: { status: { label: "Status", allLabel: "All statuses", options: [{ value, label }] },
//                positionId: { label: "Position", allLabel: "All positions", dynamic: true },  // options come from the page
//                from: { label: "From", type: "date" } },                                       // a date picker (YYYY-MM-DD)
//   }

export const PAGE_SIZES = [10, 20, 50, 100];
export const DEFAULT_PAGE_SIZE = 20;
export const ALL = "all";
export const MAX_SEARCH_LENGTH = 100;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const keyOf = (ns, name) => (ns ? `${ns}.${name}` : name);
const asParams = (search) => (search instanceof URLSearchParams ? search : new URLSearchParams(search || ""));

const toPositiveInt = (raw, fallback) => {
  if (typeof raw !== "string" || !/^\d{1,6}$/.test(raw)) return fallback;
  const n = Number(raw);
  return n >= 1 ? n : fallback;
};

// URL -> state. Anything invalid (a hand-edited URL, an old bookmark) falls back to the default instead of failing.
export const parseListState = (search, config, ns = "") => {
  const params = asParams(search);
  const get = (name) => params.get(keyOf(ns, name));
  const defaultSize = config.defaultPageSize ?? DEFAULT_PAGE_SIZE;

  const sortRaw = get("sort");
  const sort = sortRaw && Object.hasOwn(config.sorts ?? {}, sortRaw) ? sortRaw : config.defaultSort.key;
  const dirRaw = get("dir");
  const dir = dirRaw === "asc" || dirRaw === "desc" ? dirRaw : sort === config.defaultSort.key ? config.defaultSort.dir : "asc";

  const sizeRaw = toPositiveInt(get("pageSize"), defaultSize);
  const filters = {};
  for (const [name, f] of Object.entries(config.filters ?? {})) {
    const raw = get(name);
    if (!raw || raw === ALL) filters[name] = ALL;
    else if (f.type === "date") filters[name] = DATE_RE.test(raw) && !Number.isNaN(Date.parse(raw)) ? raw : ALL; // a date picker, not a select
    else if (f.dynamic) filters[name] = raw.slice(0, MAX_SEARCH_LENGTH);
    else filters[name] = f.options.some((o) => o.value === raw) ? raw : ALL;
  }

  return {
    q: (get("q") ?? "").slice(0, MAX_SEARCH_LENGTH),
    sort,
    dir,
    page: toPositiveInt(get("page"), 1),
    pageSize: PAGE_SIZES.includes(sizeRaw) ? sizeRaw : defaultSize,
    filters,
  };
};

// state -> URL. Starts from `base` so unrelated params (a tab, a month, another list) are kept.
export const writeListState = (base, state, config, ns = "") => {
  const params = new URLSearchParams(asParams(base));
  const set = (name, value, isDefault) => {
    const key = keyOf(ns, name);
    if (isDefault || value === undefined || value === "") params.delete(key);
    else params.set(key, String(value));
  };
  set("q", state.q.trim(), state.q.trim() === "");
  set("sort", state.sort, state.sort === config.defaultSort.key && state.dir === config.defaultSort.dir);
  set("dir", state.dir, state.sort === config.defaultSort.key && state.dir === config.defaultSort.dir);
  set("page", state.page, state.page <= 1);
  set("pageSize", state.pageSize, state.pageSize === (config.defaultPageSize ?? DEFAULT_PAGE_SIZE));
  for (const name of Object.keys(config.filters ?? {})) set(name, state.filters[name], !state.filters[name] || state.filters[name] === ALL);
  return params;
};

// The filter part of a request: q and the filters that are set (used for lists AND for "select all matching").
export const filterParams = (state, config) => {
  const out = {};
  if (state.q.trim()) out.q = state.q.trim();
  for (const name of Object.keys(config.filters ?? {})) if (state.filters[name] && state.filters[name] !== ALL) out[name] = state.filters[name];
  return out;
};

// state -> query for the API. Always paged.
export const listApiParams = (state, config) => ({
  ...filterParams(state, config),
  sort: state.sort,
  dir: state.dir,
  page: state.page,
  pageSize: state.pageSize,
});

export const hasActiveFilters = (state, config) => Object.keys(filterParams(state, config)).length > 0;

// Chips shown under the toolbar: one per active filter, plus the search text.
// filterOptions: { [filterName]: [{ value, label }] } for dynamic filters.
export const activeChips = (state, config, filterOptions = {}) => {
  const chips = [];
  if (state.q.trim()) chips.push({ name: "q", label: "Search", valueLabel: `"${state.q.trim()}"` });
  for (const [name, f] of Object.entries(config.filters ?? {})) {
    const value = state.filters[name];
    if (!value || value === ALL) continue;
    const options = f.dynamic ? filterOptions[name] ?? [] : f.options ?? [];
    chips.push({ name, label: f.label, valueLabel: options.find((o) => o.value === value)?.label ?? value });
  }
  return chips;
};

// Clicking a column header: a new column starts ascending; the same column flips direction.
export const nextSort = (state, key, config) => {
  if (!Object.hasOwn(config.sorts ?? {}, key)) return { sort: state.sort, dir: state.dir };
  if (state.sort === key) return { sort: key, dir: state.dir === "asc" ? "desc" : "asc" };
  return { sort: key, dir: config.sorts[key].startDir ?? "asc" };
};

const KIND_LABELS = {
  text: ["A to Z", "Z to A"],
  number: ["low to high", "high to low"],
  date: ["oldest first", "newest first"],
};

// Options for the "Sort by" select (the table headers are hidden on phones): value "key:dir".
export const sortOptions = (config) =>
  Object.entries(config.sorts ?? {}).flatMap(([key, s]) => {
    const [asc, desc] = KIND_LABELS[s.kind ?? "text"];
    return [
      { value: `${key}:asc`, label: `${s.label} (${asc})` },
      { value: `${key}:desc`, label: `${s.label} (${desc})` },
    ];
  });

export const parseSortOption = (value) => {
  const [sort, dir] = String(value).split(":");
  return { sort, dir: dir === "desc" ? "desc" : "asc" };
};

// "Showing 21-40 of 134"
export const rangeText = ({ page, pageSize, total }, noun = "results") => {
  if (!total) return `No ${noun}`;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return `Showing ${from}-${to} of ${total}`;
};

// Page buttons: always first and last, the current page and its neighbours, "…" for gaps.
export const pageWindow = (page, pages, span = 1) => {
  if (pages <= 1) return [1];
  const keep = new Set([1, pages]);
  for (let p = page - span; p <= page + span; p++) if (p >= 1 && p <= pages) keep.add(p);
  const out = [];
  let last = 0;
  for (const p of [...keep].sort((a, b) => a - b)) {
    if (p - last === 2) out.push(last + 1); // a gap of one page is shown as the page itself, not "…"
    else if (p - last > 2) out.push("…");
    out.push(p);
    last = p;
  }
  return out;
};

/* ---------- selection (ticked rows, possibly across pages) ---------- */

export const emptySelection = (signature = "") => ({ signature, rows: new Map(), allMatching: false });

// A selection belongs to one search + filter combination; a different one starts empty.
export const alignSelection = (sel, signature) => (sel.signature === signature ? sel : emptySelection(signature));

// Tick or un-tick one row. With "all matching" on, un-ticking one row keeps every visible row ticked except that one
// (the rows beyond the page are no longer individually known, so "all matching" ends).
export const toggleRow = (sel, row, visibleRows = [], idOf = (r) => r.id) => {
  const id = idOf(row);
  if (sel.allMatching) {
    return { ...sel, allMatching: false, rows: new Map(visibleRows.filter((r) => idOf(r) !== id).map((r) => [idOf(r), r])) };
  }
  const rows = new Map(sel.rows);
  if (rows.has(id)) rows.delete(id);
  else rows.set(id, row);
  return { ...sel, rows };
};

export const togglePage = (sel, visibleRows, idOf = (r) => r.id) => {
  if (sel.allMatching) return { ...sel, allMatching: false, rows: new Map() };
  const rows = new Map(sel.rows);
  const all = visibleRows.length > 0 && visibleRows.every((r) => rows.has(idOf(r)));
  for (const r of visibleRows) {
    if (all) rows.delete(idOf(r));
    else rows.set(idOf(r), r);
  }
  return { ...sel, rows };
};

export const selectAllMatching = (sel) => ({ ...sel, allMatching: true });

export const selectionCount = (sel, total) => (sel.allMatching ? total : sel.rows.size);

export const isSelected = (sel, row, idOf = (r) => r.id) => sel.allMatching || sel.rows.has(idOf(row));

// Header checkbox: "all" | "some" | "none" for the rows on screen
export const pageSelectionState = (sel, visibleRows, idOf = (r) => r.id) => {
  if (visibleRows.length === 0) return "none";
  if (sel.allMatching) return "all";
  const n = visibleRows.filter((r) => sel.rows.has(idOf(r))).length;
  return n === 0 ? "none" : n === visibleRows.length ? "all" : "some";
};

// Body of a bulk request: the ticked ids, or the filters when "all matching" is on.
export const bulkTarget = (sel, state, config, idOf = (r) => r.id) =>
  sel.allMatching ? { matching: filterParams(state, config) } : { ids: [...sel.rows.values()].map(idOf) };

// What a selection is tied to: changing the search or a filter clears it (page and sort do not).
export const selectionSignature = (state) => JSON.stringify([state.q.trim(), state.filters]);
