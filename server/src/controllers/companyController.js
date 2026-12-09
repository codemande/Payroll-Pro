// Companies: the ones the signed-in login belongs to, creating a company, editing its settings (name, country,
// currency, locale), the administrator's exchange rates, and the overview across all of the login's companies.
//
// Which company a request is about is decided in middleware/company.js (X-Company-Id header, or the :id in these URLs,
// both checked against the login's memberships). Nothing here trusts an id without that check.
import Company from "../models/Company.model.js";
import ExchangeRate from "../models/ExchangeRate.model.js";
import Role from "../models/Role.model.js";
import Employee from "../models/Employee.model.js";
import PayrollRun from "../models/PayrollRun.model.js";
import LeaveType from "../models/LeaveType.model.js";
import User from "../models/User.model.js";
import { runWithCompany } from "../config/companyContext.js";
import { sendDbError } from "../utils/httpErrors.js";
import { recordAudit } from "../utils/audit.js";
import { validate } from "../utils/validators.js";
import { isCurrencyCode, isLocale, currencyDecimals, supportedCurrencies, DEFAULT_LOCALE } from "../utils/currency.js";
import { STAFF_ROLES, permissionsFor } from "../utils/permissions.js";
import { DEMO_READ_ONLY_MESSAGE } from "../middleware/access.js";

const companySchema = {
  name: { type: "string", label: "Company name", required: true, max: 100 },
  legalName: { type: "string", label: "Legal name", max: 150, nullable: true },
  country: { type: "string", label: "Country", max: 100, nullable: true },
  address: { type: "string", label: "Address", max: 300, nullable: true },
  currency: { type: "string", label: "Currency", max: 3 },
  locale: { type: "string", label: "Number format", max: 35 },
};

// What the browser needs to know about a company it belongs to
export const presentCompany = (company, membership) => ({
  ...company,
  role: membership?.role ?? null,
  membershipActive: membership ? membership.isActive : null,
  permissions: membership ? permissionsFor(membership.role) : null,
});

const checkCurrencyAndLocale = (value) => {
  if (value.currency !== undefined && !isCurrencyCode(value.currency.toUpperCase())) return "Currency must be a valid ISO 4217 code such as USD, NGN, EUR or JPY.";
  if (value.locale !== undefined && !isLocale(value.locale)) return "That number format (locale) is not recognised. Use something like en-US, en-NG, de-DE or ja-JP.";
  return null;
};

// GET /api/companies -> every company this login belongs to, with its role there
export const listMine = async (req, res) => {
  try {
    const memberships = await Role.membershipsOf(req.user.id);
    const companies = await Company.findByIds(memberships.map((m) => m.companyId));
    res.json({
      companies: companies.map((c) => presentCompany(c, memberships.find((m) => m.companyId === c.id))),
    });
  } catch (error) {
    sendDbError(res, error, "Failed to load your companies");
  }
};

// The starter leave types every new company gets (the same ones migration 005 gave the first company)
const STARTER_LEAVE_TYPES = [
  { name: "Annual Leave", isPaid: true, defaultDays: 20 },
  { name: "Sick Leave", isPaid: true, defaultDays: 12 },
  { name: "Unpaid Leave", isPaid: false, defaultDays: null },
  { name: "Maternity Leave", isPaid: true, defaultDays: 60 },
  { name: "Paternity Leave", isPaid: true, defaultDays: 10 },
];

// POST /api/companies -> creates a company; the creator becomes its administrator.
// Only an administrator (of any company) can start another one; the read-only demo cannot.
export const createCompany = async (req, res) => {
  try {
    const memberships = await Role.membershipsOf(req.user.id);
    if (!memberships.some((m) => m.isActive && m.role === "admin")) {
      const demo = memberships.some((m) => m.role === "viewer");
      return res.status(403).json({ message: demo ? DEMO_READ_ONLY_MESSAGE : "Only administrators can create a company.", code: demo ? "DEMO_READ_ONLY" : "ADMIN_REQUIRED" });
    }
    const parsed = validate(req.body ?? {}, { ...companySchema, currency: { ...companySchema.currency, required: true } });
    if (parsed.error) return res.status(400).json({ message: parsed.error });
    const value = { ...parsed.value, currency: parsed.value.currency.toUpperCase(), locale: parsed.value.locale ?? DEFAULT_LOCALE };
    const bad = checkCurrencyAndLocale(value);
    if (bad) return res.status(400).json({ message: bad });

    const company = await Company.create(value);
    await Role.create({ userId: req.user.id, role: "admin", companyId: company.id });
    await runWithCompany(company.id, async () => {
      for (const t of STARTER_LEAVE_TYPES) await LeaveType.create(t);
      await recordAudit(req, {
        action: "company.create", entityType: "company", entityId: company.id, entityLabel: company.name,
        summary: `Created the company ${company.name} (${company.currency})`, changes: { name: { to: company.name }, currency: { to: company.currency } },
      });
    }, company);
    res.status(201).json({ company: presentCompany(company, { role: "admin", isActive: true }) });
  } catch (error) {
    sendDbError(res, error, "Failed to create the company");
  }
};

