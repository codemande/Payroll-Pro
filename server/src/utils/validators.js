import { currentCompany } from "../config/companyContext.js";

const currentDecimals = () => currentCompany()?.decimals ?? 2;

// Small hand-written request validator (no dependency). Every failure becomes a readable message
// that the client shows as-is in a toast.

const DATE_RE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})?)?$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NUMBER_RE = /^-?\d+(\.\d+)?$/;

export const MONEY_MAX = 999999999999.99; // numeric(14,2)

const isEmpty = (v) => v === undefined || v === null || (typeof v === "string" && v.trim() === "");
const decimalPlaces = (n) => (String(n).split(".")[1] || "").length;

// Each rule: { type, label, required?, nullable? (empty clears the value), min?, max?, maxDecimals?, integer?, email?, oneOf?, dateOnly? }
// Returns { value: {...cleaned} } or { error: "message" }. partial = update: only validate fields that are present.
export const validate = (body, rules, { partial = false } = {}) => {
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    return { error: "Request body must be a JSON object" };
  }

  const value = {};

  for (const [field, rule] of Object.entries(rules)) {
    const label = rule.label || field;
    const raw = body[field];

    if (raw === undefined && partial) continue;

    if (isEmpty(raw)) {
      if (rule.required) return { error: `${label} is required` };
      if (raw !== undefined && rule.nullable) value[field] = null; // explicit empty -> clear; otherwise ignored
      continue;
    }

    switch (rule.type) {
      case "string": {
        if (typeof raw !== "string") return { error: `${label} must be text` };
        const s = rule.noTrim ? raw : raw.trim();
        if (rule.min && s.length < rule.min) return { error: `${label} must be at least ${rule.min} characters` };
        if (rule.max && s.length > rule.max) return { error: `${label} must be at most ${rule.max} characters` };
        if (rule.email && !EMAIL_RE.test(s)) return { error: `${label} is not a valid email address` };
        if (rule.oneOf && !rule.oneOf.includes(s)) return { error: `${label} must be one of: ${rule.oneOf.join(", ")}` };
        value[field] = s;
        break;
      }
      case "number": {
        let n = raw;
        if (typeof raw === "string") {
          if (!NUMBER_RE.test(raw.trim())) return { error: `${label} must be a number` };
          n = Number(raw.trim());
        }
        if (typeof n !== "number" || !Number.isFinite(n)) return { error: `${label} must be a number` };
        if (rule.min !== undefined && n < rule.min) return { error: `${label} must be ${rule.min} or more` };
        if (rule.max !== undefined && n > rule.max) return { error: `${label} must be ${rule.max} or less` };
        if (rule.integer && !Number.isInteger(n)) return { error: `${label} must be a whole number` };
        // currency amounts allow as many decimals as the company's currency has (JPY 0, USD 2, KWD 3)
        const maxDecimals = rule.currency ? currentDecimals() : rule.maxDecimals;
        if (maxDecimals !== undefined && decimalPlaces(n) > maxDecimals) {
          return { error: maxDecimals === 0 ? `${label} must be a whole number (this company's currency has no decimals)` : `${label} can have at most ${maxDecimals} decimal places` };
        }
        value[field] = n;
        break;
      }
      case "boolean": {
        if (typeof raw !== "boolean") return { error: `${label} must be true or false` };
        value[field] = raw;
        break;
      }
      case "date": {
        if (typeof raw !== "string" || !DATE_RE.test(raw.trim())) {
          return { error: `${label} must be a valid date (YYYY-MM-DD)` };
        }
        if (rule.dateOnly && raw.trim().length !== 10) return { error: `${label} must be a date (YYYY-MM-DD)` };
        const d = new Date(raw.trim());
        if (Number.isNaN(d.getTime()) || d.getUTCFullYear() < 1900 || d.getUTCFullYear() > 2100) {
          return { error: `${label} is not a valid date` };
        }
        // catches things like 2026-02-31 that JS silently rolls over
        if (raw.trim().length === 10 && d.toISOString().slice(0, 10) !== raw.trim()) {
          return { error: `${label} is not a valid date` };
        }
        value[field] = raw.trim();
        break;
      }
      case "uuid": {
        if (typeof raw !== "string" || !UUID_RE.test(raw)) return { error: `${label} is not valid` };
        value[field] = raw;
        break;
      }
      default:
        throw new Error(`Unknown rule type: ${rule.type}`);
    }
  }

  return { value };
};
