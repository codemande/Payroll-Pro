import express from "express";
import { createEmployee, getEmployees, getEmployeeById, updateEmployee, deleteEmployee, bulkEmployees } from "../controllers/employeeController.js";
import auth from "../middleware/authMiddleware.js";
import { canWrite, canView, canAudit } from "../middleware/access.js";
import deductionRoutes from "./deductionRoutes.js";
import SalaryHistoryRoutes from "../routes/salaryHistoryRoutes.js";
import portalAccountRoutes from "./portalAccountRoutes.js";
import { employeeHistory } from "../controllers/auditController.js";
import { previewEmployeeImport, importEmployees } from "../controllers/employeeImportController.js";
import { employeeImportLimiter } from "../utils/rateLimit.js";
import { IMPORT_BODY_LIMIT } from "../utils/employeeImport.js";

const router = express.Router();

router.post("/", auth, canWrite, createEmployee);

router.get("/", auth, canView, getEmployees);

// Must stay above "/:id" so "bulk" is not read as an employee id
router.post("/bulk", auth, canWrite, bulkEmployees);

// Import from a CSV / Excel file: the browser reads the file and sends the rows as JSON. These routes read a bigger body
// than the rest of the API (app.js skips its small limit for them), and only after sign-in, role and rate-limit checks.
router.post("/import/preview", auth, canWrite, employeeImportLimiter, express.json({ limit: IMPORT_BODY_LIMIT }), previewEmployeeImport);
router.post("/import", auth, canWrite, employeeImportLimiter, express.json({ limit: IMPORT_BODY_LIMIT }), importEmployees);

router.get("/:id", auth, canView, getEmployeeById);

// Changes that concern this employee (salary changes, edits, leave decisions, ...), read from the audit log: same access as the Audit Log page
router.get("/:id/history", auth, canAudit, employeeHistory);

router.put("/:id", auth, canWrite, updateEmployee );

router.delete("/:id", auth, canWrite, deleteEmployee );

// Nested Routes
router.use("/:id/deductions", auth, canView, deductionRoutes);
router.use("/:id/salary-history", auth, canView, SalaryHistoryRoutes);
router.use("/:id/portal-account", auth, portalAccountRoutes); // each route inside picks canView or canWrite

export default router;