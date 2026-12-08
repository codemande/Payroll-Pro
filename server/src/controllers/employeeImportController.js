// Employee import. Two routes (admin and HR only, see routes/employeeRoutes.js):
//   POST /api/employees/import/preview   checks every row and says what WOULD happen. Saves nothing.
//   POST /api/employees/import           checks again (the file may have changed nothing, but the database may have) and saves.
// Both take { rows: [...], options: { onExisting: "skip" | "update", onError: "skip" | "stop" }, fileName }.
import Employee from "../models/Employee.model.js";
import Position from "../models/Position.model.js";
import SalaryHistory from "../models/SalaryHistory.model.js";
import { syncEmployeeSalary } from "../utils/salarySync.js";
import { sendDbError } from "../utils/httpErrors.js";
import { parseImportRequest, planImport, publicRow, pool } from "../utils/employeeImport.js";
import { recordAudit, diff, snap, employeeLabel as auditLabel, money, newBatchId } from "../utils/audit.js";

const CHUNK = 100; // employees per insert statement
const PARALLEL = 6; // updates at the same time

const load = async (options, rows) => {
  const [employees, positions] = await Promise.all([Employee.find(), Position.find()]);
  return planImport({ rows, employees, positions, options });
};

const dbMessage = (error) =>
  error?.code === "23505" ? "An employee with that number already exists" : error?.code === "22P02" || error?.code === "22003" ? "A value has an invalid format" : "Could not be saved. Try again";

/* Preview: nothing is written. */
const previewEmployeeImport = async (req, res) => {
  try {
    const request = parseImportRequest(req.body);
    if (request.error) return res.status(400).json({ message: request.error });

    const plan = await load(request.options, request.rows);
    res.json({ counts: plan.counts, rows: plan.rows.map(publicRow) });
  } catch (error) {
    sendDbError(res, error, "Failed to check the file");
  }
};

