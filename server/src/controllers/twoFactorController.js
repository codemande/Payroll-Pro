// Two-factor sign-in with an authenticator app (TOTP), managed by the signed-in user from the Security page.
//
//   GET  /api/auth/2fa                  status
//   POST /api/auth/2fa/setup            { currentPassword }  -> secret + QR (not active yet)
//   POST /api/auth/2fa/enable           { code }             -> turns it on, returns the one-time backup codes
//   POST /api/auth/2fa/disable          { currentPassword, code }
//   POST /api/auth/2fa/backup-codes     { currentPassword, code } -> a fresh set of backup codes
//
// The secret is stored encrypted, shown only while setting up, and never returned again. Secrets, codes and passwords
// are never logged or written to the audit log. Staff logins (admin / hr / the real viewer role) can use it; the public
// demo account cannot (demo sign-ins skip it by design).
import bcrypt from "bcryptjs";
import QRCode from "qrcode";
import User from "../models/User.model.js";
import Role from "../models/Role.model.js";
import StaffAccount from "../models/StaffAccount.model.js";
import TwoFactor, { missingTable } from "../models/TwoFactor.model.js";
import { STAFF_ROLES } from "../utils/permissions.js";
import { recordAudit } from "../utils/audit.js";
import { generateSecret, otpauthUrl, groupSecret, verifyTotp } from "../utils/totp.js";
import { encryptSecret, decryptSecret } from "../utils/secretBox.js";
import { generateBackupCodes, hashCodes, BACKUP_CODE_COUNT } from "../utils/backupCodes.js";
import { checkSecondFactor, lockedReply, lockedSeconds } from "../utils/mfa.js";
import { DEMO_EMAIL } from "./authController.js";
import { DEMO_READ_ONLY_MESSAGE } from "../middleware/access.js";

const noStore = (res) => res.set("Cache-Control", "no-store");
const migrationHint = (error) =>
  missingTable(error) ? "The database is not ready for two-factor sign-in yet. Run server/supabase/migrations/010_security.sql in the Supabase SQL editor, then try again." : null;

// Who may use these routes: an active staff login that is not the public demo and has chosen its own password.
export const staffSecurityAccess = async (req, res, next) => {
  try {
    const { role, active, mustChangePassword } = await Role.accessOf(req.user.id);
    if (!STAFF_ROLES.includes(role)) return res.status(403).json({ message: "Two-factor sign-in is available for staff logins.", code: "NOT_STAFF" });
    if (!active) return res.status(403).json({ message: "This login has been deactivated. Please contact your administrator.", code: "ACCOUNT_DISABLED" });
    if (mustChangePassword) return res.status(403).json({ message: "Please choose a new password before continuing.", code: "PASSWORD_CHANGE_REQUIRED" });
    const user = await User.findById(req.user.id);
    if (!user) return res.status(401).json({ message: "User no longer exists" });
    if (user.email === DEMO_EMAIL) return res.status(403).json({ message: DEMO_READ_ONLY_MESSAGE, code: "DEMO_READ_ONLY" });
    req.account = user;
    next();
  } catch (error) {
    console.error("Security access check failed:", error?.message || error);
    res.status(500).json({ message: "Server error" });
  }
};

const passwordOk = async (req, res) => {
  const pw = req.body?.currentPassword;
  if (typeof pw !== "string" || !pw || pw.length > 72) {
    res.status(400).json({ message: "Enter your current password." });
    return false;
  }
  if (!(await bcrypt.compare(pw, req.account.passwordHash))) {
    res.status(400).json({ message: "Your current password is not correct." });
    return false;
  }
  return true;
};

// GET /api/auth/2fa
export const status = async (req, res) => {
  try {
    const mfa = await TwoFactor.findByUser(req.user.id);
    noStore(res).json({
      enabled: Boolean(mfa?.enabled),
      enabledAt: mfa?.enabled ? mfa.enabledAt : null,
      backupCodesLeft: mfa?.enabled ? mfa.backupHashes.length : 0,
      setupPending: Boolean(mfa && !mfa.enabled),
    });
  } catch (error) {
    console.error("2FA status error:", error?.message || error);
    res.status(500).json({ message: "Failed to load two-factor settings" });
  }
};

