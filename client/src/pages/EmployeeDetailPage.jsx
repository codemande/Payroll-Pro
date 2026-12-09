import { useState } from "react";
import { useParams, useNavigate, useSearchParams } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import api from "../services/api";
import { useAuth } from "../hooks/useAuth";

import { downloadPayslip } from "../lib/payslip";
import { getErrorMessage } from "../lib/errors";
import { money } from "../lib/chartFormat";
import { moneyStep } from "../lib/currency";
import { validateSalaryChange, validateEmployeeDeduction } from "../lib/validation";

import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "../components/ui/card";
import { LoadingState } from "../components/ui/spinner";
import EmptyState from "../components/EmptyState";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "../components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../components/ui/select";
import { ArrowLeft, Plus, Pencil, Download, History, Receipt, UserX } from "lucide-react";

import { toast } from "sonner";
import "../styles/employee-detail.css";
import { employeeDeductionsList, salaryHistoryList } from "../lib/listConfigs";
import { useListQuery } from "../hooks/useListQuery";
import ListToolbar from "../components/list/ListToolbar";
import ListBody from "../components/list/ListBody";
import Pagination from "../components/list/Pagination";
import PortalAccountCard from "../components/portal/PortalAccountCard";
import EmployeeHistory from "../components/audit/EmployeeHistory";
import "../styles/leave.css"; // the .tabs / .tab styles
import { taxLabel, deductionLabel } from "../lib/taxRules";

