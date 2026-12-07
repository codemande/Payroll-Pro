// Pure payroll math (no database). All money is computed in integer cents so totals add up.

const toCents = (amount) => Math.round(Number(amount || 0) * 100);
const fromCents = (cents) => cents / 100;

// Percent of a cents amount, rounded to the nearest cent. Percentages have at most 2 decimals.
const percentOf = (cents, pct) => Math.round((cents * Math.round(Number(pct || 0) * 100)) / 10000);

// Start/end (UTC, inclusive) of the month containing `asOf`.
export const monthBounds = (asOf = new Date()) => {
  const y = asOf.getUTCFullYear();
  const m = asOf.getUTCMonth();
  return { start: new Date(Date.UTC(y, m, 1)), end: new Date(Date.UTC(y, m + 1, 1) - 1) };
};

// A deduction applies when it is active and its date range overlaps the pay period.
export const deductionApplies = (d, periodStart, periodEnd) => {
  if (d.isActive === false) return false;
  if (d.startDate && new Date(d.startDate) > periodEnd) return false;
  if (d.endDate && new Date(d.endDate) < periodStart) return false;
  return true;
};

export const toCentsAmount = toCents;

export const computePayroll = ({ baseSalary, taxRate, deductions = [], asOf = new Date(), monthsPerYear }) => {
  const { start, end } = monthBounds(asOf);

  const gross = toCents(baseSalary);
  const tax = percentOf(gross, taxRate);

  const lines = deductions
    .filter((d) => deductionApplies(d, start, end))
    .map((d) => ({
      id: d.id,
      name: d.deductionType?.name ?? null,
      percentage: Number(d.percentage),
      cents: percentOf(gross, d.percentage),
    }));

  const totalDeductions = lines.reduce((sum, l) => sum + l.cents, 0);
  const net = gross - tax - totalDeductions;

  return {
    period: { start: start.toISOString(), end: end.toISOString() },
    monthsPerYear,
    monthly: {
      gross: fromCents(gross),
      tax: fromCents(tax),
      deductions: lines.map((l) => ({ id: l.id, name: l.name, percentage: l.percentage, amount: fromCents(l.cents) })),
      totalDeductions: fromCents(totalDeductions),
      net: fromCents(net),
    },
    // Yearly = monthly cents x months, so it always equals the sum of the months.
    yearly: {
      gross: fromCents(gross * monthsPerYear),
      tax: fromCents(tax * monthsPerYear),
      totalDeductions: fromCents(totalDeductions * monthsPerYear),
      net: fromCents(net * monthsPerYear),
    },
    // Legacy fields kept for older callers
    baseSalary: fromCents(gross),
    tax: fromCents(tax),
    deductions: fromCents(totalDeductions),
    netSalary: fromCents(net),
  };
};
