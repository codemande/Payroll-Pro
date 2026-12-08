import EmployeeDeduction from "../models/EmployeeDeduction.model.js";
import { MONTHS_PER_YEAR } from "../config/payroll.js";
import { computePayroll } from "./payrollMath.js";
import { loadAttendanceLookup } from "./attendanceLoader.js";

// asOf: any date inside the pay period (defaults to now).
const calculatePayroll = async (employee, { asOf = new Date() } = {}) => {
  const deductions = await EmployeeDeduction.findByEmployee(employee.id, { activeOnly: true });
  const period = asOf.toISOString().slice(0, 7);
  const attendance = (await loadAttendanceLookup(period))(employee.id, period);

  return computePayroll({
    baseSalary: employee.baseSalary,
    taxRate: employee.taxRate,
    deductions,
    asOf,
    monthsPerYear: MONTHS_PER_YEAR,
    attendance,
  });
};

export { calculatePayroll };
