// Builds branded payslip PDFs in the browser with jsPDF (free, MIT). Name and logo come from lib/brand.js. The numbers come from the server.
// A payslip is FINAL when it comes from a locked payroll run (stored snapshot) and a DRAFT PREVIEW otherwise.
import { brand, loadLogo } from "./brand.js";
import { deductionLabel, taxLabel } from "./taxRules.js";

import { formatMoneyPdf, getActiveCompany } from "./currency.js";

// Money in the payslip's own currency (set per slip in drawSlip). Falls back to the active company.
let slipCurrency = { currency: undefined, locale: undefined };
const money = (n) => formatMoneyPdf(Number(n || 0), slipCurrency);

const monthLabel = (period) => {
  const [y, m] = period.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
};

const dateLabel = (d) => (d ? new Date(d).toLocaleDateString("en-US") : "-");

// What /payroll/:id returned for an employee -> the plain shape the PDF draws.
// employee: from /employees/:id, payroll: from /payroll/:id?period=YYYY-MM
export const slipFromPayroll = ({ employee, payroll }) => {
  const s = payroll.source === "locked" ? payroll.snapshot : null;
  return {
    name: s ? s.employeeName : `${employee.firstName || ""} ${employee.lastName || ""}`.trim(),
    number: s ? s.employeeNumber : employee.employeeNumber,
    position: (s ? s.positionTitle : employee.position?.title) || "-",
    department: (s ? s.department : employee.position?.department) || "-",
    hireDate: s ? s.hireDate : employee.hireDate,
    taxRate: s ? s.taxRate : employee.taxRate,
    gross: payroll.monthly.gross,
    basePay: payroll.monthly.basePay ?? payroll.monthly.gross,
    attendanceDeduction: payroll.monthly.attendanceDeduction ?? 0,
    attendance: payroll.monthly.attendance,
    tax: payroll.monthly.tax,
    taxDetail: payroll.monthly.taxDetail,
    deductions: payroll.monthly.deductions,
    totalDeductions: payroll.monthly.totalDeductions,
    employerContributions: payroll.monthly.employerContributions || [],
    employerTotal: payroll.monthly.employerTotal || 0,
    rulesName: payroll.rules?.name || null,
    net: payroll.monthly.net,
    final: payroll.source === "locked",
    lockedAt: payroll.lockedAt,
    currency: payroll.currency || getActiveCompany().currency,
  };
};

// A stored line of a payroll run (GET /payroll/runs/:id) -> the same shape.
export const slipFromRunLine = (run, line) => ({
  name: line.employeeName,
  number: line.employeeNumber,
  position: line.positionTitle || "-",
  department: line.department || "-",
  hireDate: line.hireDate,
  taxRate: line.taxRate,
  gross: line.gross,
  basePay: Math.round((line.gross + (line.attendanceDeduction || 0)) * 100) / 100,
  attendanceDeduction: line.attendanceDeduction || 0,
  attendance: {
    workingDays: line.workingDays || 0,
    unpaidLeaveDays: line.unpaidLeaveDays || 0,
    absentDays: line.absentDays || 0,
    dailyRate: line.dailyRate || 0,
  },
  tax: line.tax,
  taxDetail: line.taxDetail,
  deductions: line.deductions,
  totalDeductions: line.totalDeductions,
  employerContributions: line.employerContributions || [],
  employerTotal: line.employerTotal || 0,
  rulesName: run.rules?.name || null,
  net: line.net,
  final: run.status === "locked",
  lockedAt: run.lockedAt,
  currency: run.currency || getActiveCompany().currency,
});

