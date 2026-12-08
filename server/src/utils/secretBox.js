// Encrypts small secrets (the 2FA authenticator secrets) before they are stored, so a leaked database dump alone cannot
// be used to generate sign-in codes. AES-256-GCM, a fresh random IV per value, output "v1.iv.tag.ciphertext" (base64url).
//
// The key comes from MFA_ENCRYPTION_KEY (64 hex characters or 44 base64 characters = 32 random bytes). If it is not set
// a key is derived from JWT_SECRET instead, so 2FA works out of the box; set a separate key in production so that
// rotating the login-cookie secret does not make every stored 2FA secret unreadable.
import crypto from "node:crypto";

let warned = false;
const keyFor = (purpose) => {
  const raw = (process.env.MFA_ENCRYPTION_KEY || "").trim();
  if (raw) {
    const key = /^[0-9a-f]{64}$/i.test(raw) ? Buffer.from(raw, "hex") : Buffer.from(raw, "base64");
    if (key.length !== 32) throw new Error("MFA_ENCRYPTION_KEY must be 32 random bytes: 64 hex characters or 44 base64 characters.");
    return crypto.hkdfSync("sha256", key, "payroll-pro", purpose, 32);
  }
  if (!process.env.JWT_SECRET) throw new Error("JWT_SECRET is not set");
  if (!warned && process.env.NODE_ENV !== "test") {
    warned = true;
    console.warn("MFA_ENCRYPTION_KEY is not set: deriving the 2FA encryption key from JWT_SECRET. Set MFA_ENCRYPTION_KEY (see .env.example).");
  }
  return crypto.hkdfSync("sha256", process.env.JWT_SECRET, "payroll-pro", purpose, 32);
};
const asBuffer = (k) => Buffer.from(k);

export const encryptSecret = (plain) => {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", asBuffer(keyFor("mfa-secret")), iv);
  const ct = Buffer.concat([cipher.update(String(plain), "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), ct.toString("base64url")].join(".");
};

export const decryptSecret = (stored) => {
  const [v, iv, tag, ct] = String(stored).split(".");
  if (v !== "v1" || !iv || !tag || !ct) throw new Error("Unreadable 2FA secret");
  const decipher = crypto.createDecipheriv("aes-256-gcm", asBuffer(keyFor("mfa-secret")), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(ct, "base64url")), decipher.final()]).toString("utf8");
};

// Keyed hash for backup codes: stolen hashes cannot be brute-forced offline without the key.
export const hashBackupCode = (code) =>
  crypto.createHmac("sha256", asBuffer(keyFor("mfa-backup"))).update(String(code)).digest("hex");
