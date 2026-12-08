import Employee from "../models/Employee.model.js";
import { syncEmployeeSalary } from "../utils/salarySync.js";
import { sendDbError } from "../utils/httpErrors.js";
import { validate } from "../utils/validators.js";
import { employeeSchema } from "../utils/schemas.js";
import { parseListQuery, runList } from "../utils/listQuery.js";
import { employeeSpec } from "../utils/listSpecs.js";
import { parseBulkRequest, selectTargets, bulkResult, inChunks } from "../utils/bulk.js";
import { recordAudit, diff, snap, employeeLabel as auditLabel, fieldList, newBatchId } from "../utils/audit.js";

/* Create Employee */
const createEmployee = async (req, res) => {
  try {
    const parsed = validate(req.body, employeeSchema);
    if (parsed.error) return res.status(400).json({ message: parsed.error });

    const employee = await Employee.create(parsed.value);

    await recordAudit(req, {
      action: "employee.create", entityType: "employee", entityId: employee.id, entityLabel: auditLabel(employee), employeeId: employee.id,
      summary: `Added employee ${auditLabel(employee)}`, changes: diff(null, snap.employee(employee)),
    });
    res.status(201).json(employee);
  } catch (error) {
    sendDbError(res, error, "Failed to create employee", "An employee with that number");
  }
};

/* Get Employees
   No query params: every employee (dropdowns, dashboards). With q / status / positionId / department / hiredFrom /
   hiredTo / sort / dir, they are filtered and sorted; with page or pageSize the answer is { items, total, page, pageSize, pages }. */
const getEmployees = async (req, res) => {
  try {
    const parsed = parseListQuery(req.query, employeeSpec);
    if (parsed.error) return res.status(400).json({ message: parsed.error });
    res.json(runList(await Employee.find(), parsed.value, employeeSpec));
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

    const before = await Employee.findById(req.params.id);
    const employee = await Employee.update(req.params.id, parsed.value);

    if (!employee) {
      return res.status(404).json({ message: "Employee not found" });
    }

    const changed = diff(snap.employee(before), snap.employee(employee));
    const keys = Object.keys(changed);
    if (keys.length > 0) {
      const toggle = keys.length === 1 && keys[0] === "isActive";
      await recordAudit(req, {
        action: toggle ? (employee.isActive ? "employee.reactivate" : "employee.deactivate") : "employee.update",
        entityType: "employee", entityId: employee.id, entityLabel: auditLabel(employee), employeeId: employee.id,
        summary: toggle ? `${employee.isActive ? "Reactivated" : "Deactivated"} ${auditLabel(employee)}` : `Edited ${auditLabel(employee)}: ${fieldList(changed)}`,
        changes: changed,
      });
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

    await recordAudit(req, {
      action: "employee.delete", entityType: "employee", entityId: employee.id, entityLabel: auditLabel(employee), employeeId: employee.id,
      summary: `Deleted employee ${auditLabel(employee)} (with their deductions and salary history)`, changes: diff(snap.employee(employee), null),
    });
    res.json({ message: "Employee deleted" });
  } catch (error) {
    sendDbError(res, error, "Failed to delete employee");
  }
};

const employeeLabel = (e) => `${e.firstName} ${e.lastName}`.trim() + (e.employeeNumber ? ` (#${e.employeeNumber})` : "");

/* Bulk actions: POST /api/employees/bulk
   { action: "deactivate" | "reactivate" | "delete", ids: [...] | matching: { ...list filters } }
   Delete follows the single-delete rule (inactive employees only); active ones are skipped and reported. */
const bulkEmployees = async (req, res) => {
  try {
    const request = parseBulkRequest(req.body, { actions: ["deactivate", "reactivate", "delete"], spec: employeeSpec });
    if (request.error) return res.status(400).json({ message: request.error });
    const { action, target } = request;

    const picked = selectTargets(await Employee.find(), target, employeeSpec);
    if (picked.error) return res.status(400).json({ message: picked.error });

    const eligible = [];
    const skipped = [];
    for (const e of picked.rows) {
      if (action === "deactivate" && !e.isActive) skipped.push({ id: e.id, label: employeeLabel(e), reason: "Already inactive", code: "NO_CHANGE" });
      else if (action === "reactivate" && e.isActive) skipped.push({ id: e.id, label: employeeLabel(e), reason: "Already active", code: "NO_CHANGE" });
      else if (action === "delete" && e.isActive) {
        skipped.push({ id: e.id, label: employeeLabel(e), reason: "Still active. Deactivate first; deleting removes their deductions and salary history", code: "ACTIVE" });
      } else eligible.push(e);
    }

    const { ok, failed } = await inChunks(
      eligible.map((e) => e.id),
      (ids) => (action === "delete" ? Employee.removeMany(ids) : Employee.setActiveMany(ids, action === "reactivate")),
    );
    const okSet = new Set(ok);
    for (const f of failed) {
      for (const id of f.ids) {
        const e = eligible.find((x) => x.id === id);
        skipped.push({ id, label: employeeLabel(e), reason: "Could not be saved. Try again", code: "FAILED" });
      }
    }

    const batchId = newBatchId();
    await recordAudit(
      req,
      eligible.filter((e) => okSet.has(e.id)).map((e) => ({
        action: { deactivate: "employee.deactivate", reactivate: "employee.reactivate", delete: "employee.delete" }[action],
        entityType: "employee", entityId: e.id, entityLabel: auditLabel(e), employeeId: e.id,
        summary: `${{ deactivate: "Deactivated", reactivate: "Reactivated", delete: "Deleted" }[action]} ${auditLabel(e)} (bulk action)`,
        changes: action === "delete" ? diff(snap.employee(e), null) : { isActive: { from: e.isActive, to: action === "reactivate" } },
        metadata: { bulk: true, batchId },
      }))
    );

    res.json(
      bulkResult({
        action,
        requested: picked.rows.length,
        succeeded: eligible.filter((e) => okSet.has(e.id)).map((e) => ({ id: e.id, label: employeeLabel(e) })),
        skipped,
        missing: picked.missing,
        verb: { deactivate: "Deactivated", reactivate: "Reactivated", delete: "Deleted" }[action],
        noun: "employee",
        nouns: "employees",
      })
    );
  } catch (error) {
    sendDbError(res, error, "Failed to update the selected employees");
  }
};

export { createEmployee, getEmployees, getEmployeeById, updateEmployee, deleteEmployee, bulkEmployees };
