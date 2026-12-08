import express from "express";
import { addEmployeeDeduction, getEmployeeDeductions } from "../controllers/deductionController.js";
import auth from "../middleware/authMiddleware.js";
import { canWrite, canView } from "../middleware/access.js";

const router = express.Router({ mergeParams: true });

router.post("/", auth, canWrite, addEmployeeDeduction);
router.get("/", auth, canView, getEmployeeDeductions);

export default router;