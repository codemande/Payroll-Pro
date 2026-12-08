import express from "express";
import auth from "../middleware/authMiddleware.js";
import { canAudit } from "../middleware/access.js";
import { listAudit, exportAudit, auditMeta } from "../controllers/auditController.js";

// Administrators and the read-only demo (viewer) may read it. HR and employee portal logins get 403 from canAudit.
// Read routes only: the audit log cannot be written, edited or deleted through the API.
const router = express.Router();

router.get("/", auth, canAudit, listAudit);
router.get("/export", auth, canAudit, exportAudit);
router.get("/meta", auth, canAudit, auditMeta);

export default router;
