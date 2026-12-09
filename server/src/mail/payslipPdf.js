// The payslip attached to payslip emails: the same layout as the PDF the browser draws (client/src/lib/payslip.js),
// built on the server from the stored line of a LOCKED payroll run. No dependencies (see pdf.js).
import { PdfDocument, wrap } from "./pdf.js";
import { companyName } from "./config.js";
import { formatMoneyPdf, currencyDecimals } from "../utils/currency.js";
import { currentCompany } from "../config/companyContext.js";

const NAVY = [13, 26, 51];
const GOLD = [245, 166, 35];
const GREY = [110, 110, 110];

// Amounts are written in the run's currency (see utils/currency.js): "$1,234.50", "¥1,235", "NGN 1,234.50"
export const money = (v, currency = "USD", locale = "en-US") => formatMoneyPdf(v, currency, locale);
export const monthLabel = (period) => {
  const [y, m] = period.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
};
const dateLabel = (d) => (d ? new Date(d).toLocaleDateString("en-US", { timeZone: "UTC" }) : "-");
const pct = (v) => `${Number(v)}%`;

// Same wording as client/src/lib/taxRules.js
export const deductionLabel = (d) => {
  const name = d.name || "Deduction";
  return d.percentage === null || d.percentage === undefined || Number.isNaN(Number(d.percentage)) ? name : `${name} (${pct(d.percentage)})`;
};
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

export const payslipFileName = (line, period) => `payslip-${String(`${line.employeeNumber || "employee"}-${period}`).replace(/[^\w-]+/g, "_")}.pdf`;

