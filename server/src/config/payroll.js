// Number of salary payments per year. This business pays 13 months.
// Override with PAYROLL_MONTHS_PER_YEAR in server/.env if it ever changes.
export const MONTHS_PER_YEAR = Number(process.env.PAYROLL_MONTHS_PER_YEAR) || 13;
