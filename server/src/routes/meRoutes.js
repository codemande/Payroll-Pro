import express from "express";
import auth from "../middleware/authMiddleware.js";
import { portalAccess, blockDemoWrites } from "../middleware/portalMiddleware.js";
import { passwordLimiter } from "../utils/rateLimit.js";
import {
  getProfile, updateProfile, changePassword, listPayslips, getPayslip,
  listLeaveTypes, getBalances, listLeaveRequests, createLeaveRequest, cancelLeaveRequest, getAttendance,
} from "../controllers/meController.js";

// Employee self-service. Every route needs a login (auth) and an active employee portal account (portalAccess).
// Nothing here takes an employee id: the data is always the signed-in employee's own.
const router = express.Router();

router.use(auth);

// The one thing allowed before the forced first-login password change
router.post("/password", passwordLimiter, portalAccess({ allowPasswordChange: true }), blockDemoWrites, changePassword);

router.use(portalAccess());

router.get("/", getProfile);
router.put("/profile", blockDemoWrites, updateProfile);

router.get("/payslips", listPayslips);
router.get("/payslips/:period", getPayslip);

router.get("/leave/types", listLeaveTypes);
router.get("/leave/balances", getBalances);
router.get("/leave/requests", listLeaveRequests);
router.post("/leave/requests", blockDemoWrites, createLeaveRequest);
router.delete("/leave/requests/:id", blockDemoWrites, cancelLeaveRequest);

router.get("/attendance", getAttendance);

export default router;