// Draws one payslip on the current page of `doc`. A4 portrait, 595 x 842 pt.
// page: { index, total } for "Page 2 of 11" in bulk files.
const drawSlip = (doc, slip, period, { logo, page }) => {
  const { navy, gold } = brand;
  const companyName = getActiveCompany().name || brand.companyName; // the company the payslip is for
  slipCurrency = { currency: slip.currency, locale: undefined };
  const left = 50;
  const right = 545;
  const width = right - left;
  let y;

  // --- Header: gold bar, logo + company name, PAYSLIP and the pay period
  doc.setFillColor(...gold).rect(0, 0, 595, 8, "F");
  let textX = left;
  if (logo) {
    const h = 46;
    const w = Math.min(120, (logo.width / logo.height) * h);
    doc.addImage(logo.data, "PNG", left, 30, w, h);
    textX = left + w + 12;
  }
  doc.setFont("helvetica", "bold").setFontSize(20).setTextColor(...navy).text(companyName, textX, 58);
  doc.setFontSize(9).setFont("helvetica", "normal").setTextColor(110).text("Payroll statement", textX, 72);
  doc.setFont("helvetica", "bold").setFontSize(18).setTextColor(...navy).text("PAYSLIP", right, 52, { align: "right" });
  doc.setFont("helvetica", "normal").setFontSize(11).setTextColor(90).text(monthLabel(period), right, 70, { align: "right" });
  doc.setLineWidth(1.5);
  doc.setDrawColor(gold[0], gold[1], gold[2]);
  doc.line(left, 92, right, 92);
  y = 112;

  if (!slip.final) {
    // diagonal watermark behind the content + a banner
    doc.saveGraphicsState();
    doc.setGState(new doc.GState({ opacity: 0.07 }));
    doc.setFont("helvetica", "bold").setFontSize(50).setTextColor(...navy);
    doc.text("DRAFT PREVIEW", 150, 640, { angle: 38 });
    doc.restoreGraphicsState();
    doc.setFillColor(254, 243, 219).setDrawColor(...gold).setLineWidth(0.8).roundedRect(left, y - 4, width, 24, 4, 4, "FD");
    doc.setFont("helvetica", "bold").setFontSize(10).setTextColor(146, 84, 6).text("DRAFT PREVIEW - NOT FINAL", left + 10, y + 12);
    y += 38;
  }

  // --- Employee details (two columns in a light box)
  const info = [
    ["Employee", slip.name, "Employee #", slip.number],
    ["Position", slip.position, "Department", slip.department],
    ["Hire date", dateLabel(slip.hireDate), "Pay period", monthLabel(period)],
  ];
  doc.setFillColor(246, 247, 249).setDrawColor(225).setLineWidth(0.6).roundedRect(left, y, width, 92, 4, 4, "FD");
  info.forEach(([l1, v1, l2, v2], i) => {
    const ry = y + 24 + i * 28;
    doc.setFont("helvetica", "normal").setFontSize(8).setTextColor(120);
    doc.text(l1.toUpperCase(), left + 14, ry - 8);
    doc.text(l2.toUpperCase(), left + 270, ry - 8);
    doc.setFont("helvetica", "bold").setFontSize(10.5).setTextColor(...navy);
    doc.text(String(v1), left + 14, ry + 3, { maxWidth: 240 });
    doc.text(String(v2), left + 270, ry + 3, { maxWidth: 210 });
  });
  y += 122;

  const section = (title) => {
    doc.setFillColor(...navy).rect(left, y - 13, width, 22, "F");
    doc.setFont("helvetica", "bold").setFontSize(10).setTextColor(255).text(title.toUpperCase(), left + 10, y + 2);
    doc.text("AMOUNT", right - 10, y + 2, { align: "right" });
    y += 26;
  };
  const line = (label, amount, { bold = false, negative = false } = {}) => {
    doc.setFont("helvetica", bold ? "bold" : "normal").setFontSize(10.5).setTextColor(...navy);
    doc.text(label, left + 10, y);
    doc.text(`${negative ? "-" : ""}${money(amount)}`, right - 10, y, { align: "right" });
    doc.setDrawColor(235).setLineWidth(0.5).line(left, y + 7, right, y + 7);
    y += 22;
  };

  section("Earnings");
  if (slip.attendanceDeduction > 0) {
    // Pay lost to unpaid leave and unexcused absence is its own line, so the gross pay can be checked by hand.
    const a = slip.attendance || {};
    const days = (a.unpaidLeaveDays || 0) + (a.absentDays || 0);
    line("Basic salary", slip.basePay);
    line("Unpaid leave / absence deduction", slip.attendanceDeduction, { negative: true });
    doc.setFont("helvetica", "normal").setFontSize(8.5).setTextColor(120);
    doc.text(
      `${days} ${days === 1 ? "day" : "days"} (${a.unpaidLeaveDays || 0} unpaid leave, ${a.absentDays || 0} absent) x ${money(a.dailyRate)} daily rate (salary / ${a.workingDays || 0} working days)`,
      left + 10,
      y - 3,
      { maxWidth: width - 20 }
    );
    y += 12;
    line("Gross pay", slip.gross, { bold: true });
  } else {
    line("Gross salary", slip.gross);
  }
  y += 8;

  section("Deductions");
  line(taxLabel({ taxDetail: slip.taxDetail, taxRate: slip.taxRate, tax: slip.tax }), slip.tax, { negative: true });
  slip.deductions.forEach((d) => line(deductionLabel(d), d.amount, { negative: true }));
  line("Total deductions", slip.tax + slip.totalDeductions, { bold: true, negative: true });
  y += 14;

  // --- Net pay highlight
  doc.setFillColor(254, 243, 219).setDrawColor(...gold).setLineWidth(1.2).roundedRect(left, y, width, 46, 5, 5, "FD");
  doc.setFont("helvetica", "bold").setFontSize(12).setTextColor(...navy).text("NET PAY", left + 14, y + 28);
  doc.setFontSize(20).text(money(slip.net), right - 14, y + 30, { align: "right" });
  y += 66;

  // --- Employer contributions: paid by the employer on top of the pay, NOT taken from it
  if (slip.employerContributions?.length) {
    doc.setFont("helvetica", "bold").setFontSize(9).setTextColor(...navy).text("EMPLOYER CONTRIBUTIONS (paid by your employer, not deducted from your pay)", left, y);
    y += 14;
    doc.setFont("helvetica", "normal").setFontSize(9.5).setTextColor(90);
    slip.employerContributions.forEach((c) => {
      doc.text(deductionLabel(c), left + 10, y);
      doc.text(money(c.amount), right - 10, y, { align: "right" });
      y += 14;
    });
    y += 8;
  } else {
    y += 6;
  }

  // --- Note + footer
  doc.setFont("helvetica", "normal").setFontSize(8.5).setTextColor(120);
  const rulesNote = slip.rulesName ? ` Tax rules used: ${slip.rulesName}.` : "";
  const note = slip.final
    ? `Final payslip from the locked payroll run for ${monthLabel(period)}${slip.lockedAt ? ` (locked on ${dateLabel(slip.lockedAt)})` : ""}. These figures are a permanent record and do not change when salaries, deductions, positions or tax rules are edited later.${rulesNote}`
    : `Draft preview calculated with the employee's current salary and the current tax rules.${rulesNote} It is not final: run and lock payroll for ${monthLabel(period)} to make it permanent.`;
  doc.text(note, left, y, { maxWidth: width });

  doc.setDrawColor(...gold).setLineWidth(0.8).line(left, 790, right, 790);
  doc.setFontSize(8).setTextColor(130);
  doc.text(`${companyName}  |  Generated on ${new Date().toLocaleDateString("en-US")}  |  Confidential`, left, 806);
  if (page && page.total > 1) doc.text(`Page ${page.index} of ${page.total}`, right, 806, { align: "right" });
};

