import express from "express";
import { getPositions, createPosition, updatePosition, deletePosition, bulkPositions } from "../controllers/positionController.js";
import auth from "../middleware/authMiddleware.js";
import { canWrite, canView } from "../middleware/access.js";

const router = express.Router();

router.post("/", auth, canWrite, createPosition);
router.get("/", auth, canView, getPositions);
router.post("/bulk", auth, canWrite, bulkPositions);
router.put("/:id", auth, canWrite, updatePosition);
router.delete("/:id", auth, canWrite, deletePosition);

export default router;
