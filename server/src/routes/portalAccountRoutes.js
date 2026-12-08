import express from "express";
import { canWrite, canView } from "../middleware/access.js";
import {
  getPortalAccount, createPortalAccount, resetPortalPassword, updatePortalAccount, deletePortalAccount,
} from "../controllers/portalAccountController.js";

// Mounted at /api/employees/:id/portal-account (auth is applied by the parent router).
const router = express.Router({ mergeParams: true });

router.get("/", canView, getPortalAccount);
router.post("/", canWrite, createPortalAccount);
router.post("/reset-password", canWrite, resetPortalPassword);
router.put("/", canWrite, updatePortalAccount);
router.delete("/", canWrite, deletePortalAccount);

export default router;