// GET /api/companies/:id (company context is the :id, membership already checked)
export const getCompany = async (req, res) => {
  res.json({ company: presentCompany(req.company, req.membership) });
};

// PUT /api/companies/:id (administrators of that company)
export const updateCompany = async (req, res) => {
  try {
    const parsed = validate(req.body ?? {}, companySchema, { partial: true });
    if (parsed.error) return res.status(400).json({ message: parsed.error });
    const value = { ...parsed.value };
    if (value.currency !== undefined) value.currency = value.currency.toUpperCase();
    const bad = checkCurrencyAndLocale(value);
    if (bad) return res.status(400).json({ message: bad });
    if (!Object.keys(value).length) return res.status(400).json({ message: "Nothing to change." });

    const before = req.company;
    // The currency can only change while the company has no payroll runs: past payslips keep the currency they were made in.
    if (value.currency !== undefined && value.currency !== before.currency) {
      if ((await PayrollRun.list()).length > 0) {
        return res.status(409).json({ message: "The currency cannot be changed once the company has payroll runs, because past payslips are in the old currency.", code: "CURRENCY_LOCKED" });
      }
      const decimals = currencyDecimals(value.currency);
      const fractional = (await Employee.find()).find((e) => Number((e.baseSalary * 10 ** decimals).toFixed(6)) % 1 !== 0);
      if (fractional) {
        return res.status(409).json({ message: `${value.currency} has ${decimals} decimals, but ${fractional.firstName} ${fractional.lastName} has a salary with more. Fix the salaries first.`, code: "SALARY_DECIMALS" });
      }
    }
    const company = await Company.update(before.id, value);
    const changes = {};
    for (const k of Object.keys(value)) if ((before[k] ?? null) !== (company[k] ?? null)) changes[k] = { from: before[k] ?? null, to: company[k] ?? null };
    if (Object.keys(changes).length) {
      await recordAudit(req, { action: "company.update", entityType: "company", entityId: company.id, entityLabel: company.name, summary: `Edited the company ${company.name}: ${Object.keys(changes).join(", ")}`, changes });
    }
    res.json({ company: presentCompany(company, req.membership) });
  } catch (error) {
    sendDbError(res, error, "Failed to update the company");
  }
};

/* ---------- exchange rates ---------- */

// GET /api/companies/:id/exchange-rates
export const getRates = async (req, res) => {
  try {
    res.json({ currency: req.company.currency, rates: await ExchangeRate.listFor(req.company.id), note: `1 ${req.company.currency} = rate × the other currency. Typed in by an administrator; there is no live exchange-rate service.` });
  } catch (error) {
    sendDbError(res, error, "Failed to load the exchange rates");
  }
};

// PUT /api/companies/:id/exchange-rates { rates: [{ currency, rate }] } replaces the list
export const putRates = async (req, res) => {
  try {
    const list = req.body?.rates;
    if (!Array.isArray(list) || list.length > 50) return res.status(400).json({ message: "rates must be a list of up to 50 { currency, rate } items" });
    const seen = new Set();
    const rates = [];
    for (const item of list) {
      const currency = String(item?.currency ?? "").toUpperCase();
      const rate = typeof item?.rate === "string" ? Number(item.rate) : item?.rate;
      if (!isCurrencyCode(currency)) return res.status(400).json({ message: `"${item?.currency}" is not a valid currency code.` });
      if (currency === req.company.currency) return res.status(400).json({ message: `The company's own currency (${currency}) needs no rate.` });
      if (seen.has(currency)) return res.status(400).json({ message: `${currency} is listed twice.` });
      if (typeof rate !== "number" || !Number.isFinite(rate) || rate <= 0 || rate > 1e12) return res.status(400).json({ message: `The rate for ${currency} must be a number above 0.` });
      seen.add(currency);
      rates.push({ currency, rate });
    }
    const before = await ExchangeRate.mapFor(req.company.id);
    const user = await User.findById(req.user.id).catch(() => null);
    const saved = await ExchangeRate.replace(req.company.id, rates, user?.email ?? null);
    await recordAudit(req, {
      action: "company.rates", entityType: "company", entityId: req.company.id, entityLabel: req.company.name,
      summary: `Updated the exchange rates of ${req.company.name} (${saved.length} currencies)`,
      changes: { rates: { from: before, to: Object.fromEntries(saved.map((r) => [r.currency, r.rate])) } },
    });
    res.json({ currency: req.company.currency, rates: saved });
  } catch (error) {
    sendDbError(res, error, "Failed to save the exchange rates");
  }
};

