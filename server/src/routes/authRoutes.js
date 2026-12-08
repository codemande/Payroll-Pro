import express from "express";
import { register, login, demoLogin, demoEmployeeLogin, getMe, logout, changeOwnPassword } from "../controllers/authController.js";
import authMiddleware from "../middleware/authMiddleware.js";
import { adminOnly } from "../middleware/access.js";
import User from "../models/User.model.js";

const router = express.Router();

// Registration is open only to bootstrap the very first (admin) account.
// Once any user exists, only a logged-in admin can create more users.
const bootstrapOrAdmin = async (req, res, next) => {
  try {
    if (!(await User.hasAny())) return next();
  } catch (error) {
    return res.status(500).json({ message: "Server error" });
  }
  authMiddleware(req, res, (err) => (err ? next(err) : adminOnly(req, res, next)));
};

router.post("/register", bootstrapOrAdmin, register);
router.post("/login", login);
router.post("/demo", demoLogin);
router.post("/demo-employee", demoEmployeeLogin);
router.get("/me", authMiddleware, getMe);
router.post("/logout", logout);
// Staff (admin / hr) change their own password here, which is also the way out of a temporary password.
router.post("/password", authMiddleware, changeOwnPassword);

export default router;
