import express from "express";
import auth from "../middleware/authMiddleware.js";
import canView from "../middleware/viewerMiddleware.js";
import admin from "../middleware/adminMiddleware.js";
import { getEmployeePayroll, getPayrollSummary, getPayrollOverview } from "../controllers/payrollController.js";
import { getMonthPayslips, listRuns, getRun, getRunLines, createRun, recalculateRun, lockRun, deleteRun, bulkRuns } from "../controllers/payrollRunController.js";

const router = express.Router();

router.get("/", auth, canView, getPayrollSummary);

// Payroll runs. These must stay above "/:id" so "runs" and "overview" are not read as an employee id.
router.get("/runs", auth, canView, listRuns);
router.post("/runs", auth, admin, createRun);
router.post("/runs/bulk", auth, admin, bulkRuns);
router.get("/runs/:id", auth, canView, getRun);
router.get("/runs/:id/lines", auth, canView, getRunLines);
router.post("/runs/:id/recalculate", auth, admin, recalculateRun);
router.post("/runs/:id/lock", auth, admin, lockRun);
router.delete("/runs/:id", auth, admin, deleteRun);

router.get("/payslips", auth, canView, getMonthPayslips);
router.get("/overview", auth, canView, getPayrollOverview);
router.get("/:id", auth, canView, getEmployeePayroll);

export default router;
