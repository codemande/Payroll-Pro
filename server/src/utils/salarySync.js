import Employee from "../models/Employee.model.js";
import SalaryHistory from "../models/SalaryHistory.model.js";
import { isUuid } from "../config/db.js";
import { pickCurrentSalary } from "./salaryHistoryMath.js";

// Single place that keeps employees.base_salary equal to the salary in force today,
// according to the salary history. Safe to call any time; only writes when it differs.
// If the employee has no applicable history record, the stored salary is left alone.
export const syncEmployeeSalary = async (employeeId, now = new Date()) => {
  if (!isUuid(employeeId)) return null;

  const history = await SalaryHistory.findByEmployee(employeeId);
  const salary = pickCurrentSalary(history, now);
  if (salary === null) return null;

  const employee = await Employee.findById(employeeId);
  if (employee && employee.baseSalary !== salary) {
    await Employee.setBaseSalary(employeeId, salary);
  }
  return salary;
};
