import DeductionType from "../models/DeductionType.model.js";
import { sendDbError } from "../utils/httpErrors.js";
import { validate } from "../utils/validators.js";
import { deductionTypeSchema } from "../utils/schemas.js";
import { parseListQuery, runList } from "../utils/listQuery.js";
import { deductionTypeSpec } from "../utils/listSpecs.js";
import { parseBulkRequest, selectTargets, bulkResult, inChunks } from "../utils/bulk.js";
import { recordAudit, diff, snap, fieldList, newBatchId } from "../utils/audit.js";

/* Create Deduction Type */
const createDeductionType = async (req, res) => {
  try {
    const parsed = validate(req.body, deductionTypeSchema);
    if (parsed.error) return res.status(400).json({ message: parsed.error });

    const deductionType = await DeductionType.create(parsed.value);

    await recordAudit(req, {
      action: "deduction_type.create", entityType: "deduction_type", entityId: deductionType.id, entityLabel: deductionType.name,
      summary: `Added deduction type ${deductionType.name}`, changes: diff(null, snap.deductionType(deductionType)),
    });
    res.status(201).json(deductionType);
  } catch (error) {
    sendDbError(res, error, "Failed to create deduction type", "A deduction type with that name");
  }
};

/* Get Deduction Types */
// Plain list for dropdowns; q / status / inUse / sort / page for the Deduction Types page.
// Every row carries usageCount (employee deductions using it).
const getDeductionTypes = async (req, res) => {
  try {
    const parsed = parseListQuery(req.query, deductionTypeSpec);
    if (parsed.error) return res.status(400).json({ message: parsed.error });
    const [types, counts] = await Promise.all([DeductionType.find(), DeductionType.usageCounts()]);
    const rows = types.map((t) => ({ ...t, usageCount: counts.get(t.id) || 0 }));
    res.json(runList(rows, parsed.value, deductionTypeSpec));
  } catch (error) {
    sendDbError(res, error, "Failed to fetch deduction types");
  }
};

/* Update Deduction Type (name, description, defaultPercentage, isActive) */
const updateDeductionType = async (req, res) => {
  try {
    const parsed = validate(req.body, deductionTypeSchema, { partial: true });
    if (parsed.error) return res.status(400).json({ message: parsed.error });
    const changes = parsed.value;

    const before = await DeductionType.findById(req.params.id);
    const deductionType = await DeductionType.update(req.params.id, changes);
    if (!deductionType) return res.status(404).json({ message: "Deduction type not found" });
    const changed = diff(snap.deductionType(before), snap.deductionType(deductionType));
    if (Object.keys(changed).length > 0) {
      await recordAudit(req, {
        action: "deduction_type.update", entityType: "deduction_type", entityId: deductionType.id, entityLabel: deductionType.name,
        summary: `Edited deduction type ${deductionType.name}: ${fieldList(changed)}`, changes: changed,
      });
    }
    res.json(deductionType);
  } catch (error) {
    sendDbError(res, error, "Failed to update deduction type", "A deduction type with that name");
  }
};

/* Delete Deduction Type (blocked while employees use it) */
const deleteDeductionType = async (req, res) => {
  try {
    const deductionType = await DeductionType.findById(req.params.id);
    if (!deductionType) return res.status(404).json({ message: "Deduction type not found" });

    const inUse = await DeductionType.countUsage(deductionType.id);
    if (inUse > 0) {
      return res.status(409).json({
        message: `Cannot delete "${deductionType.name}": it is used by ${inUse} employee deduction${inUse === 1 ? "" : "s"}. Deactivate it instead.`,
      });
    }

    await DeductionType.remove(deductionType.id);
    await recordAudit(req, {
      action: "deduction_type.delete", entityType: "deduction_type", entityId: deductionType.id, entityLabel: deductionType.name,
      summary: `Deleted deduction type ${deductionType.name}`, changes: diff(snap.deductionType(deductionType), null),
    });
    res.json({ message: "Deduction type deleted" });
  } catch (error) {
    sendDbError(res, error, "Failed to delete deduction type");
  }
};

const usedMessage = (name, n) => `"${name}" is used by ${n} employee deduction${n === 1 ? "" : "s"}. Deactivate it instead`;

// POST /api/deduction-types/bulk { action: "delete", ids | matching }. Types that employees use are skipped.
const bulkDeductionTypes = async (req, res) => {
  try {
    const request = parseBulkRequest(req.body, { actions: ["delete"], spec: deductionTypeSpec });
    if (request.error) return res.status(400).json({ message: request.error });

    const [types, counts] = await Promise.all([DeductionType.find(), DeductionType.usageCounts()]);
    const rows = types.map((t) => ({ ...t, usageCount: counts.get(t.id) || 0 }));
    const picked = selectTargets(rows, request.target, deductionTypeSpec);
    if (picked.error) return res.status(400).json({ message: picked.error });

    const eligible = picked.rows.filter((t) => t.usageCount === 0);
    const skipped = picked.rows
      .filter((t) => t.usageCount > 0)
      .map((t) => ({ id: t.id, label: t.name, reason: usedMessage(t.name, t.usageCount), code: "IN_USE" }));

    const { ok, failed } = await inChunks(eligible.map((t) => t.id), (ids) => DeductionType.removeMany(ids));
    const okSet = new Set(ok);
    for (const f of failed) {
      for (const id of f.ids) {
        const t = eligible.find((x) => x.id === id);
        skipped.push({ id, label: t.name, reason: f.code === "23503" ? "It was just added to an employee" : "Could not be deleted. Try again", code: "FAILED" });
      }
    }

    const batchId = newBatchId();
    await recordAudit(
      req,
      eligible.filter((t) => okSet.has(t.id)).map((t) => ({
        action: "deduction_type.delete", entityType: "deduction_type", entityId: t.id, entityLabel: t.name,
        summary: `Deleted deduction type ${t.name} (bulk action)`, changes: diff(snap.deductionType(t), null), metadata: { bulk: true, batchId },
      }))
    );

    res.json(
      bulkResult({
        action: "delete",
        requested: picked.rows.length,
        succeeded: eligible.filter((t) => okSet.has(t.id)).map((t) => ({ id: t.id, label: t.name })),
        skipped,
        missing: picked.missing,
        verb: "Deleted",
        noun: "deduction type",
        nouns: "deduction types",
      })
    );
  } catch (error) {
    sendDbError(res, error, "Failed to delete the selected deduction types");
  }
};

export { createDeductionType, getDeductionTypes, updateDeductionType, deleteDeductionType, bulkDeductionTypes };
