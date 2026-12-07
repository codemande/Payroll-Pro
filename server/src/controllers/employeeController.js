import Employee from "../models/Employee.model.js";

/* Create Employee */
const createEmployee = async (req, res) => {
  try {
    const employee = await Employee.create(req.body);

    res.status(201).json(employee);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

/* Get all Employee */
const getEmployees = async (req, res) => {
  try {
    res.json(await Employee.find());
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

/* Get Specific Employee */
const getEmployeeById = async (req, res) => {
  try {
    const employee = await Employee.findById(req.params.id);

    if (!employee) {
      return res.status(404).json({ message: "Employee not found" });
    }

    res.json(employee);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

/* Update Employee */
const updateEmployee = async (req, res) => {
  try {
    const employee = await Employee.update(req.params.id, req.body);

    if (!employee) {
      return res.status(404).json({ message: "Employee not found" });
    }

    res.json(employee);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

/* Delete Employee */
const deleteEmployee = async (req, res) => {
  try {
    await Employee.remove(req.params.id);

    res.json({ message: "Employee deleted" });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export { createEmployee, getEmployees, getEmployeeById, updateEmployee, deleteEmployee };
