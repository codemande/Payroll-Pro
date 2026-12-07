import EmployeeDeduction from "../models/EmployeeDeduction.model.js";
import Employee from "../models/Employee.model.js";
import { isUuid } from "../config/db.js";

/* Add Deduction for a Specific Employee */
const addEmployeeDeduction = async (req, res) => {
  try {
    if (!isUuid(req.params.id)) return res.status(404).json({ message: "Employee not found" });

    const { deductionType, percentage, startDate, endDate } = req.body;

    if (!isUuid(deductionType)) return res.status(400).json({ message: "Choose a deduction type" });
    const pct = Number(percentage);
    if (percentage === "" || percentage === null || percentage === undefined || !Number.isFinite(pct) || pct < 0 || pct > 100) {
      return res.status(400).json({ message: "Percentage must be a number between 0 and 100" });
    }
    const start = startDate ? new Date(startDate) : null;
    const end = endDate ? new Date(endDate) : null;
    if ((start && Number.isNaN(start.getTime())) || (end && Number.isNaN(end.getTime()))) {
      return res.status(400).json({ message: "Start or end date is not valid" });
    }
    if (start && end && end < start) {
      return res.status(400).json({ message: "End date cannot be before the start date" });
    }
    if (!(await Employee.findById(req.params.id))) return res.status(404).json({ message: "Employee not found" });

    const deduction = await EmployeeDeduction.create({
      employeeId: req.params.id,
      deductionType,
      percentage: pct,
      startDate,
      endDate,
    });

    res.status(201).json(deduction);
  } catch (error) {
    if (error?.code === "23503") return res.status(400).json({ message: "That deduction type does not exist" });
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
