import Employee from "../models/Employee.model.js";
import EmployeeDeduction from "../models/EmployeeDeduction.model.js";
import SalaryHistory from "../models/SalaryHistory.model.js";
import PayrollRun from "../models/PayrollRun.model.js";
import User from "../models/User.model.js";
import TaxRuleSet from "../models/TaxRuleSet.model.js";
import { resolveRules } from "../utils/taxRules.js";
import { isUuid } from "../config/db.js";
import { MONTHS_PER_YEAR } from "../config/payroll.js";
import { buildRunSnapshot, parseRunPeriod } from "../utils/payrollRun.js";
import { sendDbError } from "../utils/httpErrors.js";
import { loadAttendanceLookup } from "../utils/attendanceLoader.js";
import { parseListQuery, runList } from "../utils/listQuery.js";
import { payrollRunSpec, payrollLineSpec } from "../utils/listSpecs.js";
import { parseBulkRequest, selectTargets, bulkResult } from "../utils/bulk.js";
import { recordAudit, monthLabel, money, newBatchId } from "../utils/audit.js";
import ExchangeRate from "../models/ExchangeRate.model.js";
import { currentCompany } from "../config/companyContext.js";
import { notifyRunLocked } from "../utils/notify.js";

const LOCKED_MESSAGE = "This payroll run is locked. Locked runs can never be changed or deleted.";

// The database also refuses writes to a locked run (trigger, error code P0001); show that as a 409 too.
const fail = (res, error, fallback) => {
  if (error?.code === "P0001") return res.status(409).json({ message: LOCKED_MESSAGE, code: "RUN_LOCKED" });
  return sendDbError(res, error, fallback, "A payroll run for that month");
};

const whoIs = async (reqUser) => {
  const user = await User.findById(reqUser.id).catch(() => null);
  return { id: reqUser.id, email: user?.email ?? null };
};

const takeSnapshot = async (asOf) => {
  const period = asOf.toISOString().slice(0, 7);
  const [employees, deductions, salaryHistory, attendanceLookup, ruleSets] = await Promise.all([
    Employee.find(),
    EmployeeDeduction.findAllActive(),
    SalaryHistory.findAll(),
    loadAttendanceLookup(period),
    TaxRuleSet.list(),
  ]);
  // The rule set in force for that month is copied onto the run, so later edits to the rules never change it.
  const rules = resolveRules(ruleSets, asOf);
  return buildRunSnapshot({ employees, deductions, salaryHistory, asOf, monthsPerYear: MONTHS_PER_YEAR, attendanceLookup, rules, decimals: currentCompany()?.decimals ?? 2 });
};

// GET /api/payroll/runs[?q=&status=&from=YYYY-MM&to=YYYY-MM&sort=&dir=&page=&pageSize=]
const listRuns = async (req, res) => {
  try {
    const parsed = parseListQuery(req.query, payrollRunSpec);
    if (parsed.error) return res.status(400).json({ message: parsed.error });
    res.json(runList(await PayrollRun.list(), parsed.value, payrollRunSpec));
  } catch (error) {
    fail(res, error, "Failed to load payroll runs");
  }
};

// GET /api/payroll/runs/:id -> the run plus every payslip line
const getRun = async (req, res) => {
  try {
    const run = await PayrollRun.findById(req.params.id);
    if (!run) return res.status(404).json({ message: "Payroll run not found" });
    res.json({ ...run, lines: await PayrollRun.lines(run.id) });
  } catch (error) {
    fail(res, error, "Failed to load the payroll run");
  }
};

// GET /api/payroll/runs/:id/lines[?q=&position=&absence=yes|no&sort=&dir=&page=&pageSize=]
// The payslip lines of one run, searchable and pageable. GET /runs/:id still returns every line (payslip PDFs and CSV).
const getRunLines = async (req, res) => {
  try {
    const parsed = parseListQuery(req.query, payrollLineSpec);
    if (parsed.error) return res.status(400).json({ message: parsed.error });
    const run = await PayrollRun.findById(req.params.id);
    if (!run) return res.status(404).json({ message: "Payroll run not found" });
    const listed = runList(await PayrollRun.lines(run.id), parsed.value, payrollLineSpec);
    res.json(Array.isArray(listed) ? { run, lines: listed } : { run, ...listed });
  } catch (error) {
    fail(res, error, "Failed to load the payroll run lines");
  }
};

