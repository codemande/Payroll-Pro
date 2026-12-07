import Employee from "../models/Employee.model.js";
import { syncEmployeeSalary } from "../utils/salarySync.js";
import { sendDbError, isBlank } from "../utils/httpErrors.js";

// Returns an error message, or null when the (possibly partial) body is valid.
const validateEmployee = (b, { requireAll }) => {
  if (requireAll || b.employeeNumber !== undefined) {
    if (isBlank(b.employeeNumber)) return "Employee number is required";
  }
  if (requireAll || b.firstName !== undefined) {
    if (isBlank(b.firstName)) return "First name is required";
  }
  if (requireAll || b.lastName !== undefined) {
    if (isBlank(b.lastName)) return "Last name is required";
  }
  if (b.email !== undefined && b.email !== "" && b.email !== null && !/^\S+@\S+\.\S+$/.test(b.email)) {
    return "Email is not valid";
  }
  if (b.hireDate !== undefined && b.hireDate !== "" && Number.isNaN(new Date(b.hireDate).getTime())) {
    return "Hire date is not valid";
  }
  if (b.baseSalary !== undefined && b.baseSalary !== "") {
    const n = Number(b.baseSalary);
    if (!Number.isFinite(n) || n < 0) return "Base salary must be a number of 0 or more";
  }
  if (b.taxRate !== undefined && b.taxRate !== "") {
    const n = Number(b.taxRate);
    if (!Number.isFinite(n) || n < 0 || n > 100) return "Tax rate must be between 0 and 100";
  }
  if (b.isActive !== undefined && typeof b.isActive !== "boolean") return "isActive must be true or false";
  return null;
};

/* Create Employee */
const createEmployee = async (req, res) => {
  try {
    const problem = validateEmployee(req.body, { requireAll: true });
    if (problem) return res.status(400).json({ message: problem });

    const employee = await Employee.create(req.body);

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
    const { baseSalary, ...changes } = req.body;

    const problem = validateEmployee(changes, { requireAll: false });
    if (problem) return res.status(400).json({ message: problem });

    const employee = await Employee.update(req.params.id, changes);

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
