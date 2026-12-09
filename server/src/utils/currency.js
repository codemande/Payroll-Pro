// Currencies (ISO 4217): how many decimals each one has, and how amounts are written.
// The decimals come from the JavaScript runtime's own currency data (Intl), so JPY has 0, USD and NGN have 2, KWD has 3, ...
// There is no exchange-rate service anywhere: rates are typed in by an administrator (see models/ExchangeRate.model.js).

export const DEFAULT_CURRENCY = "USD"; // what the app used before companies existed; migration 012 gives Company 1 this
export const DEFAULT_LOCALE = "en-US";

let known;
export const supportedCurrencies = () => (known ??= new Set(Intl.supportedValuesOf("currency")));
export const isCurrencyCode = (code) => typeof code === "string" && /^[A-Z]{3}$/.test(code) && supportedCurrencies().has(code);

export const isLocale = (locale) => {
  try {
    return typeof locale === "string" && locale.length <= 35 && Intl.NumberFormat.supportedLocalesOf([locale]).length > 0;
  } catch {
    return false;
  }
};

const formatters = new Map();
const formatter = (currency, locale, display = "symbol") => {
  const key = `${locale}|${currency}|${display}`;
  if (!formatters.has(key)) formatters.set(key, new Intl.NumberFormat(isLocale(locale) ? locale : DEFAULT_LOCALE, { style: "currency", currency, currencyDisplay: display }));
  return formatters.get(key);
};

// Number of digits after the decimal point for the currency (0 for JPY, 2 for USD, 3 for KWD).
export const currencyDecimals = (currency = DEFAULT_CURRENCY) => {
  try {
    return formatter(currency, DEFAULT_LOCALE).resolvedOptions().maximumFractionDigits;
  } catch {
    return 2;
  }
};

// "$1,234.50", "₦1,234.50", "¥1,235", "1.234,50 €" (by the locale). Used by emails, the audit log and CSV-free text.
export const formatMoney = (amount, currency = DEFAULT_CURRENCY, locale = DEFAULT_LOCALE) => {
  const n = Number(amount ?? 0);
  return formatter(currency, locale).format(Number.isFinite(n) ? n : 0);
};

// The PDF writer only has the Latin-1 alphabet, so a symbol like the naira sign cannot be drawn. For the PDF an amount is
// written with the symbol when Latin-1 has it ($, £, ¥, €) and otherwise with the three-letter code: "NGN 1,234.50".
export const formatMoneyPdf = (amount, currency = DEFAULT_CURRENCY, locale = DEFAULT_LOCALE) => {
  const n = Number(amount ?? 0);
  const value = Number.isFinite(n) ? n : 0;
  const text = formatter(currency, locale).format(value).replace(/[  ]/g, " ");
  return /^[\x20-\x7e\xa0-\xff]*$/.test(text) && !text.includes("€") ? text : formatter(currency, "en-US", "code").format(value).replace(/[  ]/g, " ");
};

// Rounds an amount to the currency's decimals
export const roundMoney = (amount, currency = DEFAULT_CURRENCY) => {
  const d = currencyDecimals(currency);
  const f = 10 ** d;
  return Math.round(Number(amount ?? 0) * f) / f;
};