// GET /api/companies/currencies -> every currency code the server accepts, with its decimals
export const listCurrencies = (req, res) => {
  res.json({ currencies: [...supportedCurrencies()].sort().map((code) => ({ code, decimals: currencyDecimals(code) })) });
};

/* ---------- all-companies overview ---------- */

const rateFor = (company, run, target, rates) => {
  if (company.currency === target) return { rate: 1, source: "same" };
  if (run?.status === "locked" && run.fxRates?.[target]) return { rate: run.fxRates[target], source: "locked" };
  if (rates[target]) return { rate: rates[target], source: "current" };
  return { rate: null, source: "missing" };
};

// GET /api/companies/overview?currency=USD&period=YYYY-MM
// One line per company the login can see (admin, HR or viewer there), and totals in ONE reporting currency.
// Conversion uses the exchange rates typed in by administrators, never a live service: a LOCKED run converts with the
// rates saved on that run, so a past month's converted numbers can never change. Draft runs use the current rates.
export const overview = async (req, res) => {
  try {
    const memberships = (await Role.membershipsOf(req.user.id)).filter((m) => m.isActive && STAFF_ROLES.includes(m.role));
    if (!memberships.length) return res.status(403).json({ message: "No company to show.", code: "NO_COMPANY" });
    const companies = await Company.findByIds(memberships.map((m) => m.companyId));

    const target = String(req.query.currency ?? companies[0].currency).toUpperCase();
    if (!isCurrencyCode(target)) return res.status(400).json({ message: "currency must be a valid ISO 4217 code" });
    let period = req.query.period;
    if (period !== undefined && !/^\d{4}-(0[1-9]|1[0-2])$/.test(String(period))) return res.status(400).json({ message: "period must be in YYYY-MM format" });

    const rows = [];
    for (const company of companies) {
      const membership = memberships.find((m) => m.companyId === company.id);
      rows.push(
        await runWithCompany(company.id, async () => {
          const [employees, runs, rates] = await Promise.all([Employee.find(), PayrollRun.list(), ExchangeRate.mapFor(company.id)]);
          return { company, membership, employees: employees.filter((e) => e.isActive), runs, rates };
        }, company)
      );
    }
    period ??= rows.flatMap((r) => r.runs.map((x) => x.period)).sort().at(-1) ?? new Date().toISOString().slice(0, 7);

    const targetDecimals = currencyDecimals(target);
    const round = (n) => Math.round(n * 10 ** targetDecimals) / 10 ** targetDecimals;
    const totals = { gross: 0, tax: 0, totalDeductions: 0, net: 0, employer: 0 };
    const missing = [];
    const out = rows.map(({ company, membership, employees, runs, rates }) => {
      const run = runs.find((r) => r.period === period) ?? null;
      const { rate, source } = rateFor(company, run, target, rates);
      let converted = null;
      if (run) {
        if (rate === null) missing.push(company.id);
        else {
          converted = Object.fromEntries(Object.keys(totals).map((k) => [k, round((run.totals[k] ?? 0) * rate)]));
          for (const k of Object.keys(totals)) totals[k] += converted[k];
        }
      }
      return {
        id: company.id, name: company.name, currency: company.currency, locale: company.locale, role: membership.role,
        activeEmployees: employees.length,
        run: run && { id: run.id, period: run.period, status: run.status, currency: run.currency, employeeCount: run.employeeCount, totals: run.totals },
        rate, rateSource: source, converted,
      };
    });
    for (const k of Object.keys(totals)) totals[k] = round(totals[k]);
    res.json({
      currency: target, period,
      companies: out,
      totals,
      activeEmployees: out.reduce((t, c) => t + c.activeEmployees, 0),
      missingRates: missing,
      note: "Converted with exchange rates typed in by administrators (no live service). Locked runs use the rates saved when they were locked.",
    });
  } catch (error) {
    sendDbError(res, error, "Failed to build the overview");
  }
};
