import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { AlertCircle, ArrowLeft, Download, FileDown, Lock, RefreshCw, Search, Trash2, Info } from "lucide-react";
import api from "../services/api";
import { useAuth } from "../hooks/useAuth";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Card, CardContent } from "../components/ui/card";
import { LoadingState } from "../components/ui/spinner";
import EmptyState from "../components/EmptyState";
import PageHeader from "../components/PageHeader";
import ConfirmDialog from "../components/ConfirmDialog";
import { getErrorMessage } from "../lib/errors";
import { money, monthLong } from "../lib/chartFormat";
import { downloadCsv } from "../lib/csv";
import { runToCsv } from "../lib/payrollRuns";
import { downloadRunPayslips } from "../lib/payslip";
import { StatusBadge } from "./PayrollRunsPage";
import "../styles/employee-detail.css";
import "../styles/payroll-runs.css";

export default function PayrollRunDetailPage() {
  const { id } = useParams();
  const { isReadOnly } = useAuth();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [search, setSearch] = useState("");
  const [confirm, setConfirm] = useState(null); // "lock" | "delete"
  const [pdfBusy, setPdfBusy] = useState(false);

  const { data: run, isLoading, isError, error, refetch } = useQuery({
    queryKey: ["payroll-run", id],
    queryFn: async () => (await api.get(`/payroll/runs/${id}`)).data,
    retry: (count, err) => err?.response?.status !== 404 && count < 2,
  });

  // Anything that shows payroll must refresh after a run changes
  const refreshAll = () => {
    queryClient.invalidateQueries({ queryKey: ["payroll-runs"] });
    queryClient.invalidateQueries({ queryKey: ["payroll-run", id] });
    queryClient.invalidateQueries({ queryKey: ["payroll"] });
    queryClient.invalidateQueries({ queryKey: ["payroll-overview"] });
  };

  const lock = useMutation({
    mutationFn: async () => (await api.post(`/payroll/runs/${id}/lock`)).data,
    onSuccess: (data) => {
      queryClient.setQueryData(["payroll-run", id], data);
      refreshAll();
      setConfirm(null);
      toast.success(`Payroll for ${monthLong(data.period)} is locked`);
    },
    onError: (err) => {
      setConfirm(null);
      refreshAll();
      toast.error(getErrorMessage(err, "Failed to lock payroll"));
    },
  });

  const recalc = useMutation({
    mutationFn: async () => (await api.post(`/payroll/runs/${id}/recalculate`)).data,
    onSuccess: (data) => {
      queryClient.setQueryData(["payroll-run", id], data);
      refreshAll();
      toast.success("Draft recalculated with today's data");
    },
    onError: (err) => {
      refreshAll();
      toast.error(getErrorMessage(err, "Failed to recalculate"));
    },
  });

  const remove = useMutation({
    mutationFn: async () => api.delete(`/payroll/runs/${id}`),
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: ["payroll-run", id] });
      refreshAll();
      toast.success("Draft payroll run deleted");
      navigate("/payroll-runs");
    },
    onError: (err) => {
      setConfirm(null);
      refreshAll();
      toast.error(getErrorMessage(err, "Failed to delete"));
    },
  });

  const lines = useMemo(() => {
    const q = search.trim().toLowerCase();
    const all = run?.lines ?? [];
    if (!q) return all;
    return all.filter((l) =>
      [l.employeeName, l.employeeNumber, l.positionTitle, l.department].some((v) => String(v || "").toLowerCase().includes(q))
    );
  }, [run, search]);

  const back = (
    <Button variant="ghost" className="employee-detail-back-btn" onClick={() => navigate("/payroll-runs")}>
      <ArrowLeft size={16} /> Back to Payroll Runs
    </Button>
  );

  if (isLoading) return <div>{back}<LoadingState label="Loading payroll run..." /></div>;

  if (isError) {
    const notFound = error?.response?.status === 404;
    return (
      <div>
        {back}
        <EmptyState
          icon={AlertCircle}
          title={notFound ? "Payroll run not found" : "Could not load this payroll run"}
          description={notFound ? "It may have been deleted (only drafts can be)." : "Something went wrong while fetching the run."}
          action={
            notFound ? (
              <Button asChild variant="outline"><Link to="/payroll-runs">See all runs</Link></Button>
            ) : (
              <Button variant="outline" onClick={() => refetch()}>Try again</Button>
            )
          }
        />
      </div>
    );
  }

  const locked = run.status === "locked";
  const month = monthLong(run.period);
  const busy = lock.isPending || recalc.isPending || remove.isPending;

  const exportCsv = () => downloadCsv(`payroll-run-${run.period}.csv`, runToCsv(run, run.lines));

  const pdf = async (list) => {
    setPdfBusy(true);
    try {
      await downloadRunPayslips({ run, lines: list });
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to create payslips"));
    } finally {
      setPdfBusy(false);
    }
  };

  const stats = [
    { label: "Employees paid", value: run.employeeCount },
    { label: "Gross pay", value: money(run.totals.gross, 2) },
    { label: "Tax and deductions", value: money(run.totals.tax + run.totals.totalDeductions, 2) },
    ...(run.totals.attendanceDeduction > 0 ? [{ label: "Unpaid leave / absence", value: `-${money(run.totals.attendanceDeduction, 2)}` }] : []),
    { label: "Net pay", value: money(run.totals.net, 2) },
  ];
  const skipped = [
    run.skippedInactive > 0 && `${run.skippedInactive} inactive ${run.skippedInactive === 1 ? "employee was" : "employees were"} left out`,
    run.skippedNotHired > 0 && `${run.skippedNotHired} ${run.skippedNotHired === 1 ? "employee was" : "employees were"} hired after this month and left out`,
  ].filter(Boolean);

  return (
    <div>
      {back}

      <PageHeader title={`Payroll for ${month}`} subtitle={`${run.employeeCount} employees · created by ${run.createdBy || "unknown"}`}>
        <StatusBadge status={run.status} />
        <Button variant="outline" size="sm" onClick={exportCsv}>
          <Download size={14} /> Export CSV
        </Button>
        <Button variant="outline" size="sm" onClick={() => pdf(run.lines)} loading={pdfBusy} disabled={run.lines.length === 0}>
          {!pdfBusy && <FileDown size={14} />} {pdfBusy ? "Creating..." : "All payslips (PDF)"}
        </Button>
        {!isReadOnly && !locked && (
          <>
            <Button variant="outline" size="sm" onClick={() => recalc.mutate()} loading={recalc.isPending} disabled={busy}>
              {!recalc.isPending && <RefreshCw size={14} />} Recalculate
            </Button>
            <Button variant="outline" size="sm" className="icon-action-danger" onClick={() => setConfirm("delete")} disabled={busy}>
              <Trash2 size={14} /> Delete draft
            </Button>
            <Button variant="accent" size="sm" onClick={() => setConfirm("lock")} disabled={busy}>
              <Lock size={14} /> Lock payroll
            </Button>
          </>
        )}
      </PageHeader>

      <div className={`run-banner ${locked ? "run-banner-locked" : "run-banner-draft"}`} role="status">
        {locked ? <Lock size={16} aria-hidden="true" /> : <Info size={16} aria-hidden="true" />}
        <span>
          {locked ? (
            <>
              <strong>Locked{run.lockedAt ? ` on ${new Date(run.lockedAt).toLocaleString()}` : ""}{run.lockedBy ? ` by ${run.lockedBy}` : ""}.</strong>{" "}
              These figures are permanent. Payslips for {month} come from this run and never change.
            </>
          ) : (
            <>
              <strong>Draft: not final.</strong> These figures are a snapshot of today&apos;s data.
              {isReadOnly ? " An admin can recalculate and lock them." : " Recalculate to refresh them, or lock the run to make them permanent."}
            </>
          )}
        </span>
      </div>

      <div className="run-stats">
        {stats.map((s) => (
          <Card key={s.label}>
            <CardContent className="run-stat">
              <p className="stat-label">{s.label}</p>
              <p className="run-stat-value">{s.value}</p>
            </CardContent>
          </Card>
        ))}
      </div>
      {skipped.length > 0 && <p className="form-hint run-hint">{skipped.join(". ")}.</p>}

      <div className="toolbar run-toolbar">
        <div className="run-search">
          <Search size={16} aria-hidden="true" />
          <Input aria-label="Search employees in this run" placeholder="Search employees..." value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
      </div>

      {lines.length === 0 ? (
        <EmptyState compact icon={Search} title="No matching employees" description="Try a different search." />
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th className="text-left">Employee</th>
                <th className="text-left">Position</th>
                <th className="text-right">Gross</th>
                <th className="text-right">Absence</th>
                <th className="text-right">Tax</th>
                <th className="text-right">Deductions</th>
                <th className="text-right">Net pay</th>
                <th className="text-center">Payslip</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => (
                <tr key={l.id}>
                  <td className="cell-title">
                    <div>
                      <p className="cell-main">{l.employeeName}</p>
                      <p className="cell-sub">#{l.employeeNumber}</p>
                    </div>
                  </td>
                  <td data-label="Position">{l.positionTitle || <span className="text-muted">—</span>}</td>
                  <td data-label="Gross" className="text-right tabular">{money(l.gross, 2)}</td>
                  <td
                    data-label="Unpaid leave / absence"
                    className="text-right tabular"
                    title={l.attendanceDeduction > 0 ? `${l.unpaidLeaveDays} unpaid leave + ${l.absentDays} absent days x ${money(l.dailyRate, 2)} daily rate` : "No unpaid leave or absences"}
                  >
                    {l.attendanceDeduction > 0 ? `-${money(l.attendanceDeduction, 2)}` : <span className="text-muted">—</span>}
                  </td>
                  <td data-label={`Tax (${l.taxRate}%)`} className="text-right tabular">{money(l.tax, 2)}</td>
                  <td data-label="Deductions" className="text-right tabular" title={l.deductions.map((d) => `${d.name} ${d.percentage}%`).join(", ")}>
                    {money(l.totalDeductions, 2)}
                  </td>
                  <td data-label="Net pay" className="text-right font-medium tabular">{money(l.net, 2)}</td>
                  <td className="text-center cell-actions">
                    <div className="row-actions">
                      <Button
                        variant="ghost"
                        size="sm"
                        className="icon-action"
                        aria-label={`Download payslip for ${l.employeeName}`}
                        disabled={pdfBusy}
                        onClick={() => pdf([l])}
                      >
                        <FileDown size={16} /> PDF
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <ConfirmDialog
        open={confirm === "lock"}
        onOpenChange={(open) => !open && !lock.isPending && setConfirm(null)}
        title={`Lock payroll for ${month}?`}
        description={`This is permanent. Locking freezes ${run.employeeCount} payslips (${money(run.totals.net, 2)} net pay). A locked run can never be edited, recalculated or deleted, and payslips for ${month} will always show these figures.`}
        confirmLabel="Lock permanently"
        pending={lock.isPending}
        onConfirm={() => lock.mutate()}
      />
      <ConfirmDialog
        open={confirm === "delete"}
        onOpenChange={(open) => !open && !remove.isPending && setConfirm(null)}
        title={`Delete the draft for ${month}?`}
        description="The draft figures are removed. You can run payroll for this month again afterwards."
        confirmLabel="Delete draft"
        pending={remove.isPending}
        onConfirm={() => remove.mutate()}
      />
    </div>
  );
}
