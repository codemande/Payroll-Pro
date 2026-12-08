import test from "node:test";
import assert from "node:assert/strict";
import { parseListQuery, runList, filterAndSort, MAX_PAGE_SIZE, DEFAULT_PAGE_SIZE } from "./listQuery.js";
import { parseBulkRequest, selectTargets, bulkResult, inChunks, BULK_MAX_IDS } from "./bulk.js";

const ID = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;

const spec = {
  search: (r) => [r.name, r.city],
  sorts: { name: (r) => r.name, age: (r) => r.age, city: (r) => r.city },
  defaultSort: { key: "name", dir: "asc" },
  filters: {
    status: { values: ["on", "off"], test: (r, v) => (r.on ? v === "on" : v === "off") },
    owner: { uuid: true, lenientUuid: true, test: (r, v) => r.owner === v },
    since: { date: true, test: (r, v) => r.joined >= v },
    month: { month: true, test: (r, v) => r.joined.slice(0, 7) === v },
    tag: { text: true, test: (r, v) => r.tag === v },
  },
};

const rows = [
  { id: ID(1), name: "Bola", city: "Lagos", age: 30, on: true, owner: ID(9), joined: "2024-03-01", tag: "x" },
  { id: ID(2), name: "ada", city: "Abuja", age: 25, on: false, owner: ID(8), joined: "2024-05-10", tag: "y" },
  { id: ID(3), name: "Chidi", city: null, age: null, on: true, owner: ID(9), joined: "2023-01-20", tag: "x" },
  { id: ID(4), name: "Emp 10", city: "Lagos", age: 41, on: true, owner: ID(8), joined: "2025-01-05", tag: "y" },
  { id: ID(5), name: "Emp 2", city: "Kano", age: 19, on: false, owner: ID(8), joined: "2025-02-05", tag: "x" },
];
const parse = (q) => {
  const r = parseListQuery(q, spec);
  assert.ok(!r.error, r.error);
  return r.value;
};
const names = (list) => list.map((r) => r.name);

test("no paging params: a plain array in the original order, filters still apply", () => {
  const p = parse({ status: "on" });
  assert.equal(p.paged, false);
  assert.deepEqual(names(runList(rows, p, spec)), ["Bola", "Chidi", "Emp 10"]);
});

test("page or pageSize switches to the envelope with a default sort and default page size", () => {
  const out = runList(rows, parse({ page: "1" }), spec);
  assert.deepEqual(Object.keys(out).sort(), ["items", "page", "pageSize", "pages", "total"]);
  assert.equal(out.pageSize, DEFAULT_PAGE_SIZE);
  assert.equal(out.total, 5);
  assert.deepEqual(names(out.items), ["ada", "Bola", "Chidi", "Emp 2", "Emp 10"]); // case-insensitive, numbers sort naturally
  assert.deepEqual(names(runList(rows, parse({ pageSize: "2" }), spec).items), ["ada", "Bola"]);
});

test("sorting: direction, empty values always last, ties keep their original order", () => {
  assert.deepEqual(names(runList(rows, parse({ sort: "age", dir: "asc" }), spec)), ["Emp 2", "ada", "Bola", "Emp 10", "Chidi"]);
  assert.deepEqual(names(runList(rows, parse({ sort: "age", dir: "desc" }), spec)), ["Emp 10", "Bola", "ada", "Emp 2", "Chidi"]);
  const byCity = names(runList(rows, parse({ sort: "city" }), spec));
  assert.deepEqual(byCity, ["ada", "Emp 2", "Bola", "Emp 10", "Chidi"]); // Bola before Emp 10: same city, original order
});

test("pagination bounds: page past the end gives the last page, an empty list is one empty page", () => {
  const out = runList(rows, parse({ page: "99", pageSize: "2" }), spec);
  assert.equal(out.page, 3);
  assert.equal(out.pages, 3);
  assert.deepEqual(names(out.items), ["Emp 10"]);
  const none = runList(rows, parse({ q: "zzz", page: "4" }), spec);
  assert.deepEqual(none, { items: [], total: 0, page: 1, pageSize: DEFAULT_PAGE_SIZE, pages: 1 });
});

test("invalid paging values are rejected with a readable message", () => {
  for (const q of [{ page: "0" }, { page: "-1" }, { page: "1.5" }, { page: "abc" }, { pageSize: "0" }, { pageSize: String(MAX_PAGE_SIZE + 1) }, { pageSize: "x" }]) {
    assert.ok(parseListQuery(q, spec).error, JSON.stringify(q));
  }
  assert.ok(parseListQuery({ pageSize: String(MAX_PAGE_SIZE) }, spec).value);
  assert.match(parseListQuery({ page: "0" }, spec).error, /page must be a whole number/);
  assert.match(parseListQuery({ sort: "nope" }, spec).error, /sort must be one of: name, age, city/);
  assert.match(parseListQuery({ dir: "up" }, spec).error, /dir must be asc or desc/);
  assert.ok(parseListQuery({ q: ["a", "b"] }, spec).error); // repeated param
  assert.ok(parseListQuery({ q: "x".repeat(101) }, spec).error);
  assert.ok(parseListQuery({ sort: "__proto__" }, spec).error);
});

