import DeductionType from "../models/DeductionType.model.js";
import { sendDbError } from "../utils/httpErrors.js";
import { validate } from "../utils/validators.js";
import { deductionTypeSchema } from "../utils/schemas.js";

/* Create Deduction Type */
const createDeductionType = async (req, res) => {
  try {
    const parsed = validate(req.body, deductionTypeSchema);
    if (parsed.error) return res.status(400).json({ message: parsed.error });

    const deductionType = await DeductionType.create(parsed.value);

    res.status(201).json(deductionType);
  } catch (error) {
    sendDbError(res, error, "Failed to create deduction type", "A deduction type with that name");
  }
};

/* Get Deduction Types */
const getDeductionTypes = async (req, res) => {
  try {
    res.json(await DeductionType.find());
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

    const deductionType = await DeductionType.update(req.params.id, changes);
    if (!deductionType) return res.status(404).json({ message: "Deduction type not found" });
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
    res.json({ message: "Deduction type deleted" });
  } catch (error) {
    sendDbError(res, error, "Failed to delete deduction type");
  }
};

export { createDeductionType, getDeductionTypes, updateDeductionType, deleteDeductionType };
