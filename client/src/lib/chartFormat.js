// Small helpers for the dashboard charts (pure, no React) so they can be unit tested.

// Same style as the rest of the app: "$" + locale number.
export const money = (n, digits = 0) =>
  `$${Number(n).toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: Math.max(digits, 2) })}`;

// Short money for chart axes: $12K, $1.4M
const compact = new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 });
export const compactMoney = (n) => `$${compact.format(Number(n) || 0)}`;

const monthDate = (period) => {
  const [y, m] = String(period).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1));
};
// "2026-03" -> "Mar" / "March 2026"
export const monthShort = (period) => monthDate(period).toLocaleDateString(undefined, { month: "short", timeZone: "UTC" });
export const monthLong = (period) =>
  monthDate(period).toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" });

// Keeps the biggest `max` rows and folds the rest into one "Other" row, so a chart never gets unreadably long.
// `sum` combines the numeric fields of folded rows; `value` reads the number to sort by.
export const topWithOther = (rows, max, { value, make }) => {
  const sorted = [...rows].sort((a, b) => value(b) - value(a));
  if (sorted.length <= max) return sorted;
  const head = sorted.slice(0, max - 1);
  const rest = sorted.slice(max - 1);
  return [...head, make(rest)];
};

// True when a list of month rows holds no payroll at all.
export const hasNoPayroll = (months = []) => months.every((m) => !m.gross);
