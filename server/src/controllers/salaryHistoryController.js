import SalaryHistory from "../models/SalaryHistory.model.js";
import Employee from "../models/Employee.model.js";
import { isUuid } from "../config/db.js";
import { syncEmployeeSalary } from "../utils/salarySync.js";
import { pickSalaryBefore } from "../utils/salaryHistoryMath.js";
import { validate } from "../utils/validators.js";
import { salaryHistorySchema } from "../utils/schemas.js";
import { parseListQuery, runList } from "../utils/listQuery.js";
import { salaryHistorySpec } from "../utils/listSpecs.js";

/* Create Salary Record
   previousSalary is computed here, never taken from the client. */
const addSalaryHistory = async (req, res) => {
  try {
    const employeeId = req.params.id;

    const parsed = validate(req.body, salaryHistorySchema);
    if (parsed.error) return res.status(400).json({ message: parsed.error });
    const { newSalary, effectiveDate, reason } = parsed.value;
    const effective = effectiveDate ? new Date(effectiveDate) : new Date();

    const employee = await Employee.findById(employeeId);
    if (!employee) return res.status(404).json({ message: "Employee not found" });

    const existing = await SalaryHistory.findByEmployee(employeeId);
    const previousSalary = pickSalaryBefore(existing, effective) ?? employee.baseSalary;

    const history = await SalaryHistory.create({
      employeeId,
      previousSalary,
      newSalary,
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
    const parsed = parseListQuery(req.query, salaryHistorySpec);
    if (parsed.error) return res.status(400).json({ message: parsed.error });
    const paged = parsed.value.paged;
    if (!isUuid(req.params.id)) return res.json(paged ? { items: [], total: 0, page: 1, pageSize: parsed.value.pageSize, pages: 1 } : []);

    res.json(runList(await SalaryHistory.findByEmployee(req.params.id), parsed.value, salaryHistorySpec));
  } catch (error) {
    res.status(500).json({ message: "Failed to fetch Salary History", error: error.message });
  }
};

/* Update a Salary History (newSalary, effectiveDate, reason only) */
const updateSalaryHistory = async (req, res) => {
  try {
    const parsed = validate(req.body, salaryHistorySchema, { partial: true });
    if (parsed.error) return res.status(400).json({ message: parsed.error });
    const changes = parsed.value;
    if (changes.effectiveDate) changes.effectiveDate = new Date(changes.effectiveDate).toISOString();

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
