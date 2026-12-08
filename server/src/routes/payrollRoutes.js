import express from "express";
import auth from "../middleware/authMiddleware.js";
import canView from "../middleware/viewerMiddleware.js";
import admin from "../middleware/adminMiddleware.js";
import { getEmployeePayroll, getPayrollSummary } from "../controllers/payrollController.js";

const router = express.Router();

router.get("/", auth, canView, getPayrollSummary);
router.get("/:id", auth, canView, getEmployeePayroll);

export default router;
