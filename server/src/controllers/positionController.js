import Position from "../models/Position.model.js";
import { sendDbError } from "../utils/httpErrors.js";
import { validate } from "../utils/validators.js";
import { positionSchema } from "../utils/schemas.js";
import { parseListQuery, runList } from "../utils/listQuery.js";
import { positionSpec } from "../utils/listSpecs.js";
import { parseBulkRequest, selectTargets, bulkResult, inChunks } from "../utils/bulk.js";
import { recordAudit, diff, snap, fieldList, newBatchId } from "../utils/audit.js";

// Plain list for dropdowns; q / department / inUse / sort / page for the Positions page.
// Every row carries employeeCount (inactive employees included, like the delete check).
const getPositions = async (req, res) => {
  try {
    const parsed = parseListQuery(req.query, positionSpec);
    if (parsed.error) return res.status(400).json({ message: parsed.error });
    const [positions, counts] = await Promise.all([Position.find(), Position.employeeCounts()]);
    const rows = positions.map((p) => ({ ...p, employeeCount: counts.get(p.id) || 0 }));
    res.json(runList(rows, parsed.value, positionSpec));
  } catch (error) {
    sendDbError(res, error, "Failed to fetch positions");
  }
};

const createPosition = async (req, res) => {
  try {
    const parsed = validate(req.body, positionSchema);
    if (parsed.error) return res.status(400).json({ message: parsed.error });
    const position = await Position.create(parsed.value);
    await recordAudit(req, {
      action: "position.create", entityType: "position", entityId: position.id, entityLabel: position.title,
      summary: `Added position ${position.title}`, changes: diff(null, snap.position(position)),
    });
    res.status(201).json(position);
  } catch (error) {
    sendDbError(res, error, "Failed to create position", "A position with that title");
  }
};

const updatePosition = async (req, res) => {
  try {
    const parsed = validate(req.body, positionSchema, { partial: true });
    if (parsed.error) return res.status(400).json({ message: parsed.error });

    const before = await Position.findById(req.params.id);
    const position = await Position.update(req.params.id, parsed.value);
    if (!position) return res.status(404).json({ message: "Position not found" });
    const changes = diff(snap.position(before), snap.position(position));
    if (Object.keys(changes).length > 0) {
      await recordAudit(req, {
        action: "position.update", entityType: "position", entityId: position.id, entityLabel: position.title,
        summary: `Edited position ${position.title}: ${fieldList(changes)}`, changes,
      });
    }
    res.json(position);
  } catch (error) {
    sendDbError(res, error, "Failed to update position", "A position with that title");
  }
};

const deletePosition = async (req, res) => {
  try {
    const position = await Position.findById(req.params.id);
    if (!position) return res.status(404).json({ message: "Position not found" });

    const inUse = await Position.countEmployees(position.id);
    if (inUse > 0) {
      return res.status(409).json({
        message: `Cannot delete "${position.title}": ${inUse} employee${inUse === 1 ? "" : "s"} (including inactive ones) still ${inUse === 1 ? "has" : "have"} this position. Reassign them first.`,
      });
    }

    await Position.remove(position.id);
    await recordAudit(req, {
      action: "position.delete", entityType: "position", entityId: position.id, entityLabel: position.title,
      summary: `Deleted position ${position.title}`, changes: diff(snap.position(position), null),
    });
    res.json({ message: "Position deleted" });
  } catch (error) {
    sendDbError(res, error, "Failed to delete position");
  }
};

const inUseMessage = (title, n) =>
  `"${title}" still has ${n} employee${n === 1 ? "" : "s"} (including inactive ones). Reassign them first`;

// POST /api/positions/bulk { action: "delete", ids | matching }. Positions that still have employees are skipped.
const bulkPositions = async (req, res) => {
  try {
    const request = parseBulkRequest(req.body, { actions: ["delete"], spec: positionSpec });
    if (request.error) return res.status(400).json({ message: request.error });

    const [positions, counts] = await Promise.all([Position.find(), Position.employeeCounts()]);
    const rows = positions.map((p) => ({ ...p, employeeCount: counts.get(p.id) || 0 }));
    const picked = selectTargets(rows, request.target, positionSpec);
    if (picked.error) return res.status(400).json({ message: picked.error });

    const eligible = picked.rows.filter((p) => p.employeeCount === 0);
    const skipped = picked.rows
      .filter((p) => p.employeeCount > 0)
      .map((p) => ({ id: p.id, label: p.title, reason: inUseMessage(p.title, p.employeeCount), code: "IN_USE" }));

    const { ok, failed } = await inChunks(eligible.map((p) => p.id), (ids) => Position.removeMany(ids));
    const okSet = new Set(ok);
    for (const f of failed) {
      for (const id of f.ids) {
        const p = eligible.find((x) => x.id === id);
        skipped.push({ id, label: p.title, reason: f.code === "23503" ? "An employee was just assigned to it" : "Could not be deleted. Try again", code: "FAILED" });
      }
    }

    const batchId = newBatchId();
    await recordAudit(
      req,
      eligible.filter((p) => okSet.has(p.id)).map((p) => ({
        action: "position.delete", entityType: "position", entityId: p.id, entityLabel: p.title,
        summary: `Deleted position ${p.title} (bulk action)`, changes: diff(snap.position(p), null), metadata: { bulk: true, batchId },
      }))
    );

    res.json(
      bulkResult({
        action: "delete",
        requested: picked.rows.length,
        succeeded: eligible.filter((p) => okSet.has(p.id)).map((p) => ({ id: p.id, label: p.title })),
        skipped,
        missing: picked.missing,
        verb: "Deleted",
        noun: "position",
        nouns: "positions",
      })
    );
  } catch (error) {
    sendDbError(res, error, "Failed to delete the selected positions");
  }
};

export { getPositions, createPosition, updatePosition, deletePosition, bulkPositions };
