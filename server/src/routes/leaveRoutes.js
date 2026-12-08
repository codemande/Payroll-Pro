import express from "express";
import auth from "../middleware/authMiddleware.js";
import canView from "../middleware/viewerMiddleware.js";
import admin from "../middleware/adminMiddleware.js";
import {
  getLeaveTypes, createLeaveType, updateLeaveType, deleteLeaveType,
  getLeaveRequests, createLeaveRequest, updateLeaveRequest, approveLeaveRequest, rejectLeaveRequest, deleteLeaveRequest,
  getLeaveBalances, getLeaveSummary, bulkLeaveRequests,
} from "../controllers/leaveController.js";

const router = express.Router();

router.get("/types", auth, canView, getLeaveTypes);
router.post("/types", auth, admin, createLeaveType);
router.put("/types/:id", auth, admin, updateLeaveType);
router.delete("/types/:id", auth, admin, deleteLeaveType);

router.get("/requests", auth, canView, getLeaveRequests);
router.post("/requests", auth, admin, createLeaveRequest);
router.post("/requests/bulk", auth, admin, bulkLeaveRequests);
router.put("/requests/:id", auth, admin, updateLeaveRequest);
router.post("/requests/:id/approve", auth, admin, approveLeaveRequest);
router.post("/requests/:id/reject", auth, admin, rejectLeaveRequest);
router.delete("/requests/:id", auth, admin, deleteLeaveRequest);

router.get("/balances", auth, canView, getLeaveBalances);
router.get("/summary", auth, canView, getLeaveSummary);

export default router;
