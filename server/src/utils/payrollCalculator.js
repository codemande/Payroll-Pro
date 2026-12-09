import EmployeeDeduction from "../models/EmployeeDeduction.model.js";
import TaxRuleSet from "../models/TaxRuleSet.model.js";
import { MONTHS_PER_YEAR } from "../config/payroll.js";
import { computePayroll } from "./payrollMath.js";
import { loadAttendanceLookup } from "./attendanceLoader.js";
import { currentCompany } from "../config/companyContext.js";
import { resolveRules } from "./taxRules.js";

// asOf: any date inside the pay period (defaults to now).
const calculatePayroll = async (employee, { asOf = new Date() } = {}) => {
  const [deductions, ruleSets] = await Promise.all([
    EmployeeDeduction.findByEmployee(employee.id, { activeOnly: true }),
    TaxRuleSet.list(),
  ]);
  const period = asOf.toISOString().slice(0, 7);
  const attendance = (await loadAttendanceLookup(period))(employee.id, period);

  return computePayroll({
    baseSalary: employee.baseSalary,
    taxRate: employee.taxRate,
    deductions,
    asOf,
    monthsPerYear: MONTHS_PER_YEAR,
    attendance,
    rules: resolveRules(ruleSets, asOf),
    decimals: currentCompany()?.decimals ?? 2,
  });
};

export { calculatePayroll };
