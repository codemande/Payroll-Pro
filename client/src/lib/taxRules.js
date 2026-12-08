// Pure helpers for the tax rules screens and the payslip wording (no React), so they can be unit tested.
// The server does all the maths; this file only builds forms, mirrors the server's checks for fast feedback and words labels.

export const TAX_METHODS = [
  { value: "none", label: "No income tax", hint: "Only statutory deductions are taken." },
  { value: "employee_rate", label: "Each employee's own rate", hint: "Uses the tax rate saved on every employee (the original behaviour)." },
  { value: "flat", label: "Flat rate", hint: "One rate for everyone, after the tax-free allowance." },
  { value: "progressive", label: "Progressive bands", hint: "Each slice of yearly income is taxed at its own rate." },
];
export const methodLabel = (m) => TAX_METHODS.find((t) => t.value === m)?.label ?? "Income tax";

// ---------- wording on payslips, screens and CSV ----------

const pct = (n) => `${Number(n)}%`;

// A deduction line. Statutory fixed amounts have no percentage.
export const deductionLabel = (d) => {
  const name = d.name || "Deduction";
  if (d.percentage === null || d.percentage === undefined || Number.isNaN(Number(d.percentage))) return name;
  return `${name} (${pct(d.percentage)})`;
};

// The income tax line. taxDetail comes from the server (live or from a locked run); older locked runs have none.
export const taxLabel = ({ taxDetail, taxRate, tax = 0 } = {}) => {
  const m = taxDetail?.method;
  if (m === "flat") return `Income tax (${pct(taxDetail.rate ?? 0)} flat)`;
  if (m === "progressive") {
    const base = Number(taxDetail.taxableIncome) || 0;
    return base > 0 && tax > 0 ? `Income tax (progressive, ${(Math.round((tax / base) * 1000) / 10).toString()}% effective)` : "Income tax (progressive)";
  }
  if (m === "employee_rate") return `Income tax (${pct(taxDetail.rate ?? taxRate ?? 0)})`;
  if (m === "none") return "Income tax";
  return `Tax (${pct(taxRate ?? 0)})`;
};

export const employerLabel = (c) => deductionLabel(c);

// ---------- the edit form ----------

const today = () => new Date().toISOString().slice(0, 10);
const str = (v) => (v === null || v === undefined ? "" : String(v));

export const blankContribution = () => ({ name: "", type: "percentage", employeeValue: "", employerValue: "", baseCap: "", reducesTaxableIncome: false });

export const blankRuleSet = () => ({
  name: "",
  description: "",
  effectiveFrom: today(),
  isActive: true,
  taxMethod: "flat",
  flatRate: "",
  annualAllowance: "",
  brackets: [
    { to: "", rate: "" },
    { to: "", rate: "" },
  ],
  contributions: [],
});

// A rule set from the server -> form strings. Bands keep only "up to" and rate (the start is the previous band's end).
export const ruleSetToForm = (rs) => ({
  name: rs.name,
  description: str(rs.description),
  effectiveFrom: String(rs.effectiveFrom).slice(0, 10),
  isActive: rs.isActive !== false,
  taxMethod: rs.taxMethod,
  flatRate: rs.taxMethod === "flat" ? str(rs.flatRate) : "",
  annualAllowance: Number(rs.annualAllowance) ? str(rs.annualAllowance) : "",
  brackets: rs.brackets?.length ? rs.brackets.map((b) => ({ to: str(b.to), rate: str(b.rate) })) : blankRuleSet().brackets,
  contributions: (rs.contributions || []).map((c) => ({
    name: c.name,
    type: c.type,
    employeeValue: str(c.employeeValue),
    employerValue: str(c.employerValue),
    baseCap: str(c.baseCap),
    reducesTaxableIncome: !!c.reducesTaxableIncome,
  })),
});

const n = (v) => (v === "" || v === null || v === undefined ? NaN : Number(v));

// Form -> what the API takes. Band starts are worked out here so the admin never types them.
export const formToPayload = (f) => {
  const progressive = f.taxMethod === "progressive";
  let prev = 0;
  const brackets = progressive
    ? f.brackets.map((b, i) => {
        const last = i === f.brackets.length - 1;
        const out = { from: prev, to: last ? null : n(b.to), rate: n(b.rate) };
        prev = out.to;
        return out;
      })
    : [];
  return {
    name: f.name.trim(),
    description: f.description.trim() || null,
    effectiveFrom: f.effectiveFrom,
    isActive: f.isActive,
    taxMethod: f.taxMethod,
    flatRate: f.taxMethod === "flat" ? n(f.flatRate) : 0,
    annualAllowance: f.taxMethod === "flat" || progressive ? (f.annualAllowance === "" ? 0 : n(f.annualAllowance)) : 0,
    brackets,
    contributions: f.contributions.map((c) => ({
      name: c.name.trim(),
      type: c.type,
      employeeValue: c.employeeValue === "" ? 0 : n(c.employeeValue),
      employerValue: c.employerValue === "" ? 0 : n(c.employerValue),
      baseCap: c.type === "percentage" && c.baseCap !== "" ? n(c.baseCap) : null,
      reducesTaxableIncome: !!c.reducesTaxableIncome,
    })),
  };
};