// POST /api/payroll/runs { period: "YYYY-MM" } -> creates a DRAFT run (one per month)
const createRun = async (req, res) => {
  try {
    const period = parseRunPeriod(req.body?.period);
    if (period.error) return res.status(400).json({ message: period.error });
    const key = period.value.toISOString().slice(0, 7);

    const existing = await PayrollRun.findByPeriod(key);
    if (existing) {
      return res.status(409).json({
        message: `A payroll run for ${key} already exists (${existing.status}).`,
        code: "RUN_EXISTS",
        runId: existing.id,
      });
    }

    const snapshot = await takeSnapshot(period.value);
    if (snapshot.lines.length === 0) {
      return res.status(400).json({ message: `There are no active employees to pay for ${key}.` });
    }

    const run = await PayrollRun.create({ period: key, snapshot, monthsPerYear: MONTHS_PER_YEAR, user: await whoIs(req.user) });
    await recordAudit(req, {
      action: "payroll_run.create", entityType: "payroll_run", entityId: run.id, entityLabel: monthLabel(key),
      summary: `Created the draft payroll run for ${monthLabel(key)} (${snapshot.lines.length} employees)`,
      metadata: { period: key, employees: snapshot.lines.length },
    });
    res.status(201).json({ ...run, lines: await PayrollRun.lines(run.id) });
  } catch (error) {
    fail(res, error, "Failed to create the payroll run");
  }
};

// POST /api/payroll/runs/:id/recalculate -> draft only: refresh the snapshot with today's data
const recalculateRun = async (req, res) => {
  try {
    const run = await PayrollRun.findById(req.params.id);
    if (!run) return res.status(404).json({ message: "Payroll run not found" });
    if (run.status !== "draft") return res.status(409).json({ message: LOCKED_MESSAGE, code: "RUN_LOCKED" });

    const [y, m] = run.period.split("-").map(Number);
    const snapshot = await takeSnapshot(new Date(Date.UTC(y, m - 1, 15)));
    if (snapshot.lines.length === 0) {
      return res.status(400).json({ message: `There are no active employees to pay for ${run.period}.` });
    }
    const updated = await PayrollRun.recalculate(run.id, { snapshot, monthsPerYear: MONTHS_PER_YEAR });
    if (!updated) return res.status(409).json({ message: LOCKED_MESSAGE, code: "RUN_LOCKED" });
    await recordAudit(req, {
      action: "payroll_run.recalculate", entityType: "payroll_run", entityId: run.id, entityLabel: monthLabel(run.period),
      summary: `Recalculated the draft payroll run for ${monthLabel(run.period)} (${snapshot.lines.length} employees)`,
      metadata: { period: run.period, employees: snapshot.lines.length },
    });
    res.json({ ...updated, lines: await PayrollRun.lines(updated.id) });
  } catch (error) {
    fail(res, error, "Failed to recalculate the payroll run");
  }
};

// POST /api/payroll/runs/:id/lock -> draft -> locked, permanently
const lockRun = async (req, res) => {
  try {
    if (!isUuid(req.params.id)) return res.status(404).json({ message: "Payroll run not found" });
    // The administrator's exchange rates are copied onto the run when it is locked, so later rate changes never alter it.
    const locked = await PayrollRun.lock(req.params.id, await whoIs(req.user), await ExchangeRate.mapFor(req.company.id));
    if (!locked) {
      const run = await PayrollRun.findById(req.params.id);
      if (!run) return res.status(404).json({ message: "Payroll run not found" });
      return res.status(409).json({ message: "This payroll run is already locked.", code: "RUN_LOCKED" });
    }
    await recordAudit(req, {
      action: "payroll_run.lock", entityType: "payroll_run", entityId: locked.id, entityLabel: monthLabel(locked.period),
      summary: `Locked the payroll run for ${monthLabel(locked.period)}. It can never be changed again`,
      metadata: { period: locked.period, employees: locked.employeeCount ?? locked.totals?.employees ?? null, totalNet: locked.totals?.net ?? null },
    });
    await notifyRunLocked({ run: locked, actorUserId: req.user.id, actorEmail: locked.lockedBy });
    res.json({ ...locked, lines: await PayrollRun.lines(locked.id) });
  } catch (error) {
    fail(res, error, "Failed to lock the payroll run");
  }
};

