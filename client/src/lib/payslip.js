// Builds a payslip PDF in the browser with jsPDF (free, MIT). The numbers come from the server.
const money = (n) =>
  "$" + Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const monthLabel = (period) => {
  const [y, m] = period.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
};

// employee: from /employees/:id, payroll: from /payroll/:id?period=YYYY-MM, period: "YYYY-MM"
export const buildPayslip = async ({ employee, payroll, period, companyName = "PayrollPro" }) => {
  const { jsPDF } = await import("jspdf"); // loaded only when a payslip is requested
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const left = 50;
  const right = 545;
  let y = 60;

  doc.setFont("helvetica", "bold").setFontSize(20).text(companyName, left, y);
  doc.setFontSize(12).setFont("helvetica", "normal").text("PAYSLIP", right, y, { align: "right" });
  y += 18;
  doc.setFontSize(10).setTextColor(100).text(monthLabel(period), right, y, { align: "right" });
  doc.setTextColor(0);
  y += 14;
  doc.setDrawColor(200).line(left, y, right, y);
  y += 24;

  const info = [
    ["Employee", `${employee.firstName || ""} ${employee.lastName || ""}`.trim()],
    ["Employee #", employee.employeeNumber],
    ["Position", employee.position?.title || "-"],
    ["Department", employee.position?.department || "-"],
    ["Hire date", employee.hireDate ? new Date(employee.hireDate).toLocaleDateString("en-US") : "-"],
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
  line("Gross salary", payroll.monthly.gross);
  y += 6;

  section("Deductions");
  line(`Tax (${employee.taxRate}%)`, payroll.monthly.tax);
  payroll.monthly.deductions.forEach((d) => line(`${d.name || "Deduction"} (${d.percentage}%)`, d.amount));
  line("Total deductions", payroll.monthly.tax + payroll.monthly.totalDeductions, { bold: true });
  y += 10;

  doc.setDrawColor(0).line(left, y - 8, right, y - 8);
  doc.setFont("helvetica", "bold").setFontSize(13);
  doc.text("Net pay", left + 8, y + 10);
  doc.text(money(payroll.monthly.net), right - 8, y + 10, { align: "right" });
  y += 50;

  doc.setFont("helvetica", "normal").setFontSize(8).setTextColor(130);
  doc.text(
    `Generated on ${new Date().toLocaleDateString("en-US")}. Calculated with the employee's current salary and tax rate; deductions are those in effect during ${monthLabel(period)}.`,
    left,
    y,
    { maxWidth: right - left }
  );

  return doc;
};

export const downloadPayslip = async (args) => {
  const doc = await buildPayslip(args);
  const name = `${args.employee.employeeNumber || "employee"}-${args.period}`.replace(/[^\w-]+/g, "_");
  doc.save(`payslip-${name}.pdf`);
};