export default function EmployeeDetailPage() {
  const { isReadOnly, can } = useAuth();
  const canSeeHistory = can("viewAuditLog"); // the History tab shows audit log entries, so it follows the audit log permission
  const { id } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = canSeeHistory && searchParams.get("tab") === "history" ? "history" : "overview";
  const setTab = (next) =>
    setSearchParams((prev) => {
      const params = new URLSearchParams(prev);
      if (next === "overview") {
        params.delete("tab");
        for (const key of [...params.keys()]) if (key.startsWith("hist.")) params.delete(key); // the History tab's own search and paging
      }
      else params.set("tab", next);
      return params;
    }, { replace: true });
  
  const [salaryDialogOpen, setSalaryDialogOpen] = useState(false);
  const [deductionDialogOpen, setDeductionDialogOpen] = useState(false);
  const [newSalary, setNewSalary] = useState("");
  const [salaryReason, setSalaryReason] = useState("");
  const [salaryDate, setSalaryDate] = useState("");
  const [payslipMonth, setPayslipMonth] = useState(new Date().toISOString().slice(0, 7));
  const [payslipBusy, setPayslipBusy] = useState(false);
  const [editingHistory, setEditingHistory] = useState(null); // { _id, newSalary, effectiveDate, reason }
  const [deductionForm, setDeductionForm] = useState({ 
    deduction_type_id: "", 
    percentage: "", 
    start_date: new Date().toISOString().split("T")[0], 
    end_date: "" 
  });

  const { data: employee, isLoading, isError: employeeError } = useQuery({
    queryKey: ["employee", id],
    queryFn: async () => {
      const res = await api.get(`/employees/${id}`);
      return res.data;
    },
  });

  // Two small lists on this page, each with its own search / filter / sort / page in the URL ("ded." and "sal." prefixes)
  const deductionList = useListQuery({ queryKey: ["employee-deductions", id], url: `/employees/${id}/deductions`, config: employeeDeductionsList, ns: "ded" });
  const salaryList = useListQuery({ queryKey: ["salary-history", id], url: `/employees/${id}/salary-history`, config: salaryHistoryList, ns: "sal" });

  // Payroll is calculated on the server (single source of truth)
  const { data: payroll, isError: payrollError } = useQuery({
    queryKey: ["payroll", id],
    queryFn: async () => {
      const res = await api.get(`/payroll/${id}`);
      return res.data;
    },
  });

  // Is the chosen payslip month locked (final) or only a live preview? Asked from the server.
  const { data: slipPayroll } = useQuery({
    queryKey: ["payroll", id, payslipMonth],
    enabled: /^\d{4}-(0[1-9]|1[0-2])$/.test(payslipMonth),
    queryFn: async () => (await api.get(`/payroll/${id}`, { params: { period: payslipMonth } })).data,
  });

  const handlePayslip = async () => {
    setPayslipBusy(true);
    try {
      const res = await api.get(`/payroll/${id}`, { params: { period: payslipMonth } });
      await downloadPayslip({ employee, payroll: res.data, period: payslipMonth });
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to create payslip"));
    } finally {
      setPayslipBusy(false);
    }
  };

  const { data: deductionTypes = [] } = useQuery({
    queryKey: ["deduction-types"],
    queryFn: async () => {
      const res = await api.get(`/deduction-types`);
      return res.data;
    },
  });

  const changeSalary = useMutation({
    mutationFn: async () => {
      if (!employee) return;
      const salary = parseFloat(newSalary);
      // previousSalary is worked out by the server
      await api.post(`/employees/${id}/salary-history`, { 
        newSalary: salary,
        effectiveDate: salaryDate || undefined,
        reason: salaryReason || null 
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["employee", id] });
      queryClient.invalidateQueries({ queryKey: ["payroll", id] });
      queryClient.invalidateQueries({ queryKey: ["salary-history", id] });
      queryClient.invalidateQueries({ queryKey: ["employees"] });
      setSalaryDialogOpen(false);
      setNewSalary("");
      setSalaryReason("");
      setSalaryDate("");
      toast.success("Salary updated");
    },
    onError: (err) => toast.error(err.response?.data?.message || err.message),
  });

  const editSalary = useMutation({
    mutationFn: async () => {
      await api.put(`/employees/${id}/salary-history/${editingHistory._id}`, {
        newSalary: parseFloat(editingHistory.newSalary),
        effectiveDate: editingHistory.effectiveDate,
        reason: editingHistory.reason || null,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["employee", id] });
      queryClient.invalidateQueries({ queryKey: ["payroll", id] });
      queryClient.invalidateQueries({ queryKey: ["salary-history", id] });
      queryClient.invalidateQueries({ queryKey: ["employees"] });
      setEditingHistory(null);
      toast.success("Salary record updated");
    },
    onError: (err) => toast.error(err.response?.data?.message || err.message),
  });

  const addDeduction = useMutation({
    mutationFn: async () => {
      await api.post(`/employees/${id}/deductions`, {
        deductionType: deductionForm.deduction_type_id,
        percentage: parseFloat(deductionForm.percentage),
        startDate: deductionForm.start_date,
        endDate: deductionForm.end_date || null,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["employee-deductions", id] });
      queryClient.invalidateQueries({ queryKey: ["payroll", id] });
      setDeductionDialogOpen(false);
      setDeductionForm({ 
        deduction_type_id: "", 
        percentage: "", 
        start_date: new Date().toISOString().split("T")[0], 
        end_date: "" 
      });
      toast.success("Deduction added");
    },
    onError: (err) => toast.error(err.message),
  });

  if (employeeError) {
    return (
      <div>
        <Button variant="ghost" className="employee-detail-back-btn" onClick={() => navigate("/employees")}>
          <ArrowLeft size={16} /> Back to Employees
        </Button>
        <EmptyState
          icon={UserX}
          title="Employee not found"
          description="This employee does not exist or could not be loaded."
          action={<Button variant="outline" onClick={() => navigate("/employees")}>Go to employees</Button>}
        />
      </div>
    );
  }

  if (isLoading || !employee) {
    return <LoadingState label="Loading employee..." />;
  }

  if (payrollError) {
    return (
      <div>
        <Button variant="ghost" className="employee-detail-back-btn" onClick={() => navigate("/employees")}>
          <ArrowLeft size={16} /> Back to Employees
        </Button>
        <EmptyState
          icon={UserX}
          title="Could not calculate payroll"
          description="Something went wrong while calculating payroll for this employee."
        />
      </div>
    );
  }

  if (!payroll) {
    return <LoadingState label="Calculating payroll..." />;
  }

  const monthlySalary = payroll.monthly.gross;
  const months = payroll.monthsPerYear;

  return (
    <div>
      <Button variant="ghost" className="employee-detail-back-btn" onClick={() => navigate("/employees")}>
        <ArrowLeft size={16} /> Back to Employees
      </Button>

      <div className="page-header">
        <div>
          <h1 className="page-title font-display">
            {employee.firstName} {employee.lastName}
          </h1>
          <p className="page-subtitle">
            #{employee.employeeNumber} · {employee.position?.title || "No position"} · {employee.position?.department || ""}
          </p>
        </div>
        <div className="page-actions">
          <Input
            type="month"
            aria-label="Payslip month"
            value={payslipMonth}
            onChange={(e) => setPayslipMonth(e.target.value)}
            className="month-input"
          />
          <Button variant="outline" size="sm" onClick={handlePayslip} disabled={!payslipMonth} loading={payslipBusy}>
            {!payslipBusy && <Download size={14} />} {payslipBusy ? "Creating..." : "Download payslip"}
          </Button>
          {slipPayroll && (
            <span
              className={`badge badge-lg ${slipPayroll.source === "locked" ? "badge-success" : "badge-accent"}`}
              title={
                slipPayroll.source === "locked"
                  ? "From the locked payroll run for this month. It never changes."
                  : "No locked payroll run for this month yet, so this is calculated live and can change."
              }
            >
              {slipPayroll.source === "locked" ? "Final (locked run)" : "Draft preview"}
            </span>
          )}
          <span className={`badge badge-lg ${employee.isActive ? "badge-success" : "badge-danger"}`}>
            {employee.isActive ? "Active" : "Inactive"}
          </span>
        </div>
      </div>

      {canSeeHistory && <div className="tabs" role="tablist" aria-label="Employee sections">
        {[["overview", "Overview"], ["history", "History"]].map(([id, label]) => (
          <button key={id} type="button" role="tab" id={`emp-tab-${id}`} aria-selected={tab === id} aria-controls="emp-panel" className="tab" onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>}

      <div id="emp-panel" role="tabpanel" aria-labelledby={`emp-tab-${tab}`}>
      {tab === "history" ? (
        <EmployeeHistory employeeId={id} />
      ) : (
      <>
      <div className="detail-grid">
        <Card>
          <CardHeader className="card-header-row">
            <CardTitle>Monthly Breakdown</CardTitle>
            {payroll.source === "locked" && <span className="badge badge-success">Locked run</span>}
          </CardHeader>
          <CardContent className="detail-list">
            {payroll.monthly.attendanceDeduction > 0 ? (
              <>
                <Row label="Basic Salary" value={payroll.monthly.basePay} />
                <Row
                  label={`Unpaid leave / absence (${payroll.monthly.attendance.deductionDays} ${payroll.monthly.attendance.deductionDays === 1 ? "day" : "days"})`}
                  value={-payroll.monthly.attendanceDeduction}
                  negative
                />
                <Row label="Gross Pay" value={monthlySalary} />
              </>
            ) : (
              <Row label="Gross Salary" value={monthlySalary} />
            )}
            <Row label={taxLabel({ taxDetail: payroll.monthly.taxDetail, taxRate: employee.taxRate, tax: payroll.monthly.tax })} value={-payroll.monthly.tax} negative />
            {payroll.monthly.deductions.map((d) => (
              <Row key={d.id} label={deductionLabel(d)} value={-d.amount} negative />
            ))}
            <div>
              <Row label="Net Salary" value={payroll.monthly.net} bold />
            </div>
            {payroll.monthly.employerContributions?.length > 0 && (
              <>
                <p className="form-hint">Paid by the employer on top of the salary, not deducted from it:</p>
                {payroll.monthly.employerContributions.map((c) => (
                  <Row key={c.name} label={deductionLabel(c)} value={c.amount} />
                ))}
              </>
            )}
            <p className="form-hint">
              {payroll.rules ? `Tax rules: ${payroll.rules.name}` : "Tax rules: none (the employee's own tax rate is used)"}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Yearly Breakdown ({months} Months)</CardTitle>
          </CardHeader>
          <CardContent className="detail-list">
            <Row label="Gross Salary" value={payroll.yearly.gross} />
            <Row label="Total Tax" value={-payroll.yearly.tax} negative />
            <Row label="Total Deductions" value={-payroll.yearly.totalDeductions} negative />
            <div>
              <Row label="Net Salary" value={payroll.yearly.net} bold />
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="detail-grid section-gap">
        {/* Change salary */}
        <Card>
          <CardHeader className="card-header-row">
            <CardTitle>Salary History</CardTitle>
            {!isReadOnly && (
<Dialog open={salaryDialogOpen} onOpenChange={setSalaryDialogOpen}>
              <DialogTrigger asChild>
                <Button size="sm" variant="outline">
                  <Pencil size={14} /> Change Salary
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader><DialogTitle>Change Salary</DialogTitle></DialogHeader>
                <form onSubmit={(e) => {
                  e.preventDefault();
                  const err = validateSalaryChange({ newSalary, effectiveDate: salaryDate, reason: salaryReason });
                  if (err) return toast.error(err);
                  changeSalary.mutate();
                }} className="form-stack">
                  <div>
                    <Label>Current Salary</Label>
                    <p className="current-salary">{money(monthlySalary, 0)}</p>
                  </div>
                  <div className="form-field">
                    <Label htmlFor="f28-new-monthly-salary">New Monthly Salary</Label>
                    <Input id="f28-new-monthly-salary" type="number" step={moneyStep()} min="0" value={newSalary} onChange={(e) => setNewSalary(e.target.value)} required />
                  </div>
                  <div className="form-field">
                    <Label htmlFor="f29-effective-date-optional-defaults-to-today">Effective Date (optional, defaults to today)</Label>
                    <Input id="f29-effective-date-optional-defaults-to-today" type="date" value={salaryDate} onChange={(e) => setSalaryDate(e.target.value)} />
                  </div>
                  <div className="form-field">
                    <Label htmlFor="f30-reason-optional">Reason (optional)</Label>
                    <Input id="f30-reason-optional" value={salaryReason} onChange={(e) => setSalaryReason(e.target.value)} />
                  </div>
                  <Button type="submit" variant="accent" className="btn-block" loading={changeSalary.isPending}>
                    {changeSalary.isPending ? "Saving..." : "Update Salary"}
                  </Button>
                </form>
              </DialogContent>
            </Dialog>
)}
          </CardHeader>
          <CardContent>
            <ListToolbar list={salaryList} searchLabel="Search salary changes" placeholder="Search reason or amount..." compact />
            <ListBody
              list={salaryList}
              noun="salary changes"
              empty={
                <EmptyState
                  compact
                  icon={History}
                  title="No salary changes yet"
                  description={isReadOnly ? "Raises and adjustments will be recorded here." : "Record a raise or adjustment and it will show up here."}
                  action={
                    !isReadOnly && (
                      <Button size="sm" variant="outline" onClick={() => setSalaryDialogOpen(true)}>
                        <Pencil size={14} /> Change Salary
                      </Button>
                    )
                  }
                />
              }
            >
              <div className="list-stack">
                {salaryList.items.map((h) => (
                  <div key={h._id} className="list-row">
                    <div>
                      <p className="cell-main">{money(h.previousSalary, 0)} → {money(h.newSalary, 0)}</p>
                      <p className="cell-sub">{h.reason || "No reason"}</p>
                    </div>
                    <div className="list-row-end">
                      <span className="cell-sub">{new Date(h.effectiveDate).toLocaleDateString()}</span>
                      {!isReadOnly && (
<Button
                        size="sm"
                        variant="ghost"
                        aria-label="Edit salary record"
                        onClick={() =>
                          setEditingHistory({
                            _id: h._id,
                            newSalary: String(h.newSalary),
                            effectiveDate: String(h.effectiveDate).slice(0, 10),
                            reason: h.reason || "",
                          })
                        }
                      >
                        <Pencil size={14} />
                      </Button>
)}
                    </div>
                  </div>
                ))}
              </div>
            </ListBody>
            <Pagination list={salaryList} noun="salary changes" />
          </CardContent>
        </Card>

        {/* Edit a salary history record */}
        <Dialog open={!!editingHistory} onOpenChange={(open) => !open && setEditingHistory(null)}>
          <DialogContent>
            <DialogHeader><DialogTitle>Edit Salary Record</DialogTitle></DialogHeader>
            {editingHistory && (
              <form onSubmit={(e) => {
                e.preventDefault();
                const err = validateSalaryChange(editingHistory);
                if (err) return toast.error(err);
                editSalary.mutate();
              }} className="form-stack">
                <div className="form-field">
                  <Label htmlFor="f31-new-monthly-salary">New Monthly Salary</Label>
                  <Input id="f31-new-monthly-salary" type="number" step={moneyStep()} min="0" value={editingHistory.newSalary} onChange={(e) => setEditingHistory({ ...editingHistory, newSalary: e.target.value })} required />
                </div>
                <div className="form-field">
                  <Label htmlFor="f32-effective-date">Effective Date</Label>
                  <Input id="f32-effective-date" type="date" value={editingHistory.effectiveDate} onChange={(e) => setEditingHistory({ ...editingHistory, effectiveDate: e.target.value })} required />
                </div>
                <div className="form-field">
                  <Label htmlFor="f33-reason-optional">Reason (optional)</Label>
                  <Input id="f33-reason-optional" value={editingHistory.reason} onChange={(e) => setEditingHistory({ ...editingHistory, reason: e.target.value })} />
                </div>
                <Button type="submit" variant="accent" className="btn-block" loading={editSalary.isPending}>
                  {editSalary.isPending ? "Saving..." : "Save Changes"}
                </Button>
              </form>
            )}
          </DialogContent>
        </Dialog>

        {/* Deductions */}
        <Card>
          <CardHeader className="card-header-row">
            <CardTitle>Deductions</CardTitle>
            {!isReadOnly && (
<Dialog open={deductionDialogOpen} onOpenChange={setDeductionDialogOpen}>
              <DialogTrigger asChild>
                <Button size="sm" variant="outline">
                  <Plus size={14} /> Add Deduction
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader><DialogTitle>Add Deduction</DialogTitle></DialogHeader>
                <form onSubmit={(e) => {
                  e.preventDefault();
                  const err = validateEmployeeDeduction({
                    deductionType: deductionForm.deduction_type_id,
                    percentage: deductionForm.percentage,
                    startDate: deductionForm.start_date,
                    endDate: deductionForm.end_date,
                  });
                  if (err) return toast.error(err);
                  addDeduction.mutate();
                }} className="form-stack">
                  <div className="form-field">
                    <Label htmlFor="f37-deduction-type">Deduction Type</Label>
                    <Select value={deductionForm.deduction_type_id} onValueChange={(v) => setDeductionForm({ ...deductionForm, deduction_type_id: v })}>
                      <SelectTrigger id="f37-deduction-type"><SelectValue placeholder="Select type" /></SelectTrigger>
                      <SelectContent>
                        {deductionTypes.filter((dt) => dt.isActive !== false).map((dt) => (
                          <SelectItem key={dt._id} value={dt._id}>{dt.name} ({dt.defaultPercentage}%)</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="form-field">
                    <Label htmlFor="f34-percentage">Percentage (%)</Label>
                    <Input id="f34-percentage" type="number" step="0.01" value={deductionForm.percentage} onChange={(e) => setDeductionForm({ ...deductionForm, percentage: e.target.value })} required />
                  </div>
                  <div className="form-field">
                    <Label htmlFor="f35-start-date">Start Date</Label>
                    <Input id="f35-start-date" type="date" value={deductionForm.start_date} onChange={(e) => setDeductionForm({ ...deductionForm, start_date: e.target.value })} required />
                  </div>
                  <div className="form-field">
                    <Label htmlFor="f36-end-date-optional">End Date (optional)</Label>
                    <Input id="f36-end-date-optional" type="date" value={deductionForm.end_date} onChange={(e) => setDeductionForm({ ...deductionForm, end_date: e.target.value })} />
                  </div>
                  <Button type="submit" variant="accent" className="btn-block" loading={addDeduction.isPending}>
                    {addDeduction.isPending ? "Adding..." : "Add Deduction"}
                  </Button>
                </form>
              </DialogContent>
            </Dialog>
)}
          </CardHeader>
          <CardContent>
            <ListToolbar list={deductionList} searchLabel="Search deductions" placeholder="Search deductions..." compact />
            <ListBody
              list={deductionList}
              noun="deductions"
              empty={
                <EmptyState
                  compact
                  icon={Receipt}
                  title="No deductions"
                  description={isReadOnly ? "Pension, housing and other deductions will be listed here." : "Add pension, housing or other deductions for this employee."}
                  action={
                    !isReadOnly && (
                      <Button size="sm" variant="outline" onClick={() => setDeductionDialogOpen(true)}>
                        <Plus size={14} /> Add Deduction
                      </Button>
                    )
                  }
                />
              }
            >
              <div className="list-stack">
                {deductionList.items.map((d) => (
                  <div key={d._id} className="list-row">
                    <div>
                      <p className="cell-main">{d.deductionType?.name}</p>
                      <p className="cell-sub">
                        {new Date(d.startDate).toLocaleDateString()} {d.endDate ? `→ ${ new Date(d.endDate).toLocaleDateString()}` : "(ongoing)"}
                      </p>
                    </div>
                    <div className="list-row-end">
                      <p className="cell-main">{d.percentage}%</p>
                      <span className={`badge ${d.isActive && !(d.endDate && new Date(d.endDate) < new Date()) ? "badge-success" : ""}`}>
                        {d.isActive && !(d.endDate && new Date(d.endDate) < new Date()) ? "Active" : "Ended"}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </ListBody>
            <Pagination list={deductionList} noun="deductions" />
          </CardContent>
        </Card>
      </div>

      <PortalAccountCard employeeId={employee._id} employeeEmail={employee.email} />
      </>
      )}
      </div>
    </div>
  );
}

function Row({ label, value, negative, bold }) {
  return (
    <div className={`detail-row${bold ? " detail-row-total" : ""}`}>
      <span className="detail-row-label">{label}</span>
      <span className={`detail-row-value${negative ? " negative" : ""}`}>
        {negative ? "−" : ""}{money(Math.abs(value), 2)}
      </span>
    </div>
  );
}
