import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { AlertCircle, CalendarCheck, Eye, FileDown, Lock, FilePen, Play } from "lucide-react";
import api from "../services/api";
import { useAuth } from "../hooks/useAuth";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { LoadingState } from "../components/ui/spinner";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../components/ui/dialog";
import EmptyState from "../components/EmptyState";
import PageHeader from "../components/PageHeader";
import { getErrorMessage } from "../lib/errors";
import { downloadMonthPayslips } from "../lib/monthPayslips";
import { money, monthLong } from "../lib/chartFormat";
import { currentPeriod, periodProblem, statusLabel } from "../lib/payrollRuns";
import "../styles/payroll-runs.css";

export const StatusBadge = ({ status }) => (
  <span className={`badge ${status === "locked" ? "badge-success" : "badge-accent"}`}>
    {status === "locked" ? <Lock size={12} aria-hidden="true" /> : <FilePen size={12} aria-hidden="true" />}
    {statusLabel(status)}
  </span>
);

export default function PayrollRunsPage() {
  const { isReadOnly } = useAuth();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [period, setPeriod] = useState(currentPeriod());
  const [slipMonth, setSlipMonth] = useState(currentPeriod());
  const [slipBusy, setSlipBusy] = useState(false);

  const bulkPayslips = async () => {
    setSlipBusy(true);
    try {
      if ((await downloadMonthPayslips(slipMonth)) === 0) toast.info("There are no active employees to make payslips for that month.");
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to create payslips"));
    } finally {
      setSlipBusy(false);
    }
  };

  const { data: runs = [], isLoading, isError, refetch } = useQuery({
    queryKey: ["payroll-runs"],
    queryFn: async () => (await api.get("/payroll/runs")).data,
  });

  const createRun = useMutation({
    mutationFn: async () => (await api.post("/payroll/runs", { period })).data,
    onSuccess: (run) => {
      queryClient.invalidateQueries({ queryKey: ["payroll-runs"] });
      setDialogOpen(false);
      toast.success(`Draft payroll run for ${monthLong(run.period)} created`);
      navigate(`/payroll-runs/${run.id}`);
    },
    onError: (err) => toast.error(getErrorMessage(err, "Failed to run payroll")),
  });

  const problem = periodProblem(period, runs);

  const openDialog = () => {
    // suggest the newest month that has no run yet (this month, else walk back)
    let p = currentPeriod();
    const taken = new Set(runs.map((r) => r.period));
    for (let i = 0; i < 24 && taken.has(p); i++) {
      const [y, m] = p.split("-").map(Number);
      p = new Date(Date.UTC(y, m - 2, 15)).toISOString().slice(0, 7);
    }
    setPeriod(p);
    setDialogOpen(true);
  };

  const runButton = !isReadOnly && (
    <Button variant="accent" onClick={openDialog}>
      <Play size={16} /> Run payroll
    </Button>
  );

  const header = (
    <PageHeader title="Payroll Runs" subtitle="Run payroll for a month, lock it, and keep the payslips as a permanent record">
      {runButton}
    </PageHeader>
  );

  if (isLoading) {
    return (
      <div>
        {header}
        <LoadingState label="Loading payroll runs..." />
      </div>
    );
  }

  if (isError) {
    return (
      <div>
        {header}
        <EmptyState
          icon={AlertCircle}
          title="Could not load payroll runs"
          description="Something went wrong while fetching your data. Check your connection and try again."
          action={<Button variant="outline" onClick={() => refetch()}>Try again</Button>}
        />
      </div>
    );
  }

  return (
    <div>
      {header}

      {runs.length === 0 ? (
        <EmptyState
          icon={CalendarCheck}
          title="No payroll runs yet"
          description={
            isReadOnly
              ? "When an admin runs and locks payroll for a month, it shows up here with its payslips."
              : "Run payroll for a month to save every employee's payslip figures. Lock the run when you are happy with it and it can never change."
          }
          action={runButton}
        />
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th className="text-left">Month</th>
                <th className="text-center">Status</th>
                <th className="text-right">Employees</th>
                <th className="text-right">Gross</th>
                <th className="text-right">Tax</th>
                <th className="text-right">Deductions</th>
                <th className="text-right">Net pay</th>
                <th className="text-center">Actions</th>
              </tr>
            </thead>
            <tbody>
              {runs.map((run) => (
                <tr key={run.id}>
                  <td className="cell-title">
                    <div>
                      <p className="cell-main">
                        <Link to={`/payroll-runs/${run.id}`} className="run-link">{monthLong(run.period)}</Link>
                      </p>
                      <p className="cell-sub">
                        {run.status === "locked" && run.lockedAt
                          ? `Locked ${new Date(run.lockedAt).toLocaleDateString()}`
                          : `Created ${new Date(run.createdAt).toLocaleDateString()}`}
                      </p>
                    </div>
                  </td>
                  <td data-label="Status" className="text-center"><StatusBadge status={run.status} /></td>
                  <td data-label="Employees" className="text-right tabular">{run.employeeCount}</td>
                  <td data-label="Gross" className="text-right tabular">{money(run.totals.gross, 2)}</td>
                  <td data-label="Tax" className="text-right tabular">{money(run.totals.tax, 2)}</td>
                  <td data-label="Deductions" className="text-right tabular">{money(run.totals.totalDeductions, 2)}</td>
                  <td data-label="Net pay" className="text-right font-medium tabular">{money(run.totals.net, 2)}</td>
                  <td className="text-center cell-actions">
                    <div className="row-actions">
                      <Button asChild variant="ghost" size="sm" className="icon-action">
                        <Link to={`/payroll-runs/${run.id}`}>
                          <Eye size={16} /> View
                        </Link>
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="toolbar run-toolbar-bulk">
        <Input type="month" aria-label="Payslips month" value={slipMonth} max={currentPeriod()} onChange={(e) => setSlipMonth(e.target.value)} />
        <Button variant="outline" size="sm" onClick={bulkPayslips} disabled={!slipMonth} loading={slipBusy}>
          {!slipBusy && <FileDown size={14} />} {slipBusy ? "Creating..." : "All payslips for this month (PDF)"}
        </Button>
        <span className="form-hint">Locked months use the saved run. Other months are a draft preview.</span>
      </div>

      <p className="form-hint run-hint">
        A draft can be recalculated or deleted. Once locked, a run and its payslips can never change, even if salaries,
        deductions or positions are edited later.
      </p>

      <Dialog open={dialogOpen} onOpenChange={(open) => !createRun.isPending && setDialogOpen(open)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Run payroll</DialogTitle>
          </DialogHeader>
          <form
            className="form-stack"
            onSubmit={(e) => {
              e.preventDefault();
              if (!problem) createRun.mutate();
            }}
          >
            <div className="form-field">
              <Label htmlFor="run-period">Month</Label>
              <Input id="run-period" type="month" value={period} max={currentPeriod()} onChange={(e) => setPeriod(e.target.value)} />
              {problem ? (
                <p className="form-hint run-problem" role="alert">{problem}</p>
              ) : (
                <p className="form-hint">
                  Saves a draft with every active employee&apos;s payslip for {monthLong(period)}. You can review it before locking.
                </p>
              )}
            </div>
            <Button type="submit" variant="accent" disabled={!!problem} loading={createRun.isPending}>
              {createRun.isPending ? "Running..." : "Run payroll"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
