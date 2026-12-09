import express from "express";
import { register, login, verifyTwoFactorLogin, demoLogin, demoEmployeeLogin, getMe, logout, changeOwnPassword } from "../controllers/authController.js";
import { staffSecurityAccess, status as twoFactorStatus, setup as twoFactorSetup, enable as twoFactorEnable, disable as twoFactorDisable, regenerateBackupCodes } from "../controllers/twoFactorController.js";
import { loginLimiter, loginAccountLimiter, demoLimiter, registerLimiter, passwordLimiter, mfaVerifyLimiter, mfaManageLimiter } from "../utils/rateLimit.js";
import authMiddleware from "../middleware/authMiddleware.js";
import companyContext from "../middleware/company.js";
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
  authMiddleware(req, res, (err) => (err ? next(err) : companyContext(req, res, (err2) => (err2 ? next(err2) : adminOnly(req, res, next)))));
};

router.post("/register", registerLimiter, bootstrapOrAdmin, register);
router.post("/login", loginLimiter, loginAccountLimiter, login);
router.post("/2fa/verify", mfaVerifyLimiter, verifyTwoFactorLogin); // second step of a two-factor sign-in
router.post("/demo", demoLimiter, demoLogin);
router.post("/demo-employee", demoLimiter, demoEmployeeLogin);
router.get("/me", authMiddleware, getMe);
router.post("/logout", logout);
// Staff (admin / hr) change their own password here, which is also the way out of a temporary password.
router.post("/password", authMiddleware, passwordLimiter, changeOwnPassword);

// Two-factor sign-in (authenticator app), managed by the signed-in user
router.get("/2fa", authMiddleware, staffSecurityAccess, twoFactorStatus);
router.post("/2fa/setup", authMiddleware, mfaManageLimiter, staffSecurityAccess, twoFactorSetup);
router.post("/2fa/enable", authMiddleware, mfaManageLimiter, staffSecurityAccess, twoFactorEnable);
router.post("/2fa/disable", authMiddleware, mfaManageLimiter, staffSecurityAccess, twoFactorDisable);
router.post("/2fa/backup-codes", authMiddleware, mfaManageLimiter, staffSecurityAccess, regenerateBackupCodes);

export default router;