test("search: every word must match somewhere, case-insensitive; empty q matches all", () => {
  assert.deepEqual(names(runList(rows, parse({ q: "lagos" }), spec)), ["Bola", "Emp 10"]);
  assert.deepEqual(names(runList(rows, parse({ q: "  LAGOS  bola " }), spec)), ["Bola"]);
  assert.deepEqual(names(runList(rows, parse({ q: "" }), spec)), names(rows));
  assert.deepEqual(runList(rows, parse({ q: "nothing" }), spec), []);
});

test("filters validate their values and combine (AND)", () => {
  assert.ok(parseListQuery({ status: "maybe" }, spec).error);
  assert.ok(parseListQuery({ since: "2024-13-40" }, spec).error);
  assert.ok(parseListQuery({ since: "2024-02-31" }, spec).error);
  assert.ok(parseListQuery({ month: "2024-13" }, spec).error);
  assert.ok(parseListQuery({ tag: "t".repeat(101) }, spec).error);
  assert.deepEqual(names(runList(rows, parse({ status: "on", owner: ID(8) }), spec)), ["Emp 10"]);
  assert.deepEqual(names(runList(rows, parse({ since: "2024-05-01", status: "off" }), spec)), ["ada", "Emp 2"]);
  assert.deepEqual(names(runList(rows, parse({ month: "2024-03" }), spec)), ["Bola"]);
  assert.deepEqual(names(runList(rows, parse({ tag: "x" }), spec)), ["Bola", "Chidi", "Emp 2"]);
});

test("a lenient uuid filter that is not a uuid matches nothing instead of failing", () => {
  assert.deepEqual(runList(rows, parse({ owner: "not-a-uuid" }), spec), []);
});

test("unknown query params are ignored (period, year, ...)", () => {
  assert.deepEqual(names(runList(rows, parse({ period: "2026-01", year: "2026" }), spec)), names(rows));
});

test("filterAndSort does not mutate its input", () => {
  const copy = structuredClone(rows);
  filterAndSort(rows, parse({ sort: "age", dir: "desc" }), spec);
  assert.deepEqual(rows, copy);
});

/* ---------- bulk plumbing ---------- */

test("bulk request: validates action, targets and ids", () => {
  const opts = { actions: ["delete"], spec };
  assert.match(parseBulkRequest(null, opts).error, /JSON object/);
  assert.match(parseBulkRequest({ action: "explode", ids: [ID(1)] }, opts).error, /action must be one of: delete/);
  assert.match(parseBulkRequest({ action: "delete" }, opts).error, /either ids/);
  assert.match(parseBulkRequest({ action: "delete", ids: [ID(1)], matching: {} }, opts).error, /either ids/);
  assert.match(parseBulkRequest({ action: "delete", ids: "x" }, opts).error, /ids must be a list/);
  assert.match(parseBulkRequest({ action: "delete", ids: [] }, opts).error, /at least one/);
  assert.match(parseBulkRequest({ action: "delete", ids: ["nope"] }, opts).error, /invalid id/);
  assert.match(parseBulkRequest({ action: "delete", ids: Array.from({ length: BULK_MAX_IDS + 1 }, (_, i) => ID(i + 1)) }, opts).error, /at most/);
  assert.match(parseBulkRequest({ action: "delete", matching: { status: "maybe" } }, opts).error, /status must be one of/);
  assert.deepEqual(parseBulkRequest({ action: "delete", ids: [ID(1), ID(1), ID(2)] }, opts), { action: "delete", target: { ids: [ID(1), ID(2)] } });
});

test("bulk targets: ids resolve in order and report missing ones; matching uses the list filters", () => {
  const byIds = selectTargets(rows, { ids: [ID(3), ID(77), ID(1)] }, spec);
  assert.deepEqual(names(byIds.rows), ["Chidi", "Bola"]);
  assert.deepEqual(byIds.missing, [ID(77)]);
  const req = parseBulkRequest({ action: "delete", matching: { status: "off", page: "3", sort: "age" } }, { actions: ["delete"], spec });
  assert.deepEqual(names(selectTargets(rows, req.target, spec).rows), ["ada", "Emp 2"]); // paging and sorting params are ignored
});

test("bulk result message and missing ids", () => {
  const r = bulkResult({ action: "delete", requested: 2, succeeded: [{ id: "a", label: "A" }], skipped: [{ id: "b", label: "B", reason: "x" }], missing: [ID(5)], verb: "Deleted", noun: "thing", nouns: "things" });
  assert.equal(r.message, "Deleted 1 thing, skipped 2");
  assert.equal(r.requested, 3);
  assert.equal(r.skipped[1].code, "NOT_FOUND");
  assert.equal(bulkResult({ action: "x", requested: 1, succeeded: [], skipped: [{ id: "b", label: "B", reason: "x" }], verb: "Deleted", noun: "thing", nouns: "things" }).message, "Nothing changed: 1 thing skipped");
});

test("inChunks applies ids in chunks and reports a failed chunk instead of throwing", async () => {
  const seen = [];
  const ids = Array.from({ length: 5 }, (_, i) => `id${i}`);
  const { ok, failed } = await inChunks(ids, async (chunk) => {
    seen.push(chunk.length);
    if (chunk.includes("id2")) throw Object.assign(new Error("boom"), { code: "23503" });
  }, 2);
  assert.deepEqual(seen, [2, 2, 1]);
  assert.deepEqual(ok, ["id0", "id1", "id4"]);
  assert.deepEqual(failed, [{ ids: ["id2", "id3"], code: "23503" }]);
});
