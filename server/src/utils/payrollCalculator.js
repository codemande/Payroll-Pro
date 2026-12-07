import EmployeeDeduction from "../models/EmployeeDeduction.model.js";

const calculatePayroll = async (employee) => {
  const baseSalary = employee.baseSalary;

  const tax = (baseSalary * employee.taxRate) / 100;

  const deductions = await EmployeeDeduction.findByEmployee(employee.id, { activeOnly: true });

  let deductionTotal = 0;

  deductions.forEach((d) => {
    deductionTotal += (baseSalary * d.percentage) / 100;
  });

  const netSalary = baseSalary - tax - deductionTotal;

  return {
    baseSalary,
    tax,
    deductions: deductionTotal,
    netSalary,
  };
};

export { calculatePayroll };
