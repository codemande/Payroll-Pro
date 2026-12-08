// Shared plumbing for bulk actions (admin only; the routes sit behind the admin middleware, which also
// answers 403 DEMO_READ_ONLY for the demo viewer).
//
// A bulk request is ONE validated POST:
//   { action: "deactivate", ids: ["<uuid>", ...] }                 specific rows (the ticked ones)
//   { action: "deactivate", matching: { q: "ada", status: "active" } }   "select all N matching" (the server
//                                                                         resolves the rows with the list's own filters)
// The answer always has the same shape, so the client can show one summary:
//   { action, requested, succeeded: [{ id, label }], skipped: [{ id, label, reason, code? }], message }
// Rows that cannot take the action are SKIPPED with a reason; the rest are done. Nothing is half-applied:
// each action applies its eligible rows in a single database statement (or, where each row needs its own checks,
// row by row with the result reported per row).
import { parseListQuery, filterAndSort } from "./listQuery.js";

export const BULK_MAX_IDS = 500;
export const BULK_MAX_MATCHING = 2000;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Returns { error } or { action, target: { ids } | { matching: parsedQuery } }.
export const parseBulkRequest = (body, { actions, spec }) => {
  if (body === null || typeof body !== "object" || Array.isArray(body)) return { error: "Request body must be a JSON object" };

  if (typeof body.action !== "string" || !actions.includes(body.action)) {
    return { error: `action must be one of: ${actions.join(", ")}` };
  }

  const hasIds = body.ids !== undefined;
  const hasMatching = body.matching !== undefined;
  if (hasIds === hasMatching) return { error: "Send either ids (the selected rows) or matching (the current filters), not both" };

  if (hasIds) {
    if (!Array.isArray(body.ids)) return { error: "ids must be a list" };
    if (body.ids.length === 0) return { error: "Select at least one item" };
    if (body.ids.length > BULK_MAX_IDS) return { error: `You can act on at most ${BULK_MAX_IDS} items at once` };
    if (body.ids.some((id) => typeof id !== "string" || !UUID_RE.test(id))) return { error: "ids contains an invalid id" };
    return { action: body.action, target: { ids: [...new Set(body.ids)] } };
  }

  if (body.matching === null || typeof body.matching !== "object" || Array.isArray(body.matching)) {
    return { error: "matching must be an object of filters" };
  }
  // Same validation as the list itself; paging and sorting are irrelevant here.
  const { page: _p, pageSize: _s, sort: _o, dir: _d, ...filters } = body.matching; // eslint-disable-line no-unused-vars
  // A misspelt filter must not silently widen the selection ("matching: { statuz: ... }" would mean everything).
  const known = new Set(["q", ...Object.keys(spec.filters ?? {})]);
  const unknown = Object.keys(filters).filter((k) => !known.has(k));
  if (unknown.length) return { error: `Unknown filter: ${unknown.join(", ")}` };
  const parsed = parseListQuery(filters, spec);
  if (parsed.error) return { error: parsed.error };
  return { action: body.action, target: { matching: parsed.value } };
};

// Picks the rows a bulk request refers to. Ids that no longer exist come back in `missing`.
export const selectTargets = (rows, target, spec, idOf = (r) => r.id) => {
  if (target.ids) {
    const byId = new Map(rows.map((r) => [idOf(r), r]));
    return {
      rows: target.ids.filter((id) => byId.has(id)).map((id) => byId.get(id)),
      missing: target.ids.filter((id) => !byId.has(id)),
    };
  }
  const matching = filterAndSort(rows, { ...target.matching, sort: null }, spec);
  if (matching.length > BULK_MAX_MATCHING) {
    return { error: `That is ${matching.length} items. Narrow the filters to ${BULK_MAX_MATCHING} or fewer first.` };
  }
  return { rows: matching, missing: [] };
};

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// Builds the standard answer. `verb` is past tense ("Deactivated"), `noun`/`nouns` name the rows.
export const bulkResult = ({ action, requested, succeeded, skipped, missing = [], verb, noun, nouns, extra = {} }) => {
  const allSkipped = [...skipped, ...missing.map((id) => ({ id, label: "Unknown item", reason: "It no longer exists", code: "NOT_FOUND" }))];
  const done = plural(succeeded.length, noun, nouns);
  const message =
    allSkipped.length === 0
      ? `${verb} ${done}`
      : succeeded.length === 0
        ? `Nothing changed: ${plural(allSkipped.length, noun, nouns)} skipped`
        : `${verb} ${done}, skipped ${allSkipped.length}`;
  return { action, requested: requested + missing.length, succeeded, skipped: allSkipped, message, ...extra };
};

// Database filters like .in("id", [...]) travel in the URL, so long id lists are sent in chunks.
// Returns which ids were applied and which chunks failed (so the answer can say so instead of failing silently).
export const inChunks = async (ids, apply, size = 100) => {
  const ok = [];
  const failed = [];
  for (let i = 0; i < ids.length; i += size) {
    const chunk = ids.slice(i, i + size);
    try {
      await apply(chunk);
      ok.push(...chunk);
    } catch (error) {
      console.error("Bulk chunk failed:", error);
      failed.push({ ids: chunk, code: error?.code });
    }
  }
  return { ok, failed };
};
