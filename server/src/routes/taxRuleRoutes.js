import express from "express";
import auth from "../middleware/authMiddleware.js";
import { adminOnly, canView } from "../middleware/access.js";
import { listRuleSets, listPresets, create, createFromPreset, update, remove, preview } from "../controllers/taxRuleController.js";

const router = express.Router();

// Reading (admin, hr, read-only demo). Editing is administrators only (HR can look but not change). Employees (portal) have no access here.
router.get("/", auth, canView, listRuleSets);
router.get("/presets", auth, canView, listPresets);
router.post("/preview", auth, canView, preview); // calculates a sample, saves nothing
router.post("/", auth, adminOnly, create);
router.post("/from-preset", auth, adminOnly, createFromPreset);
router.put("/:id", auth, adminOnly, update);
router.delete("/:id", auth, adminOnly, remove);

export default router;
