// Pure helpers for salary history (no database), so they can be unit tested.

export const parseSalary = (v) => {
  if (v === undefined || v === null || v === "" || typeof v === "boolean") {
    return { error: "newSalary is required" };
  }
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return { error: "newSalary must be a number of 0 or more" };
  return { value: Math.round(n * 100) / 100 };
};

// Missing/empty -> { value: null } (caller decides the default). Invalid -> error.
export const parseEffectiveDate = (v) => {
  if (v === undefined || v === null || v === "") return { value: null };
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return { error: "effectiveDate is not a valid date" };
  return { value: d };
};

const latest = (records, keep) =>
  records
    .filter((r) => keep(new Date(r.effectiveDate)))
    .sort(
      (a, b) =>
        new Date(b.effectiveDate) - new Date(a.effectiveDate) ||
        new Date(b.createdAt || 0) - new Date(a.createdAt || 0)
    )[0] || null;

// Salary in force `now`: the record with the latest effective date that is not in the future.
// Returns null when there is no such record.
export const pickCurrentSalary = (records, now = new Date()) => {
  const r = latest(records, (d) => d <= now);
  return r ? Number(r.newSalary) : null;
};

// Salary in force just before `date`: used to fill previousSalary on a new record.
export const pickSalaryBefore = (records, date) => {
  const r = latest(records, (d) => d < date);
  return r ? Number(r.newSalary) : null;
};
