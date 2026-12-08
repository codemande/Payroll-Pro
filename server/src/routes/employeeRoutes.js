import express from "express";
import { createEmployee, getEmployees, getEmployeeById, updateEmployee, deleteEmployee, bulkEmployees } from "../controllers/employeeController.js";
import admin from "../middleware/adminMiddleware.js";
import auth from "../middleware/authMiddleware.js";
import canView from "../middleware/viewerMiddleware.js";
import deductionRoutes from "./deductionRoutes.js";
import SalaryHistoryRoutes from "../routes/salaryHistoryRoutes.js";
import portalAccountRoutes from "./portalAccountRoutes.js";
import { employeeHistory } from "../controllers/auditController.js";

const router = express.Router();

router.post("/", auth, admin, createEmployee);

router.get("/", auth, canView, getEmployees);

// Must stay above "/:id" so "bulk" is not read as an employee id
router.post("/bulk", auth, admin, bulkEmployees);

router.get("/:id", auth, canView, getEmployeeById);

// Changes that concern this employee (salary changes, edits, leave decisions, ...), read from the audit log
router.get("/:id/history", auth, canView, employeeHistory);

router.put("/:id", auth, admin, updateEmployee );

router.delete("/:id", auth, admin, deleteEmployee );

// Nested Routes
router.use("/:id/deductions", auth, canView, deductionRoutes);
router.use("/:id/salary-history", auth, canView, SalaryHistoryRoutes);
router.use("/:id/portal-account", auth, portalAccountRoutes); // each route inside picks canView or admin

export default router;