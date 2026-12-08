import express from "express";
import { getPositions, createPosition, updatePosition, deletePosition, bulkPositions } from "../controllers/positionController.js";
import admin from "../middleware/adminMiddleware.js";
import auth from "../middleware/authMiddleware.js";
import canView from "../middleware/viewerMiddleware.js";

const router = express.Router();

router.post("/", auth, admin, createPosition);
router.get("/", auth, canView, getPositions);
router.post("/bulk", auth, admin, bulkPositions);
router.put("/:id", auth, admin, updatePosition);
router.delete("/:id", auth, admin, deletePosition);

export default router;
