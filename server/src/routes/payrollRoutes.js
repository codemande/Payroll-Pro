import express from "express";
import auth from "../middleware/authMiddleware.js";
import canView from "../middleware/viewerMiddleware.js";
import admin from "../middleware/adminMiddleware.js";
import { getEmployeePayroll, getPayrollSummary, getPayrollOverview } from "../controllers/payrollController.js";

const router = express.Router();

router.get("/", auth, canView, getPayrollSummary);
// must stay above "/:id" so "overview" is not read as an employee id
router.get("/overview", auth, canView, getPayrollOverview);
router.get("/:id", auth, canView, getEmployeePayroll);

export default router;
