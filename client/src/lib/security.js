// Small pure helpers for sign-in security (no React), so they can be unit tested.

// "9 minutes", "45 seconds"
export const waitText = (seconds) => {
  const s = Math.max(1, Math.ceil(Number(seconds) || 1));
  if (s <= 90) return `${s} second${s === 1 ? "" : "s"}`;
  const m = Math.ceil(s / 60);
  return `${m} minute${m === 1 ? "" : "s"}`;
};

// The server answers 429 { code: "RATE_LIMITED" | "MFA_LOCKED", message, retryAfterSeconds }
export const isRateLimited = (err) => err?.response?.status === 429;

export const rateLimitMessage = (err) => {
  const data = err?.response?.data;
  if (data?.message) return data.message;
  const wait = Number(err?.response?.headers?.["retry-after"]);
  return `Too many requests. Please wait ${waitText(wait || 60)} and try again.`;
};

// What a person may type for the second step: the 6-digit app code (spaces allowed) or a backup code like K7M2P-9QXRD.
export const normalizeCode = (input) => String(input ?? "").trim();
export const looksLikeAppCode = (input) => /^\d{6}$/.test(normalizeCode(input).replace(/\s/g, ""));
export const looksLikeBackupCode = (input) => normalizeCode(input).replace(/[^A-Za-z0-9]/g, "").length === 10;

// "" means fine.
export const validateCode = (input, { allowBackup = true } = {}) => {
  const v = normalizeCode(input);
  if (!v) return allowBackup ? "Enter the 6-digit code from your authenticator app, or a backup code" : "Enter the 6-digit code from your authenticator app";
  if (looksLikeAppCode(v)) return "";
  if (allowBackup && looksLikeBackupCode(v)) return "";
  return allowBackup ? "Enter the 6-digit code, or a backup code like K7M2P-9QXRD" : "The code has 6 digits";
};

// Plain-text file the user can save: one code per line with a short header.
export const backupCodesText = (codes, { email, date = new Date() } = {}) =>
  [
    "Payroll Pro backup codes",
    email ? `Account: ${email}` : null,
    `Made on: ${date.toISOString().slice(0, 10)}`,
    "",
    "Each code works once. Keep them somewhere safe (a password manager, or printed).",
    "",
    ...codes,
    "",
  ]
    .filter((line) => line !== null)
    .join("\n");
