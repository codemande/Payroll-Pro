import { Link } from "react-router-dom";
import { Banknote, CalendarDays, Download, FileText, Hourglass } from "lucide-react";
import { toast } from "sonner";
import { useState } from "react";
import { useAuth } from "../../hooks/useAuth";
import { Button } from "../../components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../../components/ui/card";
import { LoadingState } from "../../components/ui/spinner";
import EmptyState from "../../components/EmptyState";
import PageHeader from "../../components/PageHeader";
import { usePayslips, useMyBalances, useMyRequests, downloadMyPayslip } from "../../hooks/usePortalData";
import { getErrorMessage } from "../../lib/errors";
import { money } from "../../lib/chartFormat";
import { balanceText, fmtRange, requestStatus } from "../../lib/leave";
import { headlineBalance, monthTitle } from "../../lib/portal";
import "../../styles/dashboard.css";
import "../../styles/portal.css";

// Landing page after sign-in: latest payslip, leave headline and anything waiting for a decision.
export default function PortalOverviewPage() {
  const { user } = useAuth();
  const payslips = usePayslips();
  const balances = useMyBalances();
  const requests = useMyRequests();
  const [busy, setBusy] = useState(false);

  const latest = payslips.data?.[0];
  const headline = headlineBalance(balances.data?.balances);
  const pending = (requests.data ?? []).filter((r) => r.status === "pending");
  const loading = payslips.isLoading || balances.isLoading || requests.isLoading;
  const first = user?.employee?.firstName;

  const download = async () => {
    setBusy(true);
    try {
      await downloadMyPayslip(latest.period);
    } catch (err) {
      toast.error(getErrorMessage(err, "Could not download the payslip"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <PageHeader title={first ? `Welcome, ${first}` : "Welcome"} subtitle="Your pay, leave and attendance in one place." />

      {loading ? (
        <LoadingState label="Loading your overview..." />
      ) : (
        <>
          <div className="stat-grid portal-overview-grid">
            <Card className="stat-card">
              <CardContent className="stat-content">
                <div className="stat-icon-box tone-success"><Banknote size={22} /></div>
                <div className="stat-text">
                  <p className="stat-label">{latest ? `Net pay, ${monthTitle(latest.period)}` : "Latest net pay"}</p>
                  <p className="stat-value">{latest ? money(latest.net, 2) : "None yet"}</p>
                </div>
              </CardContent>
            </Card>
            <Card className="stat-card">
              <CardContent className="stat-content">
                <div className="stat-icon-box tone-accent"><CalendarDays size={22} /></div>
                <div className="stat-text">
                  <p className="stat-label">{headline ? headline.leaveType.name : "Leave balance"}</p>
                  <p className="stat-value">{headline ? balanceText(headline) : "-"}</p>
                </div>
              </CardContent>
            </Card>
            <Card className="stat-card">
              <CardContent className="stat-content">
                <div className="stat-icon-box tone-accent"><Hourglass size={22} /></div>
                <div className="stat-text">
                  <p className="stat-label">Leave waiting for approval</p>
                  <p className="stat-value">{pending.length}</p>
                </div>
              </CardContent>
            </Card>
          </div>

          <div className="detail-grid section-gap">
            <Card>
              <CardHeader><CardTitle>Latest payslip</CardTitle></CardHeader>
              <CardContent>
                {latest ? (
                  <div className="list-stack">
                    <div className="list-row"><span>Gross pay</span><strong className="tabular">{money(latest.gross, 2)}</strong></div>
                    <div className="list-row"><span>Tax and deductions</span><strong className="tabular">−{money(latest.tax + latest.totalDeductions, 2)}</strong></div>
                    <div className="list-row"><span>Net pay</span><strong className="tabular">{money(latest.net, 2)}</strong></div>
                    <div className="portal-actions">
                      <Button variant="accent" size="sm" onClick={download} loading={busy}>{!busy && <Download size={14} />} Download PDF</Button>
                      <Button asChild variant="outline" size="sm"><Link to="/portal/payslips">All payslips</Link></Button>
                    </div>
                  </div>
                ) : (
                  <EmptyState compact icon={FileText} title="No payslips yet" description="They appear here after your employer closes payroll for a month." />
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle>Leave requests waiting</CardTitle></CardHeader>
              <CardContent>
                {pending.length === 0 ? (
                  <EmptyState
                    compact
                    icon={CalendarDays}
                    title="Nothing waiting"
                    description="Requests you send appear here until they are decided."
                    action={<Button asChild variant="outline" size="sm"><Link to="/portal/leave">Go to my leave</Link></Button>}
                  />
                ) : (
                  <div className="list-stack">
                    {pending.slice(0, 4).map((r) => (
                      <div key={r.id} className="list-row">
                        <div>
                          <p className="cell-main">{r.leaveType?.name || "Leave"}</p>
                          <p className="cell-sub">{fmtRange(r.startDate, r.endDate)}</p>
                        </div>
                        <span className={`badge ${requestStatus.pending.badge}`}>{requestStatus.pending.label}</span>
                      </div>
                    ))}
                    <Button asChild variant="outline" size="sm"><Link to="/portal/leave">Go to my leave</Link></Button>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
