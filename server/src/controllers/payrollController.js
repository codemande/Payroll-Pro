import Employee from "../models/Employee.model.js";
import EmployeeDeduction from "../models/EmployeeDeduction.model.js";
import SalaryHistory from "../models/SalaryHistory.model.js";
import { buildPayrollOverview } from "../utils/payrollOverview.js";
import { syncEmployeeSalary } from "../utils/salarySync.js";
import { calculatePayroll } from "../utils/payrollCalculator.js";
import { computePayroll } from "../utils/payrollMath.js";
import { MONTHS_PER_YEAR } from "../config/payroll.js";
import TaxRuleSet from "../models/TaxRuleSet.model.js";
import { resolveRules } from "../utils/taxRules.js";
import PayrollRun from "../models/PayrollRun.model.js";
import { lineToPayroll } from "../utils/payrollRun.js";
import { isUuid } from "../config/db.js";
import { loadAttendanceLookup } from "../utils/attendanceLoader.js";
import { lastMonths, periodOf } from "../utils/payrollOverview.js";
import { currentCompany } from "../config/companyContext.js";
import { currencyDecimals } from "../utils/currency.js";

const companyCurrency = () => currentCompany()?.currency ?? "USD";
const companyDecimals = () => currentCompany()?.decimals ?? 2;

// "YYYY-MM" -> a date inside that month. Returns { error } for bad input, { value: now } when missing.
const parsePeriod = (period) => {
  if (period === undefined) return { value: new Date() };
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(String(period));
  if (!m) return { error: "period must be in YYYY-MM format" };
  return { value: new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 15)) };
};

// GET /api/payroll/:id            -> payroll for the current month
// GET /api/payroll/:id?period=YYYY-MM -> payroll for that month
// If a LOCKED payroll run exists for that month, the answer is the stored snapshot (source: "locked"),
// which never changes. Otherwise it is calculated live from today's data (source: "live", a preview).
const getEmployeePayroll = async (req, res) => {
  try {
    const period = parsePeriod(req.query.period);
    if (period.error) return res.status(400).json({ message: period.error });

    if (isUuid(req.params.id)) {
      const locked = await PayrollRun.lockedLineFor(period.value.toISOString().slice(0, 7), req.params.id);
      if (locked) return res.json(lineToPayroll(locked.run, locked.line));
    }

    await syncEmployeeSalary(req.params.id);
    const employee = await Employee.findById(req.params.id);

    if (!employee) {
      return res.status(404).json({ message: "Employee not found" });
    }

    res.json({ ...(await calculatePayroll(employee, { asOf: period.value })), source: "live", currency: companyCurrency() });
  } catch (error) {
    console.error("Payroll error:", error);
    res.status(500).json({ message: "Failed to calculate payroll" });
  }
};

// The payroll summary of a locked run, in the same shape as the live one.
const lockedRunSummary = async (run) => {
  const mpy = run.monthsPerYear;
  const decimals = currencyDecimals(run.currency);
  const scale = 10 ** decimals;
  const yearly = (v) => Math.round(Math.round(v * scale) * mpy) / scale;
  const lines = await PayrollRun.lines(run.id);
  return {
    source: "locked",
    currency: run.currency,
    runId: run.id,
    period: run.period,
    rules: run.rules ? { id: run.rules.id, name: run.rules.name, taxMethod: run.rules.taxMethod } : null,
    monthsPerYear: mpy,
    rows: lines.map((l) => ({
      employeeId: l.employeeId,
      employeeNumber: l.employeeNumber,
      name: l.employeeName,
      position: l.positionTitle || "",
      isActive: true,
      basePay: Math.round(Math.round(l.gross * scale) + Math.round(l.attendanceDeduction * scale)) / scale,
      attendanceDeduction: l.attendanceDeduction,
      unpaidLeaveDays: l.unpaidLeaveDays,
      absentDays: l.absentDays,
      gross: l.gross,
      tax: l.tax,
      totalDeductions: l.totalDeductions,
      employerTotal: l.employerTotal ?? 0,
      net: l.net,
      yearlyGross: yearly(l.gross),
      yearlyTax: yearly(l.tax),
      yearlyNet: yearly(l.net),
    })),
    totals: {
      attendanceDeduction: run.totals.attendanceDeduction,
      gross: run.totals.gross,
      tax: run.totals.tax,
      totalDeductions: run.totals.totalDeductions,
      employer: run.totals.employer ?? 0,
      net: run.totals.net,
      yearlyGross: yearly(run.totals.gross),
      yearlyTax: yearly(run.totals.tax),
      yearlyNet: yearly(run.totals.net),
    },
  };
};

