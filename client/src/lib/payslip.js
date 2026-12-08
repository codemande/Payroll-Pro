// Builds payslip PDFs in the browser with jsPDF (free, MIT). The numbers come from the server.
// A payslip is FINAL when it comes from a locked payroll run (stored snapshot) and a DRAFT PREVIEW otherwise.
const money = (n) =>
  "$" + Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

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
    tax: payroll.monthly.tax,
    deductions: payroll.monthly.deductions,
    totalDeductions: payroll.monthly.totalDeductions,
    net: payroll.monthly.net,
    final: payroll.source === "locked",
    lockedAt: payroll.lockedAt,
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
  tax: line.tax,
  deductions: line.deductions,
  totalDeductions: line.totalDeductions,
  net: line.net,
  final: run.status === "locked",
  lockedAt: run.lockedAt,
});

// Draws one payslip on the current page of `doc`.
const drawSlip = (doc, slip, period, companyName) => {
  const left = 50;
  const right = 545;
  let y = 60;

  doc.setFont("helvetica", "bold").setFontSize(20).setTextColor(0).text(companyName, left, y);
  doc.setFontSize(12).setFont("helvetica", "normal").text("PAYSLIP", right, y, { align: "right" });
  y += 18;
  doc.setFontSize(10).setTextColor(100).text(monthLabel(period), right, y, { align: "right" });
  if (!slip.final) {
    doc.setFont("helvetica", "bold").setTextColor(180, 83, 9).text("DRAFT PREVIEW - NOT FINAL", left, y);
  }
  doc.setTextColor(0);
  y += 14;
  doc.setDrawColor(200).line(left, y, right, y);
  y += 24;

  const info = [
    ["Employee", slip.name],
    ["Employee #", slip.number],
    ["Position", slip.position],
    ["Department", slip.department],
    ["Hire date", dateLabel(slip.hireDate)],
  ];
  doc.setFontSize(10);
  info.forEach(([label, value]) => {
    doc.setFont("helvetica", "normal").setTextColor(100).text(label, left, y);
    doc.setFont("helvetica", "bold").setTextColor(0).text(String(value), left + 100, y);
    y += 16;
  });
  y += 12;

  const section = (title) => {
    doc.setFillColor(240, 240, 240).rect(left, y - 12, right - left, 20, "F");
    doc.setFont("helvetica", "bold").setFontSize(10).text(title, left + 8, y + 2);
    y += 24;
  };
  const line = (label, amount, { bold = false } = {}) => {
    doc.setFont("helvetica", bold ? "bold" : "normal").setFontSize(10);
    doc.text(label, left + 8, y);
    doc.text(money(amount), right - 8, y, { align: "right" });
    y += 18;
  };

  section("Earnings");
  line("Gross salary", slip.gross);
  y += 6;

  section("Deductions");
  line(`Tax (${slip.taxRate}%)`, slip.tax);
  slip.deductions.forEach((d) => line(`${d.name || "Deduction"} (${d.percentage}%)`, d.amount));
  line("Total deductions", slip.tax + slip.totalDeductions, { bold: true });
  y += 10;

  doc.setDrawColor(0).line(left, y - 8, right, y - 8);
  doc.setFont("helvetica", "bold").setFontSize(13);
  doc.text("Net pay", left + 8, y + 10);
  doc.text(money(slip.net), right - 8, y + 10, { align: "right" });
  y += 50;

  doc.setFont("helvetica", "normal").setFontSize(8).setTextColor(130);
  const note = slip.final
    ? `Final payslip from the locked payroll run for ${monthLabel(period)}${slip.lockedAt ? ` (locked on ${dateLabel(slip.lockedAt)})` : ""}. These figures are a permanent record and do not change when salaries, deductions or positions are edited later.`
    : `Draft preview generated on ${new Date().toLocaleDateString("en-US")}, calculated with the employee's current salary and tax rate. It is not final: run and lock payroll for ${monthLabel(period)} to make it permanent.`;
  doc.text(note, left, y, { maxWidth: right - left });
};

const fileSafe = (s) => String(s).replace(/[^\w-]+/g, "_");

// One payslip. args: { employee, payroll, period, companyName? }
export const buildPayslip = async ({ employee, payroll, period, companyName = "PayrollPro" }) => {
  const { jsPDF } = await import("jspdf"); // loaded only when a payslip is requested
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  drawSlip(doc, slipFromPayroll({ employee, payroll }), period, companyName);
  return doc;
};

export const downloadPayslip = async (args) => {
  const doc = await buildPayslip(args);
  const number = args.payroll.source === "locked" ? args.payroll.snapshot.employeeNumber : args.employee.employeeNumber;
  doc.save(`payslip-${fileSafe(`${number || "employee"}-${args.period}`)}.pdf`);
};

// Every payslip of a payroll run in one PDF (one page each), or just one employee's.
export const downloadRunPayslips = async ({ run, lines, companyName = "PayrollPro" }) => {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  lines.forEach((line, i) => {
    if (i > 0) doc.addPage();
    drawSlip(doc, slipFromRunLine(run, line), run.period, companyName);
  });
  const name = lines.length === 1 ? `${lines[0].employeeNumber}-${run.period}` : `all-${run.period}`;
  doc.save(`payslip${lines.length === 1 ? "" : "s"}-${fileSafe(name)}.pdf`);
};
