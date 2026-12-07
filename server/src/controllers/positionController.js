import Position from "../models/Position.model.js";
import { sendDbError } from "../utils/httpErrors.js";
import { validate } from "../utils/validators.js";
import { positionSchema } from "../utils/schemas.js";

const getPositions = async (req, res) => {
  try {
    res.json(await Position.find());
  } catch (error) {
    sendDbError(res, error, "Failed to fetch positions");
  }
};

const createPosition = async (req, res) => {
  try {
    const parsed = validate(req.body, positionSchema);
    if (parsed.error) return res.status(400).json({ message: parsed.error });
    const position = await Position.create(parsed.value);
    res.status(201).json(position);
  } catch (error) {
    sendDbError(res, error, "Failed to create position", "A position with that title");
  }
};

const updatePosition = async (req, res) => {
  try {
    const parsed = validate(req.body, positionSchema, { partial: true });
    if (parsed.error) return res.status(400).json({ message: parsed.error });

    const position = await Position.update(req.params.id, parsed.value);
    if (!position) return res.status(404).json({ message: "Position not found" });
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
    res.json({ message: "Position deleted" });
  } catch (error) {
    sendDbError(res, error, "Failed to delete position");
  }
};

export { getPositions, createPosition, updatePosition, deletePosition };
