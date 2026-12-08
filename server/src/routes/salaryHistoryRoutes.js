import express from "express";
import { addSalaryHistory, getSalaryHistory, updateSalaryHistory } from "../controllers/salaryHistoryController.js";
import admin from "../middleware/adminMiddleware.js";
import auth from "../middleware/authMiddleware.js";
import canView from "../middleware/viewerMiddleware.js";

const router = express.Router({ mergeParams: true });

router.post("/", auth, admin, addSalaryHistory);
router.get("/", auth, canView, getSalaryHistory);
router.put("/:historyId", auth, admin, updateSalaryHistory);

export default router;