import EmployeeDeduction from "../models/EmployeeDeduction.model.js";
import Employee from "../models/Employee.model.js";
import DeductionType from "../models/DeductionType.model.js";
import { validate } from "../utils/validators.js";
import { employeeDeductionSchema } from "../utils/schemas.js";
import { isUuid } from "../config/db.js";
import { parseListQuery, runList } from "../utils/listQuery.js";
import { employeeDeductionSpec } from "../utils/listSpecs.js";
import { recordAudit, diff, snap, employeeLabel as auditLabel } from "../utils/audit.js";

/* Add Deduction for a Specific Employee */
const addEmployeeDeduction = async (req, res) => {
  try {
    if (!isUuid(req.params.id)) return res.status(404).json({ message: "Employee not found" });

    const parsed = validate(req.body, employeeDeductionSchema);
    if (parsed.error) return res.status(400).json({ message: parsed.error });
    const { deductionType, percentage, startDate, endDate } = parsed.value;

    if (startDate && endDate && new Date(endDate) < new Date(startDate)) {
      return res.status(400).json({ message: "End date cannot be before the start date" });
    }
    const employee = await Employee.findById(req.params.id);
    if (!employee) return res.status(404).json({ message: "Employee not found" });

    const type = await DeductionType.findById(deductionType);
    if (!type) return res.status(400).json({ message: "That deduction type does not exist" });
    if (type.isActive === false) return res.status(400).json({ message: `"${type.name}" is inactive and cannot be added` });

    const deduction = await EmployeeDeduction.create({
      employeeId: req.params.id,
      deductionType,
      percentage,
      startDate,
      endDate,
    });

    await recordAudit(req, {
      action: "deduction.add", entityType: "deduction", entityId: deduction.id, entityLabel: `${type.name} for ${auditLabel(employee)}`, employeeId: employee.id,
      summary: `Added deduction ${type.name} (${deduction.percentage}%) for ${auditLabel(employee)}`, changes: diff(null, snap.employeeDeduction(deduction)),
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
    const parsed = parseListQuery(req.query, employeeDeductionSpec);
    if (parsed.error) return res.status(400).json({ message: parsed.error });
    const paged = parsed.value.paged;
    if (!isUuid(req.params.id)) return res.json(paged ? { items: [], total: 0, page: 1, pageSize: parsed.value.pageSize, pages: 1 } : []);

    res.json(runList(await EmployeeDeduction.findByEmployee(req.params.id), parsed.value, employeeDeductionSpec));
  } catch (error) {
    res.status(500).json({ message: "Failed to fetch deductions", error: error.message });
  }
};

export { addEmployeeDeduction, getEmployeeDeductions };
