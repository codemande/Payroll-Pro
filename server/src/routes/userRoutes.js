import express from "express";
import auth from "../middleware/authMiddleware.js";
import { adminArea } from "../middleware/access.js";
import { listUsers, inviteUser, updateUser, resetUserPassword } from "../controllers/userController.js";

// User management (the Users page). Administrators only, reads included: the list shows every staff email.
const router = express.Router();

router.get("/", auth, adminArea, listUsers);
router.post("/", auth, adminArea, inviteUser);
router.put("/:id", auth, adminArea, updateUser);
router.post("/:id/reset-password", auth, adminArea, resetUserPassword);

export default router;