const fileSafe = (s) => String(s).replace(/[^\w-]+/g, "_");

// One payslip. args: { employee, payroll, period, companyName? }
export const buildPayslip = async ({ employee, payroll, period }) => {
  const { jsPDF } = await import("jspdf"); // loaded only when a payslip is requested
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  drawSlip(doc, slipFromPayroll({ employee, payroll }), period, { logo: await loadLogo() });
  return doc;
};

export const downloadPayslip = async (args) => {
  const doc = await buildPayslip(args);
  const number = args.payroll.source === "locked" ? args.payroll.snapshot.employeeNumber : args.employee.employeeNumber;
  doc.save(`payslip-${fileSafe(`${number || "employee"}-${args.period}`)}.pdf`);
};

// Every payslip of a payroll run in one PDF (one page each), or just one employee's.
export const downloadRunPayslips = async ({ run, lines }) => {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const logo = await loadLogo();
  lines.forEach((line, i) => {
    if (i > 0) doc.addPage();
    drawSlip(doc, slipFromRunLine(run, line), run.period, { logo, page: { index: i + 1, total: lines.length } });
  });
  const name = lines.length === 1 ? `${lines[0].employeeNumber}-${run.period}` : `all-${run.period}`;
  doc.save(`payslip${lines.length === 1 ? "" : "s"}-${fileSafe(name)}.pdf`);
};
