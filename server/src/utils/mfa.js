// Checking a second factor (authenticator code or backup code) with the lockout rules in one place.
import TwoFactor from "../models/TwoFactor.model.js";
import { decryptSecret, hashBackupCode } from "./secretBox.js";
import { verifyTotp } from "./totp.js";
import { looksLikeBackupCode, normalizeBackupCode } from "./backupCodes.js";

export const MAX_FAILED_CODES = 5; // wrong codes in a row before the account's 2FA is locked
export const LOCK_MS = 15 * 60 * 1000;

export const lockedSeconds = (mfa) => {
  const until = mfa?.lockedUntil ? new Date(mfa.lockedUntil).getTime() : 0;
  return until > Date.now() ? Math.ceil((until - Date.now()) / 1000) : 0;
};

export const lockedReply = (res, seconds) =>
  res.set("Retry-After", String(seconds)).status(429).json({
    message: `Too many incorrect codes. Two-factor sign-in is locked for ${Math.ceil(seconds / 60)} minute${seconds > 90 ? "s" : ""}. Try again later.`,
    code: "MFA_LOCKED",
    retryAfterSeconds: seconds,
  });

// Result: { ok: true, method, backupCodesLeft } | { ok: false, locked: seconds } | { ok: false }
// Pass allowBackup=false where only a live authenticator code makes sense (confirming setup).
export const checkSecondFactor = async (mfa, input, { allowBackup = true } = {}) => {
  const locked = lockedSeconds(mfa);
  if (locked) return { ok: false, locked };

  const secret = decryptSecret(mfa.secretEnc);
  const step = verifyTotp(secret, input, { afterStep: mfa.lastStep });
  if (step !== null) {
    await TwoFactor.update(mfa.userId, { lastStep: step, failedAttempts: 0, lockedUntil: null });
    return { ok: true, method: "authenticator app", backupCodesLeft: mfa.backupHashes.length };
  }

  if (allowBackup && looksLikeBackupCode(input)) {
    const hash = hashBackupCode(normalizeBackupCode(input));
    if (mfa.backupHashes.includes(hash)) {
      const rest = mfa.backupHashes.filter((h) => h !== hash);
      await TwoFactor.update(mfa.userId, { backupHashes: rest, failedAttempts: 0, lockedUntil: null });
      return { ok: true, method: "backup code", backupCodesLeft: rest.length };
    }
  }

  const failed = (mfa.failedAttempts ?? 0) + 1;
  if (failed >= MAX_FAILED_CODES) {
    await TwoFactor.update(mfa.userId, { failedAttempts: 0, lockedUntil: new Date(Date.now() + LOCK_MS).toISOString() });
    return { ok: false, locked: Math.ceil(LOCK_MS / 1000), justLocked: true };
  }
  await TwoFactor.update(mfa.userId, { failedAttempts: failed });
  return { ok: false };
};