// POST /api/auth/2fa/setup { currentPassword }
export const setup = async (req, res) => {
  try {
    if (!(await passwordOk(req, res))) return;
    if ((await TwoFactor.findByUser(req.user.id))?.enabled) {
      return res.status(409).json({ message: "Two-factor sign-in is already on. Turn it off first to set it up again.", code: "ALREADY_ENABLED" });
    }
    const secret = generateSecret();
    await TwoFactor.savePending(req.user.id, encryptSecret(secret));
    const uri = otpauthUrl({ secret, account: req.account.email });
    noStore(res).json({
      secret: groupSecret(secret),
      otpauthUrl: uri,
      qrDataUrl: await QRCode.toDataURL(uri, { margin: 1, width: 224, errorCorrectionLevel: "M" }),
    });
  } catch (error) {
    const hint = migrationHint(error);
    if (hint) return res.status(409).json({ message: hint, code: "MIGRATION_REQUIRED" });
    console.error("2FA setup error:", error?.message || error);
    res.status(500).json({ message: "Failed to start two-factor setup" });
  }
};

// POST /api/auth/2fa/enable { code }
export const enable = async (req, res) => {
  try {
    const mfa = await TwoFactor.findByUser(req.user.id);
    if (!mfa) return res.status(409).json({ message: "Start the setup first to get a QR code.", code: "NO_SETUP" });
    if (mfa.enabled) return res.status(409).json({ message: "Two-factor sign-in is already on.", code: "ALREADY_ENABLED" });
    const locked = lockedSeconds(mfa);
    if (locked) return lockedReply(res, locked);

    const step = verifyTotp(decryptSecret(mfa.secretEnc), req.body?.code);
    if (step === null) {
      const result = await checkSecondFactor(mfa, "invalid", { allowBackup: false }); // counts the failure
      if (result.locked) return lockedReply(res, result.locked);
      return res.status(400).json({ message: "That code is not correct. Check the code in your authenticator app and try again.", code: "MFA_INVALID" });
    }

    const codes = generateBackupCodes();
    await TwoFactor.activate(req.user.id, { lastStep: step, backupHashes: hashCodes(codes) });
    await recordAudit(req, { action: "auth.2fa_enable", entityType: "user", entityId: req.user.id, entityLabel: req.account.email, summary: `${req.account.email} turned on two-factor sign-in` });
    noStore(res).json({ enabled: true, backupCodes: codes });
  } catch (error) {
    console.error("2FA enable error:", error?.message || error);
    res.status(500).json({ message: "Failed to turn on two-factor sign-in" });
  }
};

// Shared by disable and backup-code regeneration: needs the password AND a current code (or backup code).
const confirmStrongly = async (req, res) => {
  if (!(await passwordOk(req, res))) return null;
  const mfa = await TwoFactor.findByUser(req.user.id);
  if (!mfa?.enabled) {
    res.status(409).json({ message: "Two-factor sign-in is not turned on.", code: "NOT_ENABLED" });
    return null;
  }
  const code = req.body?.code;
  if (typeof code !== "string" || !code.trim() || code.length > 32) {
    res.status(400).json({ message: "Enter a code from your authenticator app." });
    return null;
  }
  const result = await checkSecondFactor(mfa, code);
  if (!result.ok) {
    if (result.locked) lockedReply(res, result.locked);
    else res.status(400).json({ message: "That code is not correct. Check the code in your authenticator app and try again.", code: "MFA_INVALID" });
    return null;
  }
  return result;
};

// POST /api/auth/2fa/disable { currentPassword, code }
export const disable = async (req, res) => {
  try {
    if (!(await confirmStrongly(req, res))) return;
    await TwoFactor.remove(req.user.id);
    await recordAudit(req, { action: "auth.2fa_disable", entityType: "user", entityId: req.user.id, entityLabel: req.account.email, summary: `${req.account.email} turned off two-factor sign-in` });
    noStore(res).json({ enabled: false });
  } catch (error) {
    console.error("2FA disable error:", error?.message || error);
    res.status(500).json({ message: "Failed to turn off two-factor sign-in" });
  }
};

// POST /api/auth/2fa/backup-codes { currentPassword, code } -> new codes; the old ones stop working
export const regenerateBackupCodes = async (req, res) => {
  try {
    if (!(await confirmStrongly(req, res))) return;
    const codes = generateBackupCodes();
    await TwoFactor.update(req.user.id, { backupHashes: hashCodes(codes) });
    await recordAudit(req, { action: "auth.2fa_backup_regenerate", entityType: "user", entityId: req.user.id, entityLabel: req.account.email, summary: `${req.account.email} made a new set of ${BACKUP_CODE_COUNT} backup codes` });
    noStore(res).json({ backupCodes: codes });
  } catch (error) {
    console.error("2FA backup codes error:", error?.message || error);
    res.status(500).json({ message: "Failed to make new backup codes" });
  }
};
