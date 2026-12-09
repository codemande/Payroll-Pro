// Pure helpers for the Companies page (no React), so they can be unit tested.
import { parseRate } from "./currency.js";

// A sensible number format for a currency: filled in when the person picks a currency and has not typed their own
const LOCALE_FOR = { USD: "en-US", NGN: "en-NG", EUR: "de-DE", GBP: "en-GB", JPY: "ja-JP", GHS: "en-GH", KES: "en-KE", ZAR: "en-ZA", INR: "en-IN", CNY: "zh-CN", CAD: "en-CA", AUD: "en-AU", AED: "en-AE" };
const KNOWN_LOCALES = new Set(Object.values(LOCALE_FOR));
export const suggestLocale = (currency, current) => {
  const suggestion = LOCALE_FOR[String(currency).toUpperCase()];
  // keep what was typed by hand; only replace an earlier suggestion (or an empty box)
  if (suggestion && (!current || KNOWN_LOCALES.has(current))) return suggestion;
  return current || "en-US";
};

const validLocale = (locale) => {
  try {
    return Intl.getCanonicalLocales(locale).length === 1;
  } catch {
    return false;
  }
};

// "" means fine. The server checks the same things (and that the currency really exists).
export const validateCompany = ({ name = "", currency = "", locale = "" } = {}, { creating = false } = {}) => {
  if (!name.trim()) return "Enter the company name";
  if (name.trim().length > 100) return "Company name must be at most 100 characters";
  if (creating || currency !== "") {
    if (!/^[A-Za-z]{3}$/.test(currency.trim())) return "Currency must be a 3-letter code such as USD, NGN, EUR or JPY";
  }
  if (!locale.trim() || !validLocale(locale.trim())) return "Number format must look like en-US, en-NG, de-DE or ja-JP";
  return "";
};

// The rows being edited -> what PUT /companies/:id/exchange-rates takes
export const ratesToPayload = (rows) => rows.map((r) => ({ currency: r.currency.trim().toUpperCase(), rate: parseRate(r.rate) }));
