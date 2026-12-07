import Employee from "../models/Employee.model.js";
import { syncEmployeeSalary } from "../utils/salarySync.js";
import { sendDbError } from "../utils/httpErrors.js";
import { validate } from "../utils/validators.js";
import { employeeSchema } from "../utils/schemas.js";

/* Create Employee */
const createEmployee = async (req, res) => {
  try {
    const parsed = validate(req.body, employeeSchema);
    if (parsed.error) return res.status(400).json({ message: parsed.error });

    const employee = await Employee.create(parsed.value);

    res.status(201).json(employee);
  } catch (error) {
    sendDbError(res, error, "Failed to create employee", "An employee with that number");
  }
};

/* Get all Employee */
const getEmployees = async (req, res) => {
  try {
    res.json(await Employee.find());
  } catch (error) {
    sendDbError(res, error, "Failed to fetch employees");
  }
};

/* Get Specific Employee */
const getEmployeeById = async (req, res) => {
  try {
    await syncEmployeeSalary(req.params.id); // apply salary changes whose date has arrived

    const employee = await Employee.findById(req.params.id);

    if (!employee) {
      return res.status(404).json({ message: "Employee not found" });
    }

    res.json(employee);
  } catch (error) {
    sendDbError(res, error, "Failed to fetch employee");
  }
};

/* Update Employee (also used to deactivate / reactivate via isActive).
   baseSalary is ignored here: change salaries through salary history so the two never disagree. */
const updateEmployee = async (req, res) => {
  try {
    // eslint-disable-next-line no-unused-vars
    const { baseSalary, ...changes } = req.body && typeof req.body === "object" ? req.body : {};

    const parsed = validate(changes, employeeSchema, { partial: true });
    if (parsed.error) return res.status(400).json({ message: parsed.error });

    const employee = await Employee.update(req.params.id, parsed.value);

    if (!employee) {
      return res.status(404).json({ message: "Employee not found" });
    }

    res.json(employee);
  } catch (error) {
    sendDbError(res, error, "Failed to update employee", "An employee with that number");
  }
};

/* Delete Employee. Only inactive employees can be deleted; deleting also removes their
   deductions and salary history. Deactivate instead to keep the history. */
const deleteEmployee = async (req, res) => {
  try {
    const employee = await Employee.findById(req.params.id);
    if (!employee) return res.status(404).json({ message: "Employee not found" });

    if (employee.isActive) {
      return res.status(409).json({
        message: "Deactivate this employee before deleting. Deleting permanently removes their deductions and salary history.",
      });
    }

    await Employee.remove(employee.id);

    res.json({ message: "Employee deleted" });
  } catch (error) {
    sendDbError(res, error, "Failed to delete employee");
  }
};

export { createEmployee, getEmployees, getEmployeeById, updateEmployee, deleteEmployee };
