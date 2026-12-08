import express from "express";
import auth from "../middleware/authMiddleware.js";
import canView from "../middleware/viewerMiddleware.js";
import { listAudit, exportAudit, auditMeta } from "../controllers/auditController.js";

// Admin-only page, with the read-only demo (viewer) allowed to look. Employee portal logins get 403 from canView.
// Read routes only: the audit log cannot be written, edited or deleted through the API.
const router = express.Router();

router.get("/", auth, canView, listAudit);
router.get("/export", auth, canView, exportAudit);
router.get("/meta", auth, canView, auditMeta);

export default router;
