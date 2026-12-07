import EmployeeDeduction from "../models/EmployeeDeduction.model.js";
import { isUuid } from "../config/db.js";

/* Add Deduction for a Specific Employee */
const addEmployeeDeduction = async (req, res) => {
  try {
    if (!isUuid(req.params.id)) return res.status(404).json({ message: "Employee not found" });

    const { deductionType, percentage, startDate, endDate } = req.body;

    const deduction = await EmployeeDeduction.create({
      employeeId: req.params.id,
      deductionType,
      percentage,
      startDate,
      endDate,
    });

    res.status(201).json(deduction);
  } catch (error) {
    res.status(500).json({ message: "Failed to add deduction", error: error.message });
  }
};

/* Get All Deductions for a Specific Employee */
const getEmployeeDeductions = async (req, res) => {
  try {
    if (!isUuid(req.params.id)) return res.json([]);

    res.json(await EmployeeDeduction.findByEmployee(req.params.id));
  } catch (error) {
    res.status(500).json({ message: "Failed to fetch deductions", error: error.message });
  }
};

export { addEmployeeDeduction, getEmployeeDeductions };
