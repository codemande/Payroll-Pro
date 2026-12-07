import DeductionType from "../models/DeductionType.model.js";
import { sendDbError, isBlank } from "../utils/httpErrors.js";

const validPct = (v) => v !== "" && v !== null && Number.isFinite(Number(v)) && Number(v) >= 0 && Number(v) <= 100;

/* Create Deduction Type */
const createDeductionType = async (req, res) => {
  try {
    const { name, description, defaultPercentage } = req.body;

    if (isBlank(name)) return res.status(400).json({ message: "Name is required" });
    if (defaultPercentage !== undefined && !validPct(defaultPercentage)) {
      return res.status(400).json({ message: "Default percentage must be between 0 and 100" });
    }

    const deductionType = await DeductionType.create({ name: name.trim(), description, defaultPercentage });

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
    const { name, description, defaultPercentage, isActive } = req.body;
    const changes = {};

    if (name !== undefined) {
      if (isBlank(name)) return res.status(400).json({ message: "Name cannot be empty" });
      changes.name = name.trim();
    }
    if (description !== undefined) changes.description = description;
    if (defaultPercentage !== undefined) {
      if (!validPct(defaultPercentage)) {
        return res.status(400).json({ message: "Default percentage must be between 0 and 100" });
      }
      changes.defaultPercentage = defaultPercentage;
    }
    if (isActive !== undefined) {
      if (typeof isActive !== "boolean") return res.status(400).json({ message: "isActive must be true or false" });
      changes.isActive = isActive;
    }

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
