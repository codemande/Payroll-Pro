// Tiny CSV helpers (no dependency).

// Strings that start with = + - @ (or tab / CR) are treated as formulas by Excel/Sheets,
// so prefix them with an apostrophe. Real numbers are never touched.
const escapeCell = (value) => {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  let s = String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

// columns: [{ header: "Name", value: (row) => row.name }]
export const toCsv = (rows, columns) =>
  [columns.map((c) => escapeCell(c.header)).join(","), ...rows.map((r) => columns.map((c) => escapeCell(c.value(r))).join(","))].join("\r\n");

export const downloadCsv = (filename, csv) => {
  // BOM so Excel opens UTF-8 names correctly
  const blob = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
};
