import TaxRuleSet from "../models/TaxRuleSet.model.js";
import { sendDbError } from "../utils/httpErrors.js";
import { validateRuleSet, resolveRules } from "../utils/taxRules.js";
import { TAX_PRESETS, findPreset } from "../utils/taxPresets.js";
import { currentCompany } from "../config/companyContext.js";
import { computePayroll } from "../utils/payrollMath.js";
import { MONTHS_PER_YEAR } from "../config/payroll.js";
import { recordAudit, diff, snap, fieldList } from "../utils/audit.js";

const today = () => new Date().toISOString().slice(0, 10);

// GET /api/tax-rules -> every rule set (newest effective date first) and which one is in force today
const listRuleSets = async (req, res) => {
  try {
    const ruleSets = await TaxRuleSet.list();
    const current = resolveRules(ruleSets, new Date());
    res.json({
      monthsPerYear: MONTHS_PER_YEAR,
      currentId: current?.id ?? null,
      ruleSets: ruleSets.map((r) => ({ ...r, inEffect: r.id === current?.id })),
    });
  } catch (error) {
    sendDbError(res, error, "Failed to load tax rules");
  }
};

// GET /api/tax-rules/presets -> the starter examples
const listPresets = (req, res) => {
  res.json(TAX_PRESETS.map((p) => ({ key: p.key, label: p.label, summary: p.summary, ruleSet: p.ruleSet })));
};

const create = async (req, res) => {
  try {
    const parsed = validateRuleSet(req.body);
    if (parsed.error) return res.status(400).json({ message: parsed.error });
    const created = await TaxRuleSet.create(parsed.value);
    await recordAudit(req, {
      action: "tax_rule.create", entityType: "tax_rule", entityId: created.id, entityLabel: created.name,
      summary: `Added tax rule set ${created.name}`, changes: diff(null, snap.taxRule(created)),
    });
    res.status(201).json(created);
  } catch (error) {
    sendDbError(res, error, "Failed to create the tax rule set");
  }
};

// POST /api/tax-rules/from-preset { key, effectiveFrom? } -> a copy of an example, saved as INACTIVE so nothing changes until the admin turns it on
const createFromPreset = async (req, res) => {
  try {
    const preset = findPreset(req.body?.key);
    if (!preset) return res.status(400).json({ message: "Unknown preset" });
    const parsed = validateRuleSet({ ...preset.ruleSet, effectiveFrom: req.body?.effectiveFrom || today(), isActive: false });
    if (parsed.error) return res.status(400).json({ message: parsed.error });
    const created = await TaxRuleSet.create(parsed.value, { isExample: true, presetKey: preset.key });
    await recordAudit(req, {
      action: "tax_rule.create", entityType: "tax_rule", entityId: created.id, entityLabel: created.name,
      summary: `Added tax rule set ${created.name} from the "${preset.label}" example (inactive)`, changes: diff(null, snap.taxRule(created)), metadata: { preset: preset.key },
    });
    res.status(201).json(created);
  } catch (error) {
    sendDbError(res, error, "Failed to load the preset");
  }
};

const update = async (req, res) => {
  try {
    const existing = await TaxRuleSet.findById(req.params.id);
    if (!existing) return res.status(404).json({ message: "Tax rule set not found" });
    const parsed = validateRuleSet({ ...existing, ...req.body });
    if (parsed.error) return res.status(400).json({ message: parsed.error });
    const updated = await TaxRuleSet.update(existing.id, parsed.value);
    const changes = diff(snap.taxRule(existing), snap.taxRule(updated));
    if (Object.keys(changes).length > 0) {
      await recordAudit(req, {
        action: "tax_rule.update", entityType: "tax_rule", entityId: updated.id, entityLabel: updated.name,
        summary: `Edited tax rule set ${updated.name}: ${fieldList(changes)}`, changes,
      });
    }
    res.json(updated);
  } catch (error) {
    sendDbError(res, error, "Failed to update the tax rule set");
  }
};

// Deleting is safe for past pay: locked payroll runs hold their own copy of the rules.
const remove = async (req, res) => {
  try {
    const existing = await TaxRuleSet.findById(req.params.id);
    if (!(await TaxRuleSet.remove(req.params.id))) return res.status(404).json({ message: "Tax rule set not found" });
    await recordAudit(req, {
      action: "tax_rule.delete", entityType: "tax_rule", entityId: req.params.id, entityLabel: existing?.name ?? null,
      summary: `Deleted tax rule set ${existing?.name ?? ""}`.trim(), changes: diff(snap.taxRule(existing), null),
    });
    res.json({ message: "Tax rule set deleted" });
  } catch (error) {
    sendDbError(res, error, "Failed to delete the tax rule set");
  }
};

// POST /api/tax-rules/preview { ruleSet: {...} | id, monthlySalary, taxRate? } -> a sample payslip (nothing is saved)
const preview = async (req, res) => {
  try {
    const salary = Number(req.body?.monthlySalary);
    if (!Number.isFinite(salary) || salary < 0 || salary > 999999999999) {
      return res.status(400).json({ message: "Monthly salary must be a number of 0 or more" });
    }
    let rules;
    if (req.body?.ruleSet) {
      const parsed = validateRuleSet({ effectiveFrom: today(), ...req.body.ruleSet });
      if (parsed.error) return res.status(400).json({ message: parsed.error });
      rules = parsed.value;
    } else {
      rules = await TaxRuleSet.findById(req.body?.id);
      if (!rules) return res.status(404).json({ message: "Tax rule set not found" });
    }
    const rate = Number(req.body?.taxRate ?? 0);
    const p = computePayroll({ baseSalary: salary, taxRate: Number.isFinite(rate) ? rate : 0, asOf: new Date(), monthsPerYear: MONTHS_PER_YEAR, rules, decimals: currentCompany()?.decimals ?? 2 });
    res.json({ monthly: p.monthly, yearly: p.yearly, monthsPerYear: p.monthsPerYear });
  } catch (error) {
    sendDbError(res, error, "Failed to preview the rules");
  }
};

export { listRuleSets, listPresets, create, createFromPreset, update, remove, preview };
