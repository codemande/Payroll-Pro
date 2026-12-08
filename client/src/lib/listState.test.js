import test from "node:test";
import assert from "node:assert/strict";
import {
  parseListState, writeListState, filterParams, listApiParams, hasActiveFilters, activeChips, nextSort, sortOptions, parseSortOption,
  rangeText, pageWindow, emptySelection, alignSelection, toggleRow, togglePage, selectAllMatching, selectionCount, isSelected,
  pageSelectionState, bulkTarget, selectionSignature,
} from "./listState.js";

const config = {
  defaultSort: { key: "name", dir: "asc" },
  sorts: { name: { label: "Name", kind: "text" }, salary: { label: "Salary", kind: "number" }, hired: { label: "Hired", kind: "date", startDir: "desc" } },
  filters: {
    status: { label: "Status", allLabel: "All statuses", options: [{ value: "active", label: "Active" }, { value: "inactive", label: "Inactive" }] },
    positionId: { label: "Position", allLabel: "All positions", dynamic: true },
  },
};

test("a clean URL gives the defaults", () => {
  assert.deepEqual(parseListState("", config), { q: "", sort: "name", dir: "asc", page: 1, pageSize: 20, filters: { status: "all", positionId: "all" } });
});

test("URL -> state reads q, sort, dir, page, pageSize and filters", () => {
  const s = parseListState("?q=ada&status=active&positionId=abc&sort=salary&dir=desc&page=3&pageSize=50", config);
  assert.deepEqual(s, { q: "ada", sort: "salary", dir: "desc", page: 3, pageSize: 50, filters: { status: "active", positionId: "abc" } });
});

test("invalid or hand-edited values fall back to defaults instead of breaking the page", () => {
  const s = parseListState("?sort=password&dir=sideways&page=-4&pageSize=7&status=weird&q=" + "x".repeat(300), config);
  assert.equal(s.sort, "name");
  assert.equal(s.dir, "asc");
  assert.equal(s.page, 1);
  assert.equal(s.pageSize, 20);
  assert.equal(s.filters.status, "all");
  assert.equal(s.q.length, 100);
  assert.equal(parseListState("?page=1.5", config).page, 1);
  assert.equal(parseListState("?page=abc", config).page, 1);
  assert.equal(parseListState("?sort=__proto__", config).sort, "name");
});

test("a sort without a direction is ascending unless it is the default sort", () => {
  assert.equal(parseListState("?sort=salary", config).dir, "asc");
  const desc = { ...config, defaultSort: { key: "name", dir: "desc" } };
  assert.equal(parseListState("", desc).dir, "desc");
});

test("state -> URL omits defaults and keeps unrelated params", () => {
  const base = "?tab=balances&year=2026";
  const clean = writeListState(base, parseListState("", config), config);
  assert.equal(clean.toString(), "tab=balances&year=2026");
  const s = { q: " ada ", sort: "salary", dir: "desc", page: 2, pageSize: 50, filters: { status: "active", positionId: "all" } };
  const out = writeListState(base, s, config);
  assert.equal(out.get("tab"), "balances");
  assert.equal(out.get("q"), "ada");
  assert.equal(out.get("sort"), "salary");
  assert.equal(out.get("dir"), "desc");
  assert.equal(out.get("page"), "2");
  assert.equal(out.get("pageSize"), "50");
  assert.equal(out.get("status"), "active");
  assert.equal(out.has("positionId"), false);
});

test("state survives a round trip through the URL", () => {
  const s = { q: "ada lovelace", sort: "hired", dir: "asc", page: 4, pageSize: 10, filters: { status: "inactive", positionId: "p1" } };
  assert.deepEqual(parseListState(writeListState("", s, config), config), s);
});

test("namespaces keep two lists on one page apart", () => {
  const a = parseListState("?page=3&ded.page=2&ded.status=active", config);
  const b = parseListState("?page=3&ded.page=2&ded.status=active", config, "ded");
  assert.equal(a.page, 3);
  assert.equal(a.filters.status, "all");
  assert.equal(b.page, 2);
  assert.equal(b.filters.status, "active");
  const written = writeListState("?page=3", { ...b, page: 1 }, config, "ded");
  assert.equal(written.get("page"), "3");
  assert.equal(written.has("ded.page"), false);
  assert.equal(written.get("ded.status"), "active");
});

test("API params: always paged, filters only when set", () => {
  const s = parseListState("?q=ada&status=active&page=2", config);
  assert.deepEqual(listApiParams(s, config), { q: "ada", status: "active", sort: "name", dir: "asc", page: 2, pageSize: 20 });
  assert.deepEqual(filterParams(s, config), { q: "ada", status: "active" });
  assert.equal(hasActiveFilters(s, config), true);
  assert.equal(hasActiveFilters(parseListState("?page=2&sort=salary", config), config), false);
});

test("chips: search text and every active filter with its label", () => {
  const s = parseListState("?q=ada&status=inactive&positionId=p1", config);
  assert.deepEqual(activeChips(s, config, { positionId: [{ value: "p1", label: "Cashier" }] }), [
    { name: "q", label: "Search", valueLabel: '"ada"' },
    { name: "status", label: "Status", valueLabel: "Inactive" },
    { name: "positionId", label: "Position", valueLabel: "Cashier" },
  ]);
  assert.equal(activeChips(parseListState("?positionId=zzz", config), config)[0].valueLabel, "zzz"); // unknown option: show the raw value
});

