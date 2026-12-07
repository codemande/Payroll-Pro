import Employee from "../models/Employee.model.js";
import { syncEmployeeSalary } from "../utils/salarySync.js";
import { calculatePayroll } from "../utils/payrollCalculator.js";

// GET /api/payroll/:id            -> payroll for the current month
// GET /api/payroll/:id?period=YYYY-MM -> payroll for that month
const getEmployeePayroll = async (req, res) => {
  try {
    let asOf = new Date();
    const { period } = req.query;
    if (period !== undefined) {
      const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(String(period));
      if (!m) return res.status(400).json({ message: "period must be in YYYY-MM format" });
      asOf = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 15));
    }

    await syncEmployeeSalary(req.params.id);
    const employee = await Employee.findById(req.params.id);

    if (!employee) {
      return res.status(404).json({ message: "Employee not found" });
    }

    res.json(await calculatePayroll(employee, { asOf }));
  } catch (error) {
    console.error("Payroll error:", error);
    res.status(500).json({ message: "Failed to calculate payroll" });
  }
};

export { getEmployeePayroll };
