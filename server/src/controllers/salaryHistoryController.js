import SalaryHistory from "../models/SalaryHistory.model.js";
import Employee from "../models/Employee.model.js";
import { isUuid } from "../config/db.js";
import { syncEmployeeSalary } from "../utils/salarySync.js";
import { parseSalary, parseEffectiveDate, pickSalaryBefore } from "../utils/salaryHistoryMath.js";

/* Create Salary Record
   previousSalary is computed here, never taken from the client. */
const addSalaryHistory = async (req, res) => {
  try {
    const { newSalary, effectiveDate, reason } = req.body;
    const employeeId = req.params.id;

    const salary = parseSalary(newSalary);
    if (salary.error) return res.status(400).json({ message: salary.error });

    const date = parseEffectiveDate(effectiveDate);
    if (date.error) return res.status(400).json({ message: date.error });
    const effective = date.value || new Date();

    const employee = await Employee.findById(employeeId);
    if (!employee) return res.status(404).json({ message: "Employee not found" });

    const existing = await SalaryHistory.findByEmployee(employeeId);
    const previousSalary = pickSalaryBefore(existing, effective) ?? employee.baseSalary;

    const history = await SalaryHistory.create({
      employeeId,
      previousSalary,
      newSalary: salary.value,
      effectiveDate: effective.toISOString(),
      reason,
    });

    await syncEmployeeSalary(employeeId);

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

/* Update a Salary History (newSalary, effectiveDate, reason only) */
const updateSalaryHistory = async (req, res) => {
  try {
    const { newSalary, effectiveDate, reason } = req.body;
    const changes = {};

    if (newSalary !== undefined) {
      const salary = parseSalary(newSalary);
      if (salary.error) return res.status(400).json({ message: salary.error });
      changes.newSalary = salary.value;
    }
    if (effectiveDate !== undefined) {
      const date = parseEffectiveDate(effectiveDate);
      if (date.error || !date.value) return res.status(400).json({ message: date.error || "effectiveDate is required" });
      changes.effectiveDate = date.value.toISOString();
    }
    if (reason !== undefined) changes.reason = reason;

    const history = await SalaryHistory.update(req.params.historyId, req.params.id, changes);

    if (!history) {
      return res.status(404).json({ message: "Salary history record not found" });
    }

    await syncEmployeeSalary(req.params.id);

    res.json(history);
  } catch (error) {
    res.status(500).json({ message: "Failed to update Salary History", error: error.message });
  }
};

export { addSalaryHistory, getSalaryHistory, updateSalaryHistory };
