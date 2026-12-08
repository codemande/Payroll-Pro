import { useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import api from "../services/api";
import { useAuth } from "../hooks/useAuth";

import { downloadPayslip } from "../lib/payslip";
import { getErrorMessage } from "../lib/errors";
import { validateSalaryChange, validateEmployeeDeduction } from "../lib/validation";

import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "../components/ui/card";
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
import { ArrowLeft, Plus, Pencil, Download } from "lucide-react";

import { toast } from "sonner";
import "../styles/actions.css"; 
import "../styles/employee-detail.css";

export default function EmployeeDetailPage() {
  const { isReadOnly } = useAuth();
  const { id } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  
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

  const { data: deductions = [] } = useQuery({
    queryKey: ["employee-deductions", id],
    queryFn: async () => {
      const res = await api.get(`/employees/${id}/deductions`);
      return res.data;
    },
  });

  const { data: salaryHistory = [] } = useQuery({
    queryKey: ["salary-history", id],
    queryFn: async () => {
      const res = await api.get(`/employees/${id}/salary-history`);
      return res.data;
    },
  });

  // Payroll is calculated on the server (single source of truth)
  const { data: payroll, isError: payrollError } = useQuery({
    queryKey: ["payroll", id],
    queryFn: async () => {
      const res = await api.get(`/payroll/${id}`);
      return res.data;
    },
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
      <div className="employee-detail-page">
        <Button variant="ghost" className="employee-detail-back-btn" onClick={() => navigate("/employees")}>
          <ArrowLeft size={16} /> Back to Employees
        </Button>
        <p className="employee-detail-loading">Employee not found or could not be loaded.</p>
      </div>
    );
  }

  if (isLoading || !employee) {
    return <p className="employee-detail-loading">Loading...</p>;
  }

  if (payrollError) {
    return <p className="employee-detail-loading">Could not calculate payroll for this employee.</p>;
  }

  if (!payroll) {
    return <p className="employee-detail-loading">Loading...</p>;
  }

  const monthlySalary = payroll.monthly.gross;
  const months = payroll.monthsPerYear;

  return (
    <div className="employee-detail-page">
      <Button variant="ghost" className="employee-detail-back-btn" onClick={() => navigate("/employees")}>
        <ArrowLeft size={16} /> Back to Employees
      </Button>

      <div className="employee-detail-header">
        <div>
          <h1 className="employee-detail-name font-display">
            {employee.firstName} {employee.lastName}
          </h1>
          <p className="employee-detail-info">
            #{employee.employeeNumber} · {employee.position?.title || "No position"} · {employee.position?.department || ""}
          </p>
        </div>
        <div className="row-actions">
          <Input
            type="month"
            aria-label="Payslip month"
            value={payslipMonth}
            onChange={(e) => setPayslipMonth(e.target.value)}
            style={{ width: "10.5rem" }}
          />
          <Button variant="outline" size="sm" onClick={handlePayslip} disabled={payslipBusy || !payslipMonth}>
            <Download size={14} /> {payslipBusy ? "Creating..." : "Download payslip"}
          </Button>
          <span className={`employee-detail-status ${employee.isActive ? "active" : "inactive"}`}>
            {employee.isActive ? "Active" : "Inactive"}
          </span>
        </div>
      </div>

      <div className="employee-detail-grid">
        <Card className="employee-detail-card-border">
          <CardHeader className="employee-detail-card-header-flex">
            <CardTitle className="employee-detail-card-title">Monthly Breakdown</CardTitle>
          </CardHeader>
          <CardContent className="employee-detail-card-content">
            <Row label="Gross Salary" value={monthlySalary} />
            <Row label={`Tax (${employee.taxRate}%)`} value={-payroll.monthly.tax} negative />
            {payroll.monthly.deductions.map((d) => (
              <Row key={d.id} label={`${d.name} (${d.percentage}%)`} value={-d.amount} negative />
            ))}
            <div className="employee-detail-net-wrapper">
              <Row label="Net Salary" value={payroll.monthly.net} bold />
            </div>
          </CardContent>
        </Card>

        <Card className="employee-detail-card-border">
          <CardHeader>
            <CardTitle className="employee-detail-card-title">Yearly Breakdown ({months} Months)</CardTitle>
          </CardHeader>
          <CardContent className="employee-detail-card-content">
            <Row label="Gross Salary" value={payroll.yearly.gross} />
            <Row label="Total Tax" value={-payroll.yearly.tax} negative />
            <Row label="Total Deductions" value={-payroll.yearly.totalDeductions} negative />
            <div className="employee-detail-net-wrapper">
              <Row label="Net Salary" value={payroll.yearly.net} bold />
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="employee-detail-grid management">
        {/* Change salary */}
        <Card className="employee-detail-card-border">
          <CardHeader className="employee-detail-card-header-flex">
            <CardTitle className="employee-detail-card-title">Salary History</CardTitle>
            {!isReadOnly && (
<Dialog open={salaryDialogOpen} onOpenChange={setSalaryDialogOpen}>
              <DialogTrigger asChild>
                <Button size="sm" variant="outline" className="employee-detail-action-btn">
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
                }} className="employee-detail-form">
                  <div>
                    <Label>Current Salary</Label>
                    <p className="employee-detail-current-salary">${monthlySalary.toLocaleString()}</p>
                  </div>
                  <div className="employee-detail-form-spacing">
                    <Label htmlFor="f28-new-monthly-salary">New Monthly Salary</Label>
                    <Input id="f28-new-monthly-salary" type="number" step="0.01" min="0" value={newSalary} onChange={(e) => setNewSalary(e.target.value)} required />
                  </div>
                  <div className="employee-detail-form-spacing">
                    <Label htmlFor="f29-effective-date-optional-defaults-to-today">Effective Date (optional, defaults to today)</Label>
                    <Input id="f29-effective-date-optional-defaults-to-today" type="date" value={salaryDate} onChange={(e) => setSalaryDate(e.target.value)} />
                  </div>
                  <div className="employee-detail-form-spacing">
                    <Label htmlFor="f30-reason-optional">Reason (optional)</Label>
                    <Input id="f30-reason-optional" value={salaryReason} onChange={(e) => setSalaryReason(e.target.value)} />
                  </div>
                  <Button type="submit" className="employee-detail-submit-btn" disabled={changeSalary.isPending}>
                    Update Salary
                  </Button>
                </form>
              </DialogContent>
            </Dialog>
)}
          </CardHeader>
          <CardContent>
            {salaryHistory.length === 0 ? (
              <p className="employee-detail-empty">No salary changes recorded.</p>
            ) : (
              <div className="employee-detail-list">
                {salaryHistory.map((h) => (
                  <div key={h._id} className="employee-detail-list-item">
                    <div>
                      <p className="employee-detail-list-main">${Number(h.previousSalary).toLocaleString()} → ${Number(h.newSalary).toLocaleString()}</p>
                      <p className="employee-detail-subtext">{h.reason || "No reason"}</p>
                    </div>
                    <div className="employee-detail-item-right">
                      <span className="employee-detail-subtext">{new Date(h.effectiveDate).toLocaleDateString()}</span>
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
            )}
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
              }} className="employee-detail-form">
                <div className="employee-detail-form-spacing">
                  <Label htmlFor="f31-new-monthly-salary">New Monthly Salary</Label>
                  <Input id="f31-new-monthly-salary" type="number" step="0.01" min="0" value={editingHistory.newSalary} onChange={(e) => setEditingHistory({ ...editingHistory, newSalary: e.target.value })} required />
                </div>
                <div className="employee-detail-form-spacing">
                  <Label htmlFor="f32-effective-date">Effective Date</Label>
                  <Input id="f32-effective-date" type="date" value={editingHistory.effectiveDate} onChange={(e) => setEditingHistory({ ...editingHistory, effectiveDate: e.target.value })} required />
                </div>
                <div className="employee-detail-form-spacing">
                  <Label htmlFor="f33-reason-optional">Reason (optional)</Label>
                  <Input id="f33-reason-optional" value={editingHistory.reason} onChange={(e) => setEditingHistory({ ...editingHistory, reason: e.target.value })} />
                </div>
                <Button type="submit" className="employee-detail-submit-btn" disabled={editSalary.isPending}>
                  Save Changes
                </Button>
              </form>
            )}
          </DialogContent>
        </Dialog>

        {/* Deductions */}
        <Card className="employee-detail-card-border">
          <CardHeader className="employee-detail-card-header-flex">
            <CardTitle className="employee-detail-card-title">Deductions</CardTitle>
            {!isReadOnly && (
<Dialog open={deductionDialogOpen} onOpenChange={setDeductionDialogOpen}>
              <DialogTrigger asChild>
                <Button size="sm" variant="outline" className="employee-detail-action-btn">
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
                }} className="employee-detail-form">
                  <div className="employee-detail-form-spacing">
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
                  <div className="employee-detail-form-spacing">
                    <Label htmlFor="f34-percentage">Percentage (%)</Label>
                    <Input id="f34-percentage" type="number" step="0.01" value={deductionForm.percentage} onChange={(e) => setDeductionForm({ ...deductionForm, percentage: e.target.value })} required />
                  </div>
                  <div className="employee-detail-form-spacing">
                    <Label htmlFor="f35-start-date">Start Date</Label>
                    <Input id="f35-start-date" type="date" value={deductionForm.start_date} onChange={(e) => setDeductionForm({ ...deductionForm, start_date: e.target.value })} required />
                  </div>
                  <div className="employee-detail-form-spacing">
                    <Label htmlFor="f36-end-date-optional">End Date (optional)</Label>
                    <Input id="f36-end-date-optional" type="date" value={deductionForm.end_date} onChange={(e) => setDeductionForm({ ...deductionForm, end_date: e.target.value })} />
                  </div>
                  <Button type="submit" className="employee-detail-submit-btn" disabled={addDeduction.isPending}>
                    Add Deduction
                  </Button>
                </form>
              </DialogContent>
            </Dialog>
)}
          </CardHeader>
          <CardContent>
            {deductions.length === 0 ? (
              <p className="employee-detail-empty">No deductions active.</p>
            ) : (
              <div className="employee-detail-list">
                {deductions.map((d) => (
                  <div key={d._id} className="employee-detail-list-item">
                    <div>
                      <p className="employee-detail-item-name">{d.deductionType?.name}</p>
                      <p className="employee-detail-subtext">
                        {new Date(d.startDate).toLocaleDateString()} {d.endDate ? `→ ${ new Date(d.endDate).toLocaleDateString()}` : "(ongoing)"}
                      </p>
                    </div>
                    <div className="employee-detail-item-right">
                      <p className="employee-detail-item-name">{d.percentage}%</p>
                      <span className={`employee-detail-status-small ${d.isActive && !(d.endDate && new Date(d.endDate) < new Date()) ? "active" : "ended"}`}>
                        {d.isActive && !(d.endDate && new Date(d.endDate) < new Date()) ? "Active" : "Ended"}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function Row({ label, value, negative, bold }) {
  return (
    <div className="employee-detail-row">
      <span className={`employee-detail-row-label ${bold ? "bold" : "muted"}`}>
        {label}
      </span>
      <span className={`employee-detail-row-value ${bold ? "bold" : "medium"} ${negative ? "negative" : "primary"}`}>
        {negative ? "−" : ""}${Math.abs(value).toLocaleString(undefined, { minimumFractionDigits: 2 })}
      </span>
    </div>
  );
}