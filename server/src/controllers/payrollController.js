import Employee from "../models/Employee.model.js";
import EmployeeDeduction from "../models/EmployeeDeduction.model.js";
import SalaryHistory from "../models/SalaryHistory.model.js";
import { buildPayrollOverview } from "../utils/payrollOverview.js";
import { syncEmployeeSalary } from "../utils/salarySync.js";
import { calculatePayroll } from "../utils/payrollCalculator.js";
import { computePayroll } from "../utils/payrollMath.js";
import { MONTHS_PER_YEAR } from "../config/payroll.js";

// "YYYY-MM" -> a date inside that month. Returns { error } for bad input, { value: now } when missing.
const parsePeriod = (period) => {
  if (period === undefined) return { value: new Date() };
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(String(period));
  if (!m) return { error: "period must be in YYYY-MM format" };
  return { value: new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 15)) };
};

// GET /api/payroll/:id            -> payroll for the current month
// GET /api/payroll/:id?period=YYYY-MM -> payroll for that month
const getEmployeePayroll = async (req, res) => {
  try {
    const period = parsePeriod(req.query.period);
    if (period.error) return res.status(400).json({ message: period.error });

    await syncEmployeeSalary(req.params.id);
    const employee = await Employee.findById(req.params.id);

    if (!employee) {
      return res.status(404).json({ message: "Employee not found" });
    }

    res.json(await calculatePayroll(employee, { asOf: period.value }));
  } catch (error) {
    console.error("Payroll error:", error);
    res.status(500).json({ message: "Failed to calculate payroll" });
  }
};

// GET /api/payroll?period=YYYY-MM[&includeInactive=true]
// One row per employee plus exact totals (summed in cents).
const getPayrollSummary = async (req, res) => {
  try {
    const period = parsePeriod(req.query.period);
    if (period.error) return res.status(400).json({ message: period.error });

    const [employees, allDeductions] = await Promise.all([Employee.find(), EmployeeDeduction.findAllActive()]);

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
        });
        return {
          employeeId: e.id,
          employeeNumber: e.employeeNumber,
          name: `${e.firstName || ""} ${e.lastName || ""}`.trim(),
          position: e.position?.title || "",
          isActive: e.isActive,
          gross: p.monthly.gross,
          tax: p.monthly.tax,
          totalDeductions: p.monthly.totalDeductions,
          net: p.monthly.net,
          yearlyGross: p.yearly.gross,
          yearlyTax: p.yearly.tax,
          yearlyNet: p.yearly.net,
        };
      });

    const sum = (key) => Math.round(rows.reduce((t, r) => t + Math.round(r[key] * 100), 0)) / 100;

    res.json({
      period: period.value.toISOString().slice(0, 7),
      monthsPerYear: MONTHS_PER_YEAR,
      rows,
      totals: {
        gross: sum("gross"),
        tax: sum("tax"),
        totalDeductions: sum("totalDeductions"),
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

    const [employees, deductions, salaryHistory] = await Promise.all([
      Employee.find(),
      EmployeeDeduction.findAllActive(),
      SalaryHistory.findAll(),
    ]);

    res.json(buildPayrollOverview({ employees, deductions, salaryHistory, months, monthsPerYear: MONTHS_PER_YEAR }));
  } catch (error) {
    console.error("Payroll overview error:", error);
    res.status(500).json({ message: "Failed to load the payroll overview" });
  }
};

export { getEmployeePayroll, getPayrollSummary, getPayrollOverview };
