import express from "express";
import auth from "../middleware/authMiddleware.js";
import canView from "../middleware/viewerMiddleware.js";
import admin from "../middleware/adminMiddleware.js";
import { getMonthAttendance, markAttendance } from "../controllers/attendanceController.js";

const router = express.Router();

router.get("/", auth, canView, getMonthAttendance);
router.post("/mark", auth, admin, markAttendance);

export default router;
