import express from "express";
import auth from "../middleware/authMiddleware.js";
import { canWrite, adminOnly, canView } from "../middleware/access.js";
import { getEmployeePayroll, getPayrollSummary, getPayrollOverview } from "../controllers/payrollController.js";
import { emailSendLimiter } from "../utils/rateLimit.js";
import { emailPayslips, payslipEmailStatus } from "../controllers/emailController.js";
import { getMonthPayslips, listRuns, getRun, getRunLines, createRun, recalculateRun, lockRun, deleteRun, bulkRuns } from "../controllers/payrollRunController.js";

const router = express.Router();

router.get("/", auth, canView, getPayrollSummary);

// Payroll runs. These must stay above "/:id" so "runs" and "overview" are not read as an employee id.
router.get("/runs", auth, canView, listRuns);
router.post("/runs", auth, canWrite, createRun);
router.post("/runs/bulk", auth, canWrite, bulkRuns);
router.get("/runs/:id", auth, canView, getRun);
router.get("/runs/:id/lines", auth, canView, getRunLines);
router.post("/runs/:id/recalculate", auth, canWrite, recalculateRun);
// Locking is permanent, so it is administrators only (HR prepares draft runs, an admin locks them)
router.post("/runs/:id/lock", auth, adminOnly, lockRun);
router.delete("/runs/:id", auth, canWrite, deleteRun);
// Email the payslips of a LOCKED run (queued, see mail/queue.js) and see who got theirs
router.get("/runs/:id/email-status", auth, canView, payslipEmailStatus);
router.post("/runs/:id/email-payslips", auth, canWrite, emailSendLimiter, emailPayslips);

router.get("/payslips", auth, canView, getMonthPayslips);
router.get("/overview", auth, canView, getPayrollOverview);
router.get("/:id", auth, canView, getEmployeePayroll);

export default router;
