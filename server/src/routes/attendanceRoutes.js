import express from "express";
import auth from "../middleware/authMiddleware.js";
import { canWrite, canView } from "../middleware/access.js";
import { getMonthAttendance, markAttendance } from "../controllers/attendanceController.js";

const router = express.Router();

router.get("/", auth, canView, getMonthAttendance);
router.post("/mark", auth, canWrite, markAttendance);

export default router;
