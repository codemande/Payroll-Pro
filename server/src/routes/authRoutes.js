import express from "express";
import { register, login, demoLogin, demoEmployeeLogin, getMe, logout } from "../controllers/authController.js";
import authMiddleware from "../middleware/authMiddleware.js";
import adminMiddleware from "../middleware/adminMiddleware.js";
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
  authMiddleware(req, res, (err) => (err ? next(err) : adminMiddleware(req, res, next)));
};

router.post("/register", bootstrapOrAdmin, register);
router.post("/login", login);
router.post("/demo", demoLogin);
router.post("/demo-employee", demoEmployeeLogin);
router.get("/me", authMiddleware, getMe);
router.post("/logout", logout);

export default router;