// DELETE /api/payroll/runs/:id -> draft only
const deleteRun = async (req, res) => {
  try {
    const draft = await PayrollRun.findById(req.params.id);
    if (await PayrollRun.removeDraft(req.params.id)) {
      await recordAudit(req, {
        action: "payroll_run.delete", entityType: "payroll_run", entityId: req.params.id, entityLabel: draft ? monthLabel(draft.period) : null,
        summary: `Deleted the draft payroll run${draft ? ` for ${monthLabel(draft.period)}` : ""}`, metadata: { period: draft?.period ?? null },
      });
      return res.json({ message: "Draft payroll run deleted" });
    }
    const run = await PayrollRun.findById(req.params.id);
    if (!run) return res.status(404).json({ message: "Payroll run not found" });
    return res.status(409).json({ message: LOCKED_MESSAGE, code: "RUN_LOCKED" });
  } catch (error) {
    fail(res, error, "Failed to delete the payroll run");
  }
};

// GET /api/payroll/payslips?period=YYYY-MM -> every payslip of a month, ready for one bulk PDF.
// Locked month: the stored snapshot (source "locked"). Draft run or no run: calculated live and NOT saved
// (source "live"), so the PDF is marked DRAFT PREVIEW. Does not need a run to exist.
const getMonthPayslips = async (req, res) => {
  try {
    const period = parseRunPeriod(req.query.period);
    if (period.error) return res.status(400).json({ message: period.error });
    const key = period.value.toISOString().slice(0, 7);

    const run = await PayrollRun.findByPeriod(key);
    if (run?.status === "locked") {
      return res.json({ source: "locked", period: key, run, lines: await PayrollRun.lines(run.id) });
    }
    const snapshot = await takeSnapshot(period.value);
    res.json({
      source: "live",
      period: key,
      run: { status: "draft", period: key, lockedAt: null },
      lines: snapshot.lines.map((l, i) => ({ id: `live-${i}`, ...l })),
    });
  } catch (error) {
    fail(res, error, "Failed to load payslips");
  }
};

const monthName = (period) => new Date(`${period}-15T00:00:00Z`).toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });

// POST /api/payroll/runs/bulk { action: "delete", ids | matching }  (drafts only)
// A LOCKED run is never touched: it is skipped with code RUN_LOCKED, here and, as a second line of defence, by the
// database triggers (which would raise P0001 even if this check were bypassed).
const bulkRuns = async (req, res) => {
  try {
    const request = parseBulkRequest(req.body, { actions: ["delete"], spec: payrollRunSpec });
    if (request.error) return res.status(400).json({ message: request.error });

    const picked = selectTargets(await PayrollRun.list(), request.target, payrollRunSpec);
    if (picked.error) return res.status(400).json({ message: picked.error });

    const succeeded = [];
    const skipped = [];
    for (const run of picked.rows) {
      const label = monthName(run.period);
      if (run.status === "locked") {
        skipped.push({ id: run.id, label, reason: "Locked runs can never be deleted", code: "RUN_LOCKED" });
        continue;
      }
      try {
        if (await PayrollRun.removeDraft(run.id)) succeeded.push({ id: run.id, label });
        else skipped.push({ id: run.id, label, reason: "It was locked or removed just now", code: "RUN_LOCKED" });
      } catch (error) {
        if (error?.code === "P0001") skipped.push({ id: run.id, label, reason: "Locked runs can never be deleted", code: "RUN_LOCKED" });
        else throw error;
      }
    }

    const batchId = newBatchId();
    await recordAudit(
      req,
      succeeded.map((s) => ({
        action: "payroll_run.delete", entityType: "payroll_run", entityId: s.id, entityLabel: s.label,
        summary: `Deleted the draft payroll run for ${s.label} (bulk action)`, metadata: { bulk: true, batchId },
      }))
    );

    res.json(
      bulkResult({
        action: "delete",
        requested: picked.rows.length,
        succeeded,
        skipped,
        missing: picked.missing,
        verb: "Deleted",
        noun: "draft run",
        nouns: "draft runs",
      })
    );
  } catch (error) {
    fail(res, error, "Failed to delete the selected payroll runs");
  }
};

export { takeSnapshot, getMonthPayslips, listRuns, getRun, getRunLines, createRun, recalculateRun, lockRun, deleteRun, bulkRuns };
