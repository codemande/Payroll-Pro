import express from "express";
import auth from "../middleware/authMiddleware.js";
import canView from "../middleware/viewerMiddleware.js";
import admin from "../middleware/adminMiddleware.js";
import { listRuleSets, listPresets, create, createFromPreset, update, remove, preview } from "../controllers/taxRuleController.js";

const router = express.Router();

// Reading (admin + read-only demo). Editing is admin only. Employees (portal) have no access here.
router.get("/", auth, canView, listRuleSets);
router.get("/presets", auth, canView, listPresets);
router.post("/preview", auth, canView, preview); // calculates a sample, saves nothing
router.post("/", auth, admin, create);
router.post("/from-preset", auth, admin, createFromPreset);
router.put("/:id", auth, admin, update);
router.delete("/:id", auth, admin, remove);

export default router;
