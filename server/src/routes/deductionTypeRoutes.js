import express from "express";
import {
  createDeductionType,
  getDeductionTypes,
  updateDeductionType,
  deleteDeductionType,
  bulkDeductionTypes,
} from "../controllers/deductionTypeController.js";
import auth from "../middleware/authMiddleware.js";
import { canWrite, canView } from "../middleware/access.js";

const router = express.Router();

router.post("/", auth, canWrite, createDeductionType);
router.get("/", auth, canView, getDeductionTypes);
router.post("/bulk", auth, canWrite, bulkDeductionTypes);
router.put("/:id", auth, canWrite, updateDeductionType);
router.delete("/:id", auth, canWrite, deleteDeductionType);

export default router;
