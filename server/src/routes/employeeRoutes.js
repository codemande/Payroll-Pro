import express from "express";
import { createEmployee, getEmployees, getEmployeeById, updateEmployee, deleteEmployee } from "../controllers/employeeController.js";
import admin from "../middleware/adminMiddleware.js";
import auth from "../middleware/authMiddleware.js";
import canView from "../middleware/viewerMiddleware.js";
import deductionRoutes from "./deductionRoutes.js";
import SalaryHistoryRoutes from "../routes/salaryHistoryRoutes.js";

const router = express.Router();

router.post("/", auth, admin, createEmployee);

router.get("/", auth, canView, getEmployees);

router.get("/:id", auth, canView, getEmployeeById);

router.put("/:id", auth, admin, updateEmployee );

router.delete("/:id", auth, admin, deleteEmployee );

// Nested Routes
router.use("/:id/deductions", auth, canView, deductionRoutes);
router.use("/:id/salary-history", auth, canView, SalaryHistoryRoutes);

export default router;