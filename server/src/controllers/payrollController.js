import Employee from "../models/Employee.model.js";
import { calculatePayroll } from "../utils/payrollCalculator.js";

const getEmployeePayroll = async (req, res) => {
  try {
    const employee = await Employee.findById(req.params.id);

    if (!employee) {
      return res.status(404).json({ message: "Employee not found" });
    }

    res.json(await calculatePayroll(employee));
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export { getEmployeePayroll };
