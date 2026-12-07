import Position from "../models/Position.model.js";
import { sendDbError, isBlank } from "../utils/httpErrors.js";

const getPositions = async (req, res) => {
  try {
    res.json(await Position.find());
  } catch (error) {
    sendDbError(res, error, "Failed to fetch positions");
  }
};

const createPosition = async (req, res) => {
  try {
    if (isBlank(req.body.title)) return res.status(400).json({ message: "Title is required" });
    const position = await Position.create({
      title: req.body.title.trim(),
      department: typeof req.body.department === "string" ? req.body.department.trim() : undefined,
    });
    res.status(201).json(position);
  } catch (error) {
    sendDbError(res, error, "Failed to create position", "A position with that title");
  }
};

const updatePosition = async (req, res) => {
  try {
    const { title, department } = req.body;
    const changes = {};
    if (title !== undefined) {
      if (isBlank(title)) return res.status(400).json({ message: "Title cannot be empty" });
      changes.title = title.trim();
    }
    if (department !== undefined) {
      if (isBlank(department)) return res.status(400).json({ message: "Department cannot be empty" });
      changes.department = department.trim();
    }

    const position = await Position.update(req.params.id, changes);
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
