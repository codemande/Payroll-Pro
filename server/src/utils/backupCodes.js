import crypto from "node:crypto";
import { hashBackupCode } from "./secretBox.js";

// 10 one-time codes like "K7M2P-9QXRD" (letters and digits without look-alikes, 50 bits each).
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const BACKUP_CODE_COUNT = 10;

export const generateBackupCodes = (count = BACKUP_CODE_COUNT) =>
  Array.from({ length: count }, () => {
    const c = Array.from({ length: 10 }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]);
    return `${c.slice(0, 5).join("")}-${c.slice(5).join("")}`;
  });

export const normalizeBackupCode = (input) => String(input ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
export const looksLikeBackupCode = (input) => normalizeBackupCode(input).length === 10;
export const hashCodes = (codes) => codes.map((c) => hashBackupCode(normalizeBackupCode(c)));