const badRate = (v) => !Number.isFinite(n(v)) || n(v) < 0 || n(v) > 100;

// Mirrors the server's checks (utils/taxRules.js validateRuleSet) so most mistakes show before saving. "" means fine.
export const validateRuleSetForm = (f) => {
  if (!f.name.trim()) return "Give the rule set a name";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.effectiveFrom)) return "Choose the date the rules take effect";
  if (f.taxMethod === "flat" && badRate(f.flatRate)) return "Enter a flat rate between 0 and 100";
  if ((f.taxMethod === "flat" || f.taxMethod === "progressive") && f.annualAllowance !== "" && !(n(f.annualAllowance) >= 0)) {
    return "The tax-free allowance must be 0 or more";
  }
  if (f.taxMethod === "progressive") {
    if (f.brackets.length === 0) return "Add at least one tax band";
    let prev = 0;
    for (let i = 0; i < f.brackets.length; i++) {
      const b = f.brackets[i];
      const last = i === f.brackets.length - 1;
      if (badRate(b.rate)) return `Band ${i + 1}: enter a rate between 0 and 100`;
      if (!last) {
        if (!Number.isFinite(n(b.to))) return `Band ${i + 1}: enter where the band ends`;
        if (n(b.to) <= prev) return `Band ${i + 1}: must end above ${prev}`;
        prev = n(b.to);
      }
    }
  }
  const seen = new Set();
  for (let i = 0; i < f.contributions.length; i++) {
    const c = f.contributions[i];
    const where = c.name.trim() || `Statutory deduction ${i + 1}`;
    if (!c.name.trim()) return `Statutory deduction ${i + 1}: enter a name`;
    if (seen.has(c.name.trim().toLowerCase())) return `Two statutory deductions are both called "${c.name.trim()}"`;
    seen.add(c.name.trim().toLowerCase());
    for (const [key, label] of [["employeeValue", "employee share"], ["employerValue", "employer share"]]) {
      const v = c[key] === "" ? 0 : n(c[key]);
      if (!Number.isFinite(v) || v < 0 || (c.type === "percentage" && v > 100)) {
        return `${where}: the ${label} must be ${c.type === "percentage" ? "between 0 and 100" : "0 or more"}`;
      }
    }
    if (c.type === "percentage" && c.baseCap !== "" && !(n(c.baseCap) > 0)) return `${where}: the monthly cap must be above 0`;
  }
  return "";
};

// One line each for the rule set card.
export const summarizeRuleSet = (rs, fmt = (v) => String(v)) => {
  const lines = [];
  if (rs.taxMethod === "none") lines.push("No income tax");
  else if (rs.taxMethod === "employee_rate") lines.push("Income tax: each employee's own rate");
  else if (rs.taxMethod === "flat") lines.push(`Income tax: ${rs.flatRate}% flat`);
  else lines.push(`Income tax: ${rs.brackets.length} ${rs.brackets.length === 1 ? "band" : "bands"}, ${rs.brackets[0]?.rate}% to ${rs.brackets.at(-1)?.rate}%`);
  if (Number(rs.annualAllowance) > 0) lines.push(`Tax-free allowance: ${fmt(rs.annualAllowance)} a year`);
  for (const c of rs.contributions) {
    const part = (v) => (c.type === "percentage" ? `${v}%` : fmt(v));
    lines.push(`${c.name}: ${part(c.employeeValue)} employee, ${part(c.employerValue)} employer${c.baseCap ? `, on pay up to ${fmt(c.baseCap)} a month` : ""}`);
  }
  return lines;
};

// Band rows with their start worked out, for display: [{ from, to, rate }]
export const bandsWithStarts = (brackets) => {
  let prev = 0;
  return brackets.map((b) => {
    const out = { from: prev, to: b.to === "" || b.to === null ? null : Number(b.to), rate: b.rate };
    prev = out.to;
    return out;
  });
};

// A sensible monthly salary to pre-fill "Try a salary": one that lands inside a taxed band of this rule set, so the
// example shows tax, not zeros. Falls back to a round number when the rules have no bands.
export const suggestSalary = (rs, monthsPerYear = 12) => {
  const finite = (rs?.brackets || []).filter((b) => b.to !== null && b.to !== undefined);
  const edge = finite[Math.min(1, finite.length - 1)]?.to;
  if (!edge) return 3000;
  const yearly = Number(edge) + Number(rs.annualAllowance || 0);
  return Math.max(100, Math.round(yearly / monthsPerYear / 100) * 100);
};
