import express from "express";
import auth from "../middleware/authMiddleware.js";
import { canWrite, canView } from "../middleware/access.js";
import {
  getLeaveTypes, createLeaveType, updateLeaveType, deleteLeaveType,
  getLeaveRequests, createLeaveRequest, updateLeaveRequest, approveLeaveRequest, rejectLeaveRequest, deleteLeaveRequest,
  getLeaveBalances, getLeaveSummary, bulkLeaveRequests,
} from "../controllers/leaveController.js";

const router = express.Router();

router.get("/types", auth, canView, getLeaveTypes);
router.post("/types", auth, canWrite, createLeaveType);
router.put("/types/:id", auth, canWrite, updateLeaveType);
router.delete("/types/:id", auth, canWrite, deleteLeaveType);

router.get("/requests", auth, canView, getLeaveRequests);
router.post("/requests", auth, canWrite, createLeaveRequest);
router.post("/requests/bulk", auth, canWrite, bulkLeaveRequests);
router.put("/requests/:id", auth, canWrite, updateLeaveRequest);
router.post("/requests/:id/approve", auth, canWrite, approveLeaveRequest);
router.post("/requests/:id/reject", auth, canWrite, rejectLeaveRequest);
router.delete("/requests/:id", auth, canWrite, deleteLeaveRequest);

router.get("/balances", auth, canView, getLeaveBalances);
router.get("/summary", auth, canView, getLeaveSummary);

export default router;
