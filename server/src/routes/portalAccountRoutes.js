import express from "express";
import admin from "../middleware/adminMiddleware.js";
import canView from "../middleware/viewerMiddleware.js";
import {
  getPortalAccount, createPortalAccount, resetPortalPassword, updatePortalAccount, deletePortalAccount,
} from "../controllers/portalAccountController.js";

// Mounted at /api/employees/:id/portal-account (auth is applied by the parent router).
const router = express.Router({ mergeParams: true });

router.get("/", canView, getPortalAccount);
router.post("/", admin, createPortalAccount);
router.post("/reset-password", admin, resetPortalPassword);
router.put("/", admin, updatePortalAccount);
router.delete("/", admin, deletePortalAccount);

export default router;
