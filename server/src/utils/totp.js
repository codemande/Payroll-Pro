// Time-based one-time passwords (RFC 6238) with only node:crypto: HMAC-SHA1, 6 digits, 30 second steps, the format every
// authenticator app (Google Authenticator, Microsoft Authenticator, Authy, 1Password, Bitwarden...) understands.
import crypto from "node:crypto";

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export const STEP_SECONDS = 30;
export const DIGITS = 6;

export const base32Encode = (buf) => {
  let bits = 0, value = 0, out = "";
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
};

export const base32Decode = (text) => {
  const clean = String(text).toUpperCase().replace(/[\s=-]/g, "");
  let bits = 0, value = 0;
  const out = [];
  for (const ch of clean) {
    const idx = B32.indexOf(ch);
    if (idx === -1) throw new Error("Invalid base32 character");
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
};

// 160-bit random secret (the size RFC 4226 recommends), as base32 text
export const generateSecret = () => base32Encode(crypto.randomBytes(20));

export const hotp = (secret, counter, digits = DIGITS) => {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac("sha1", base32Decode(secret)).update(msg).digest();
  const offset = h[h.length - 1] & 15;
  const bin = ((h[offset] & 0x7f) << 24) | (h[offset + 1] << 16) | (h[offset + 2] << 8) | h[offset + 3];
  return String(bin % 10 ** digits).padStart(digits, "0");
};

export const stepAt = (ms = Date.now()) => Math.floor(ms / 1000 / STEP_SECONDS);

const safeEqual = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

// Returns the matching time step, or null. Accepts one step either side (clock drift) and, with afterStep, refuses
// any step already used so a code that was typed once cannot be replayed.
export const verifyTotp = (secret, code, { now = Date.now(), window = 1, afterStep = -1 } = {}) => {
  const clean = String(code ?? "").replace(/\s/g, "");
  if (!/^\d{6}$/.test(clean)) return null;
  const current = stepAt(now);
  let found = null;
  for (let s = current - window; s <= current + window; s++) {
    if (s > afterStep && safeEqual(hotp(secret, s), clean) && found === null) found = s; // keep looping: constant work
  }
  return found;
};

export const otpauthUrl = ({ secret, account, issuer = "Payroll Pro" }) =>
  `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(account)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=${DIGITS}&period=${STEP_SECONDS}`;

// "ABCD EFGH IJKL ..." for showing the secret to people who type it in by hand
export const groupSecret = (secret) => secret.match(/.{1,4}/g).join(" ");