/* Import. "stop" saves nothing at all when any row has a problem; "skip" saves the good rows and reports the rest. */
const importEmployees = async (req, res) => {
  try {
    const request = parseImportRequest(req.body);
    if (request.error) return res.status(400).json({ message: request.error });
    const { options, fileName } = request;

    const plan = await load(options, request.rows);
    const result = { created: 0, updated: 0, skipped: 0, errors: 0, stopped: false };
    const outcome = new Map(); // row number -> { status, message }

    const problems = plan.rows.filter((p) => p.status === "error");
    if (problems.length > 0 && options.onError === "stop") {
      // Nothing is saved: every row is reported as it was checked
      result.stopped = true;
      result.errors = problems.length;
      result.skipped = plan.rows.filter((p) => p.status === "skip").length;
      return res.json({
        ...result,
        message: `Nothing was imported: ${problems.length} row${problems.length === 1 ? " has" : "s have"} problems. Fix them and upload again, or choose to skip rows with problems.`,
        rows: plan.rows.map((p) => ({ ...publicRow(p), result: p.status === "error" ? "error" : "not imported" })),
      });
    }

    const batchId = newBatchId();
    const entries = [];
    const audit = (e) => entries.push({ ...e, metadata: { ...(e.metadata ?? {}), import: true, batchId } });

    // ---- creates: in chunks, one statement each; a chunk that fails is retried row by row so one bad row spoils nothing else
    const toCreate = plan.rows.filter((p) => p.status === "create");
    const createdBy = new Map();
    const body = (p) => ({
      employeeNumber: p.clean.employeeNumber, firstName: p.clean.firstName, lastName: p.clean.lastName,
      email: p.clean.email ?? "", phone: p.clean.phone ?? "", position: p.clean.position ?? null,
      hireDate: p.clean.hireDate ?? new Date().toISOString().slice(0, 10), isActive: p.clean.isActive ?? true,
      baseSalary: p.clean.baseSalary ?? 0, taxRate: p.clean.taxRate ?? 0,
    });
    for (let i = 0; i < toCreate.length; i += CHUNK) {
      const chunk = toCreate.slice(i, i + CHUNK);
      try {
        const made = await Employee.createMany(chunk.map(body));
        made.forEach((e) => createdBy.set(e.employeeNumber.toLowerCase(), e));
        chunk.forEach((p) => outcome.set(p.row, { status: "created" }));
      } catch {
        const singles = await pool(chunk, PARALLEL, async (p) => (await Employee.createMany([body(p)]))[0]);
        singles.forEach((r, k) => {
          const p = chunk[k];
          if (r.error) outcome.set(p.row, { status: "error", message: dbMessage(r.error) });
          else {
            createdBy.set(r.value.employeeNumber.toLowerCase(), r.value);
            outcome.set(p.row, { status: "created" });
          }
        });
      }
    }
    for (const p of toCreate) {
      const e = createdBy.get(p.clean.employeeNumber.toLowerCase());
      if (e && outcome.get(p.row)?.status === "created") {
        result.created += 1;
        audit({
          action: "employee.create", entityType: "employee", entityId: e.id, entityLabel: auditLabel(e), employeeId: e.id,
          summary: `Added employee ${auditLabel(e)} (imported from a file)`, changes: diff(null, snap.employee(e)),
        });
      }
    }

    // ---- updates: one by one (each may need its own salary history record)
    const toUpdate = plan.rows.filter((p) => p.status === "update");
    const updates = await pool(toUpdate, PARALLEL, async (p) => {
      const id = p.existing.id;
      const before = await Employee.findById(id);
      if (!before) throw Object.assign(new Error("gone"), { gone: true });
      const fields = {};
      for (const f of ["firstName", "lastName", "email", "phone", "position", "hireDate", "isActive"]) if (p.clean[f] !== undefined) fields[f] = p.clean[f];
      if (p.clean.taxRate !== undefined) fields.taxRate = p.clean.taxRate;
      const after = Object.keys(fields).length ? await Employee.update(id, fields) : before;

      // Salaries follow the normal rule: a change is a salary history record (effective today) and the stored salary is synced from it
      let salary = null;
      if (p.clean.baseSalary !== undefined && p.clean.baseSalary !== before.baseSalary) {
        salary = await SalaryHistory.create({
          employeeId: id, previousSalary: before.baseSalary, newSalary: p.clean.baseSalary,
          effectiveDate: new Date().toISOString(), reason: "Imported from file",
        });
        await syncEmployeeSalary(id);
      }
      return { before, after: salary ? await Employee.findById(id) : after, salary };
    });
    toUpdate.forEach((p, k) => {
      const r = updates[k];
      if (r.error) {
        outcome.set(p.row, { status: "error", message: r.error.gone ? "This employee no longer exists" : dbMessage(r.error) });
        return;
      }
      const { before, after, salary } = r.value;
      outcome.set(p.row, { status: "updated" });
      result.updated += 1;
      const changed = diff(snap.employee(before), snap.employee(after));
      if (Object.keys(changed).length > 0) {
        audit({
          action: "employee.update", entityType: "employee", entityId: after.id, entityLabel: auditLabel(after), employeeId: after.id,
          summary: `Edited ${auditLabel(after)} (imported from a file): ${p.changes.map((c) => c.label).join(", ")}`, changes: changed,
        });
      }
      if (salary) {
        audit({
          action: "salary.add", entityType: "salary", entityId: salary.id, entityLabel: auditLabel(after), employeeId: after.id,
          summary: `Salary of ${auditLabel(after)} set to ${money(salary.newSalary)} (was ${money(salary.previousSalary)}), effective ${String(salary.effectiveDate).slice(0, 10)} (imported from a file)`,
          changes: diff(null, snap.salary(salary)),
        });
      }
    });

    // ---- tally
    for (const p of plan.rows) {
      const o = outcome.get(p.row);
      if (p.status === "skip") result.skipped += 1;
      else if (p.status === "error" || o?.status === "error") result.errors += 1;
    }

    const summary = `Imported employees${fileName ? ` from "${fileName}"` : ""}: ${result.created} added, ${result.updated} updated, ${result.skipped} skipped, ${result.errors} with problems`;
    await recordAudit(req, [
      {
        action: "employee.import", entityType: "employee", entityId: null, entityLabel: fileName || null, summary,
        metadata: { import: true, batchId, fileName: fileName || null, ...result, onExisting: options.onExisting, onError: options.onError, rows: plan.rows.length },
      },
      ...entries,
    ]);

    res.json({
      ...result,
      message: summary.replace(/^Imported employees/, "Import finished"),
      rows: plan.rows.map((p) => {
        const o = outcome.get(p.row);
        const pub = publicRow(p);
        if (o?.status === "error") return { ...pub, status: "error", errors: [...pub.errors, o.message], result: "error" };
        return { ...pub, result: o?.status ?? (p.status === "skip" ? "skipped" : "error") };
      }),
    });
  } catch (error) {
    sendDbError(res, error, "Failed to import the file");
  }
};

export { previewEmployeeImport, importEmployees };