// run: the locked run (period, rules, lockedAt). line: one stored payroll line. Returns a Buffer.
export const buildPayslipPdf = ({ run, line, company = companyName() }) => {
  const doc = new PdfDocument().addPage();
  const currency = run.currency || currentCompany()?.currency || "USD";
  const locale = currentCompany()?.locale || "en-US";
  const money = (v) => formatMoneyPdf(v, currency, locale);
  const scale = 10 ** currencyDecimals(currency);
  const left = 50;
  const right = 545;
  const width = right - left;
  const period = run.period;
  let y;

  doc.rect(0, 0, 595, 8, { fill: GOLD });
  doc.text(company, left, 58, { size: 20, bold: true, color: NAVY, maxWidth: 330 });
  doc.text("Payroll statement", left, 72, { size: 9, color: GREY });
  doc.text("PAYSLIP", right, 52, { size: 18, bold: true, color: NAVY, align: "right" });
  doc.text(monthLabel(period), right, 70, { size: 11, color: [90, 90, 90], align: "right" });
  doc.line(left, 92, right, 92, { color: GOLD, width: 1.5 });
  y = 112;

  const info = [
    ["Employee", line.employeeName, "Employee #", line.employeeNumber],
    ["Position", line.positionTitle || "-", "Department", line.department || "-"],
    ["Hire date", dateLabel(line.hireDate), "Pay period", monthLabel(period)],
  ];
  doc.rect(left, y, width, 92, { fill: [246, 247, 249], stroke: [225, 225, 225] });
  info.forEach(([l1, v1, l2, v2], i) => {
    const ry = y + 24 + i * 28;
    doc.text(l1.toUpperCase(), left + 14, ry - 8, { size: 8, color: [120, 120, 120] });
    doc.text(l2.toUpperCase(), left + 270, ry - 8, { size: 8, color: [120, 120, 120] });
    doc.text(String(v1 ?? "-"), left + 14, ry + 3, { size: 10.5, bold: true, color: NAVY, maxWidth: 240 });
    doc.text(String(v2 ?? "-"), left + 270, ry + 3, { size: 10.5, bold: true, color: NAVY, maxWidth: 210 });
  });
  y += 122;

  const section = (title) => {
    doc.rect(left, y - 13, width, 22, { fill: NAVY });
    doc.text(title.toUpperCase(), left + 10, y + 2, { size: 10, bold: true, color: [255, 255, 255] });
    doc.text("AMOUNT", right - 10, y + 2, { size: 10, bold: true, color: [255, 255, 255], align: "right" });
    y += 26;
  };
  const row = (label, amount, { bold = false, negative = false } = {}) => {
    doc.text(label, left + 10, y, { size: 10.5, bold, color: NAVY, maxWidth: 360 });
    doc.text(`${negative ? "-" : ""}${money(amount)}`, right - 10, y, { size: 10.5, bold, color: NAVY, align: "right" });
    doc.line(left, y + 7, right, y + 7, { color: [235, 235, 235] });
    y += 22;
  };

  const attendanceDeduction = Number(line.attendanceDeduction || 0);
  section("Earnings");
  if (attendanceDeduction > 0) {
    const days = Number(line.unpaidLeaveDays || 0) + Number(line.absentDays || 0);
    row("Basic salary", Math.round((Number(line.gross) + attendanceDeduction) * scale) / scale);
    row("Unpaid leave / absence deduction", attendanceDeduction, { negative: true });
    const note = `${days} ${days === 1 ? "day" : "days"} (${line.unpaidLeaveDays || 0} unpaid leave, ${line.absentDays || 0} absent) x ${money(line.dailyRate)} daily rate (salary / ${line.workingDays || 0} working days)`;
    for (const part of wrap(note, 8.5, width - 20)) {
      doc.text(part, left + 10, y - 3, { size: 8.5, color: [120, 120, 120] });
      y += 11;
    }
    y += 1;
    row("Gross pay", line.gross, { bold: true });
  } else {
    row("Gross salary", line.gross);
  }
  y += 8;

  section("Deductions");
  row(taxLabel({ taxDetail: line.taxDetail, taxRate: line.taxRate, tax: line.tax }), line.tax, { negative: true });
  for (const d of line.deductions || []) row(deductionLabel(d), d.amount, { negative: true });
  row("Total deductions", Number(line.tax) + Number(line.totalDeductions), { bold: true, negative: true });
  y += 14;

  doc.rect(left, y, width, 46, { fill: [254, 243, 219], stroke: GOLD, lineWidth: 1.2 });
  doc.text("NET PAY", left + 14, y + 28, { size: 12, bold: true, color: NAVY });
  doc.text(money(line.net), right - 14, y + 30, { size: 20, bold: true, color: NAVY, align: "right" });
  y += 66;

  if (line.employerContributions?.length) {
    doc.text("EMPLOYER CONTRIBUTIONS (paid by your employer, not deducted from your pay)", left, y, { size: 9, bold: true, color: NAVY });
    y += 14;
    for (const c of line.employerContributions) {
      doc.text(deductionLabel(c), left + 10, y, { size: 9.5, color: [90, 90, 90], maxWidth: 380 });
      doc.text(money(c.amount), right - 10, y, { size: 9.5, color: [90, 90, 90], align: "right" });
      y += 14;
    }
    y += 8;
  } else {
    y += 6;
  }

  const rulesNote = run.rules?.name ? ` Tax rules used: ${run.rules.name}.` : "";
  const note = `Final payslip from the locked payroll run for ${monthLabel(period)}${run.lockedAt ? ` (locked on ${dateLabel(run.lockedAt)})` : ""}. These figures are a permanent record and do not change when salaries, deductions, positions or tax rules are edited later.${rulesNote}`;
  for (const part of wrap(note, 8.5, width)) {
    doc.text(part, left, y, { size: 8.5, color: [120, 120, 120] });
    y += 11;
  }

  doc.line(left, 790, right, 790, { color: GOLD, width: 0.8 });
  doc.text(`${company}  |  Generated on ${new Date().toLocaleDateString("en-US")}  |  Confidential`, left, 806, { size: 8, color: [130, 130, 130] });
  return doc.toBuffer();
};
