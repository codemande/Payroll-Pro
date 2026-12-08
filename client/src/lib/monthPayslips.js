import api from "../services/api";
import { downloadRunPayslips } from "./payslip";

// One PDF with every employee's payslip for a month (one per page), or only some employees' (employeeIds).
// Locked month: from the saved payroll run. Otherwise a live DRAFT PREVIEW. Works without any run.
// Returns the number of payslips, or 0 when there was nobody to pay.
export const downloadMonthPayslips = async (period, { employeeIds } = {}) => {
  const { data } = await api.get("/payroll/payslips", { params: { period } });
  const wanted = employeeIds ? new Set(employeeIds) : null;
  const lines = wanted ? data.lines.filter((l) => wanted.has(l.employeeId)) : data.lines;
  if (!lines.length) return 0;
  await downloadRunPayslips({ run: { ...data.run, period: data.period }, lines });
  return lines.length;
};
