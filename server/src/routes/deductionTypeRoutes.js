import express from "express";
import {
  createDeductionType,
  getDeductionTypes,
  updateDeductionType,
  deleteDeductionType,
} from "../controllers/deductionTypeController.js";
import admin from "../middleware/adminMiddleware.js";
import auth from "../middleware/authMiddleware.js";
import canView from "../middleware/viewerMiddleware.js";

const router = express.Router();

router.post("/", auth, admin, createDeductionType);
router.get("/", auth, canView, getDeductionTypes);
router.put("/:id", auth, admin, updateDeductionType);
router.delete("/:id", auth, admin, deleteDeductionType);

export default router;
