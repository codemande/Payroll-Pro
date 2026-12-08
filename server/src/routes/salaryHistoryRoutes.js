import express from "express";
import { addSalaryHistory, getSalaryHistory, updateSalaryHistory } from "../controllers/salaryHistoryController.js";
import auth from "../middleware/authMiddleware.js";
import { canWrite, canView } from "../middleware/access.js";

const router = express.Router({ mergeParams: true });

router.post("/", auth, canWrite, addSalaryHistory);
router.get("/", auth, canView, getSalaryHistory);
router.put("/:historyId", auth, canWrite, updateSalaryHistory);

export default router;