import SalaryHistory from "../models/SalaryHistory.model.js";
import Employee from "../models/Employee.model.js";
import { isUuid } from "../config/db.js";

/* Create Salary Record */
const addSalaryHistory = async (req, res) => {
  try {
    const { previousSalary, newSalary, effectiveDate, reason } = req.body;
    const employeeId = req.params.id;

    if (!(await Employee.findById(employeeId))) {
      return res.status(404).json({ message: "Employee not found" });
    }

    const history = await SalaryHistory.create({
      employeeId,
      previousSalary,
      newSalary,
      effectiveDate,
      reason,
    });

    await Employee.setBaseSalary(employeeId, newSalary);

    res.status(201).json(history);
  } catch (error) {
    res.status(500).json({ message: "Failed to add Salary History", error: error.message });
  }
};

/* Get all Salary History */
const getSalaryHistory = async (req, res) => {
  try {
    if (!isUuid(req.params.id)) return res.json([]);

    res.json(await SalaryHistory.findByEmployee(req.params.id));
  } catch (error) {
    res.status(500).json({ message: "Failed to fetch Salary History", error: error.message });
  }
};

/* Update a Salary History */
const updateSalaryHistory = async (req, res) => {
  try {
    const history = await SalaryHistory.update(req.params.historyId, req.body);

    if (!history) {
      return res.status(404).json({ message: "Salary history record not found" });
    }

    res.json(history);
  } catch (error) {
    res.status(500).json({ message: "Failed to update Salary History", error: error.message });
  }
};

export { addSalaryHistory, getSalaryHistory, updateSalaryHistory };