// GET /api/payroll?period=YYYY-MM[&includeInactive=true]
// One row per employee plus exact totals (summed in cents).
const getPayrollSummary = async (req, res) => {
  try {
    const period = parsePeriod(req.query.period);
    if (period.error) return res.status(400).json({ message: period.error });

    // A locked payroll run for this month wins over live calculation, so exports of past months never change.
    const lockedRun = await PayrollRun.findLockedByPeriod(period.value.toISOString().slice(0, 7));
    if (lockedRun) return res.json(await lockedRunSummary(lockedRun));

    const periodKey = period.value.toISOString().slice(0, 7);
    const [employees, allDeductions, attendanceLookup, ruleSets] = await Promise.all([
      Employee.find(),
      EmployeeDeduction.findAllActive(),
      loadAttendanceLookup(periodKey),
      TaxRuleSet.list(),
    ]);
    const rules = resolveRules(ruleSets, period.value);

    const byEmployee = new Map();
    for (const d of allDeductions) {
      if (!byEmployee.has(d.employee)) byEmployee.set(d.employee, []);
      byEmployee.get(d.employee).push(d);
    }

    const includeInactive = req.query.includeInactive === "true";
    const rows = employees
      .filter((e) => includeInactive || e.isActive)
      .map((e) => {
        const p = computePayroll({
          baseSalary: e.baseSalary,
          taxRate: e.taxRate,
          deductions: byEmployee.get(e.id) || [],
          asOf: period.value,
          monthsPerYear: MONTHS_PER_YEAR,
          attendance: attendanceLookup(e.id, periodKey),
          rules,
          decimals: companyDecimals(),
        });
        return {
          employeeId: e.id,
          employeeNumber: e.employeeNumber,
          name: `${e.firstName || ""} ${e.lastName || ""}`.trim(),
          position: e.position?.title || "",
          isActive: e.isActive,
          basePay: p.monthly.basePay,
          attendanceDeduction: p.monthly.attendanceDeduction,
          unpaidLeaveDays: p.monthly.attendance.unpaidLeaveDays,
          absentDays: p.monthly.attendance.absentDays,
          gross: p.monthly.gross,
          tax: p.monthly.tax,
          totalDeductions: p.monthly.totalDeductions,
          employerTotal: p.monthly.employerTotal,
          net: p.monthly.net,
          yearlyGross: p.yearly.gross,
          yearlyTax: p.yearly.tax,
          yearlyNet: p.yearly.net,
        };
      });

    const scale = 10 ** companyDecimals();
    const sum = (key) => Math.round(rows.reduce((t, r) => t + Math.round(r[key] * scale), 0)) / scale;

    res.json({
      source: "live",
      currency: companyCurrency(),
      rules: rules ? { id: rules.id, name: rules.name, taxMethod: rules.taxMethod } : null,
      period: period.value.toISOString().slice(0, 7),
      monthsPerYear: MONTHS_PER_YEAR,
      rows,
      totals: {
        attendanceDeduction: sum("attendanceDeduction"),
        gross: sum("gross"),
        tax: sum("tax"),
        totalDeductions: sum("totalDeductions"),
        employer: sum("employerTotal"),
        net: sum("net"),
        yearlyGross: sum("yearlyGross"),
        yearlyTax: sum("yearlyTax"),
        yearlyNet: sum("yearlyNet"),
      },
    });
  } catch (error) {
    console.error("Payroll summary error:", error);
    res.status(500).json({ message: "Failed to calculate payroll summary" });
  }
};

// GET /api/payroll/overview[?months=12]
// Numbers for the dashboard charts: payroll cost per month, headcount by position, deductions by type.
const getPayrollOverview = async (req, res) => {
  try {
    let months = 12;
    if (req.query.months !== undefined) {
      months = Number(req.query.months);
      if (!Number.isInteger(months) || months < 1 || months > 24) {
        return res.status(400).json({ message: "months must be a whole number from 1 to 24" });
      }
    }

    const now = new Date();
    const range = lastMonths(now, months).map(periodOf);
    const [employees, deductions, salaryHistory, lockedRuns, attendanceLookup, ruleSets] = await Promise.all([
      Employee.find(),
      EmployeeDeduction.findAllActive(),
      SalaryHistory.findAll(),
      PayrollRun.listLocked(),
      loadAttendanceLookup(range[0], range.at(-1)),
      TaxRuleSet.list(),
    ]);

    res.json({
      currency: companyCurrency(),
      ...buildPayrollOverview({ employees, deductions, salaryHistory, lockedRuns, now, months, monthsPerYear: MONTHS_PER_YEAR, attendanceLookup, ruleSets, decimals: companyDecimals() }),
    });
  } catch (error) {
    console.error("Payroll overview error:", error);
    res.status(500).json({ message: "Failed to load the payroll overview" });
  }
};

export { getEmployeePayroll, getPayrollSummary, getPayrollOverview };
