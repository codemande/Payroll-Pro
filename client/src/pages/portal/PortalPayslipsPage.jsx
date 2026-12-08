import { useState } from "react";
import { Download, FileText } from "lucide-react";
import { toast } from "sonner";
import { Button } from "../../components/ui/button";
import { LoadingState } from "../../components/ui/spinner";
import EmptyState from "../../components/EmptyState";
import PageHeader from "../../components/PageHeader";
import { usePayslips, downloadMyPayslip } from "../../hooks/usePortalData";
import { getErrorMessage } from "../../lib/errors";
import { money } from "../../lib/chartFormat";
import { monthTitle } from "../../lib/portal";
import "../../styles/portal.css";

export default function PortalPayslipsPage() {
  const { data: payslips, isLoading, isError, refetch } = usePayslips();
  const [busy, setBusy] = useState(null);

  const download = async (period) => {
    setBusy(period);
    try {
      await downloadMyPayslip(period);
    } catch (err) {
      toast.error(getErrorMessage(err, "Could not download the payslip"));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div>
      <PageHeader title="My payslips" subtitle="Final payslips from locked payroll runs. A month appears here once payroll for it is closed." />

      {isLoading ? (
        <LoadingState label="Loading your payslips..." />
      ) : isError ? (
        <EmptyState icon={FileText} title="Could not load your payslips" description="Something went wrong while fetching them." action={<Button variant="outline" onClick={() => refetch()}>Try again</Button>} />
      ) : payslips.length === 0 ? (
        <EmptyState icon={FileText} title="No payslips yet" description="Your payslips will show up here after your employer closes payroll for a month." />
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th className="text-left">Month</th>
                <th className="text-right">Gross pay</th>
                <th className="text-right">Tax and deductions</th>
                <th className="text-right">Net pay</th>
                <th className="text-right">PDF</th>
              </tr>
            </thead>
            <tbody>
              {payslips.map((p) => (
                <tr key={p.period}>
                  <td className="cell-title">
                    <div>
                      <p className="cell-main">{monthTitle(p.period)}</p>
                      {p.attendanceDeduction > 0 && <p className="cell-sub">Includes {money(p.attendanceDeduction, 2)} unpaid leave / absence deduction</p>}
                    </div>
                  </td>
                  <td data-label="Gross pay" className="text-right tabular">{money(p.gross, 2)}</td>
                  <td data-label="Tax and deductions" className="text-right tabular">{money(p.tax + p.totalDeductions, 2)}</td>
                  <td data-label="Net pay" className="text-right tabular font-medium">{money(p.net, 2)}</td>
                  <td className="text-right cell-actions">
                    <Button variant="outline" size="sm" onClick={() => download(p.period)} loading={busy === p.period} disabled={busy !== null} aria-label={`Download payslip for ${monthTitle(p.period)}`}>
                      {busy !== p.period && <Download size={14} />} Download
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
