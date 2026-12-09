// Money for the browser: ONE place that knows about currencies. Each company has a base currency (ISO 4217) and a
// locale; amounts are formatted with Intl (right symbol, decimals and separators: JPY has none, NGN/USD two).
// The "active company" is remembered here (and its id in localStorage) so the API client can send X-Company-Id and
// the pure formatters in lib/chartFormat.js can use the company's currency without every call passing it.

const KEY = "payrollpro.company";
export const DEFAULT_CURRENCY = "USD";
export const DEFAULT_LOCALE = "en-US";

let active = { id: null, name: null, currency: DEFAULT_CURRENCY, locale: DEFAULT_LOCALE };

const storage = () => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null; // storage blocked (private mode): the choice just is not remembered
  }
};

export const getStoredCompanyId = () => storage()?.getItem(KEY) || null;
export const setStoredCompanyId = (id) => {
  const s = storage();
  if (!s) return;
  try {
    if (id) s.setItem(KEY, id);
    else s.removeItem(KEY);
  } catch {
    /* ignore */
  }
};

export const getActiveCompany = () => active;
export const setActiveCompany = (company) => {
  active = company
    ? { id: company.id ?? null, name: company.name ?? null, currency: company.currency || DEFAULT_CURRENCY, locale: company.locale || DEFAULT_LOCALE }
    : { id: null, name: null, currency: DEFAULT_CURRENCY, locale: DEFAULT_LOCALE };
};

// Valid locale? Falls back to the default instead of throwing on a bad value.
const safeLocale = (locale) => {
  try {
    return Intl.getCanonicalLocales(locale || DEFAULT_LOCALE)[0];
  } catch {
    return DEFAULT_LOCALE;
  }
};

export const currencyDecimals = (currency = DEFAULT_CURRENCY) => {
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits;
  } catch {
    return 2;
  }
};

// Which currency/locale to use: an explicit currency (a locked run's own) keeps the company's locale when it is the
// company's own currency, otherwise the browser's default locale.
const resolve = (currency, locale) => {
  const cur = String((typeof currency === "string" && currency) || active.currency || DEFAULT_CURRENCY).toUpperCase();
  const loc = locale || (cur === active.currency ? active.locale : undefined);
  return { currency: cur, locale: loc ? safeLocale(loc) : undefined };
};

// digits: how many decimals to ALWAYS show (0 = only when there are some), capped by what the currency has.
export const formatMoney = (amount, { digits = 2, currency, locale } = {}) => {
  const r = resolve(currency, locale);
  const dec = currencyDecimals(r.currency);
  const n = Number(amount);
  return new Intl.NumberFormat(r.locale, {
    style: "currency",
    currency: r.currency,
    minimumFractionDigits: Math.min(digits, dec),
    maximumFractionDigits: dec,
  }).format(Number.isFinite(n) ? n : 0);
};

// Short money for chart axes: $12K, ₦1.4M
export const formatCompactMoney = (amount, { currency, locale } = {}) => {
  const r = resolve(currency, locale);
  return new Intl.NumberFormat(r.locale, { style: "currency", currency: r.currency, notation: "compact", minimumFractionDigits: 0, maximumFractionDigits: 1 }).format(Number(amount) || 0);
};

// The symbol alone ("$", "₦", "¥"), for form labels such as "Monthly salary (₦)"
export const currencySymbol = (currency, locale) => {
  const r = resolve(currency, locale);
  const part = new Intl.NumberFormat(r.locale, { style: "currency", currency: r.currency }).formatToParts(0).find((p) => p.type === "currency");
  return part?.value ?? r.currency;
};

// For PDFs: jsPDF's built-in fonts only draw Latin-1 characters, so a symbol such as ₦ or ¥ would turn into garbage.
// When the symbol is not Latin-1 the 3-letter code is printed instead ("NGN 1,234.50").
export const formatMoneyPdf = (amount, { currency, locale } = {}) => {
  const r = resolve(currency, locale);
  const dec = currencyDecimals(r.currency);
  const fmt = new Intl.NumberFormat(r.locale, { style: "currency", currency: r.currency, minimumFractionDigits: dec, maximumFractionDigits: dec });
  const parts = fmt.formatToParts(Number(amount) || 0);
  const symbol = parts.find((p) => p.type === "currency")?.value ?? "";
  const latin1 = [...symbol].every((ch) => ch.charCodeAt(0) < 256);
  const text = latin1
    ? parts.map((p) => p.value).join("")
    : `${r.currency} ${parts.filter((p) => p.type !== "currency").map((p) => p.value).join("").trim()}`;
  return text.replace(/[\u00a0\u202f]/g, " ");
};

// <input type="number" step> for a money field: 1 for JPY, 0.01 for USD, 0.001 for KWD
export const moneyStep = (currency) => {
  const dec = currencyDecimals(resolve(currency).currency);
  return dec === 0 ? "1" : `0.${"0".repeat(dec - 1)}1`;
};

// Parses an exchange rate typed by a person ("0.0067", "10,3" is refused: dots only, to avoid mixing up thousands and decimals)
export const parseRate = (text) => {
  const s = String(text ?? "").trim();
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return n > 0 && n <= 1e12 ? n : null;
};

// Company currency choices for the form (code + decimals are checked by the server)
export const COMMON_CURRENCIES = ["USD", "EUR", "GBP", "NGN", "GHS", "KES", "ZAR", "JPY", "CNY", "INR", "CAD", "AUD", "AED"];