test("clicking a header: new column ascending (or its own start direction), same column flips", () => {
  const s = parseListState("", config);
  assert.deepEqual(nextSort(s, "salary", config), { sort: "salary", dir: "asc" });
  assert.deepEqual(nextSort(s, "hired", config), { sort: "hired", dir: "desc" });
  assert.deepEqual(nextSort(s, "name", config), { sort: "name", dir: "desc" });
  assert.deepEqual(nextSort({ ...s, sort: "name", dir: "desc" }, "name", config), { sort: "name", dir: "asc" });
  assert.deepEqual(nextSort(s, "nope", config), { sort: "name", dir: "asc" });
});

test("sort select options and parsing", () => {
  const o = sortOptions(config);
  assert.equal(o.length, 6);
  assert.deepEqual(o[0], { value: "name:asc", label: "Name (A to Z)" });
  assert.equal(o[3].label, "Salary (high to low)");
  assert.equal(o[4].label, "Hired (oldest first)");
  assert.deepEqual(parseSortOption("salary:desc"), { sort: "salary", dir: "desc" });
  assert.deepEqual(parseSortOption("salary"), { sort: "salary", dir: "asc" });
});

test("range text", () => {
  assert.equal(rangeText({ page: 1, pageSize: 20, total: 0 }, "employees"), "No employees");
  assert.equal(rangeText({ page: 2, pageSize: 20, total: 45 }), "Showing 21-40 of 45");
  assert.equal(rangeText({ page: 3, pageSize: 20, total: 45 }), "Showing 41-45 of 45");
});

test("page window: first, last, neighbours and gaps", () => {
  assert.deepEqual(pageWindow(1, 1), [1]);
  assert.deepEqual(pageWindow(2, 5), [1, 2, 3, 4, 5]);
  assert.deepEqual(pageWindow(1, 20), [1, 2, "…", 20]);
  assert.deepEqual(pageWindow(10, 20), [1, "…", 9, 10, 11, "…", 20]);
  assert.deepEqual(pageWindow(20, 20), [1, "…", 19, 20]);
  assert.deepEqual(pageWindow(4, 20), [1, 2, 3, 4, 5, "…", 20]);
});

/* ---------- selection ---------- */

const rows = [{ id: "a" }, { id: "b" }, { id: "c" }];

test("selection: tick rows, tick a whole page, counts and header state", () => {
  let sel = emptySelection("sig");
  sel = toggleRow(sel, rows[0], rows);
  assert.equal(selectionCount(sel, 10), 1);
  assert.equal(pageSelectionState(sel, rows), "some");
  assert.equal(isSelected(sel, rows[0]), true);
  assert.equal(isSelected(sel, rows[1]), false);
  sel = togglePage(sel, rows);
  assert.equal(pageSelectionState(sel, rows), "all");
  assert.equal(selectionCount(sel, 10), 3);
  sel = togglePage(sel, rows);
  assert.equal(pageSelectionState(sel, rows), "none");
  assert.equal(selectionCount(sel, 10), 0);
  assert.equal(pageSelectionState(sel, []), "none");
});

test("selection keeps rows from other pages", () => {
  let sel = togglePage(emptySelection(), rows);
  const page2 = [{ id: "d" }, { id: "e" }];
  sel = toggleRow(sel, page2[0], page2);
  assert.equal(selectionCount(sel, 50), 4);
  assert.deepEqual(bulkTarget(sel, parseListState("", config), config), { ids: ["a", "b", "c", "d"] });
});

test("select all matching: counts the total, sends the filters, un-ticking one row falls back to the visible rows", () => {
  const state = parseListState("?q=ada&status=active", config);
  let sel = selectAllMatching(emptySelection());
  assert.equal(selectionCount(sel, 134), 134);
  assert.equal(isSelected(sel, { id: "zzz" }), true);
  assert.equal(pageSelectionState(sel, rows), "all");
  assert.deepEqual(bulkTarget(sel, state, config), { matching: { q: "ada", status: "active" } });
  sel = toggleRow(sel, rows[1], rows);
  assert.equal(sel.allMatching, false);
  assert.deepEqual([...sel.rows.keys()], ["a", "c"]);
  assert.equal(selectionCount(sel, 134), 2);
  assert.equal(togglePage(selectAllMatching(emptySelection()), rows).allMatching, false);
});

test("selection is cleared when the search or a filter changes, but not for page or sort", () => {
  const sel = togglePage(emptySelection(selectionSignature(parseListState("", config))), rows);
  const same = selectionSignature(parseListState("?page=2&sort=salary", config));
  assert.equal(alignSelection(sel, same), sel);
  const changed = alignSelection(sel, selectionSignature(parseListState("?q=x", config)));
  assert.equal(changed.rows.size, 0);
  assert.equal(alignSelection(sel, selectionSignature(parseListState("?status=active", config))).rows.size, 0);
});
