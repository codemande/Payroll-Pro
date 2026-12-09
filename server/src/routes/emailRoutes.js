import express from "express";
import auth from "../middleware/authMiddleware.js";
import { canView, canWrite, adminOnly } from "../middleware/access.js";
import { emailSendLimiter } from "../utils/rateLimit.js";
import { getStatus, listJobs, getJob, retryJob, sendTest } from "../controllers/emailController.js";

// The email send log. Payslip emails themselves are started from the payroll run (POST /api/payroll/runs/:id/email-payslips).
const router = express.Router();

router.get("/status", auth, canView, getStatus);
router.get("/jobs", auth, canView, listJobs);
router.get("/jobs/:id", auth, canView, getJob);
router.post("/jobs/:id/retry", auth, canWrite, emailSendLimiter, retryJob);
router.post("/test", auth, adminOnly, emailSendLimiter, sendTest); // checks the Brevo key and verified sender

export default router;
