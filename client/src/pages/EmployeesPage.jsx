import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import api from "../services/api";
import { useAuth } from "../hooks/useAuth";


import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "../components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "../components/ui/dialog";
import { Label } from "../components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../components/ui/select";
import { Plus, Search, Eye, Pencil, Trash2, UserX, UserCheck, Download } from "lucide-react";
import { toast } from "sonner";
import ConfirmDialog from "../components/ConfirmDialog";
import { getErrorMessage } from "../lib/errors";
import { toCsv, downloadCsv } from "../lib/csv";
import { validateEmployee } from "../lib/validation";

import "../styles/employees.css";
import "../styles/actions.css";

export default function EmployeesPage() {
  const { isReadOnly } = useAuth();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState(null); // employee form being edited
  const [deleting, setDeleting] = useState(null); // employee pending delete confirmation
  const [exportMonth, setExportMonth] = useState(new Date().toISOString().slice(0, 7));
  const [exporting, setExporting] = useState(false);
  const [form, setForm] = useState({
    employeeNumber: "",
    firstName: "",
    lastName: "",
    email: "",
    phone: "",
    position: "",
    baseSalary: "",
    taxRate: "",
    hireDate: new Date().toISOString().split("T")[0],
  });

  const { data: employees = [], isLoading } = useQuery({
    queryKey: ["employees"],
    queryFn: async () => {
      const res = await api.get("/employees");
      return res.data;
    },
  });

  const { data: positions = [] } = useQuery({
    queryKey: ["positions"],
    queryFn: async () => {
      const res = await api.get("/positions");
      return res.data;
    },
  });

  const addEmployee = useMutation({
    mutationFn: async () => {
      await api.post("/employees", {
        ...form,
        baseSalary: Number(form.baseSalary),
        taxRate: Number(form.taxRate),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["employees"] });
      setDialogOpen(false);
      setForm({ 
        employeeNumber: "", 
        firstName: "", 
        lastName: "", 
        email: "", 
        phone: "", 
        position: "", 
        baseSalary: "", 
        taxRate: "", 
        hireDate: new Date().toISOString().split("T")[0] 
      });
      toast.success("Employee added successfully");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const refreshEmployee = (empId) => {
    queryClient.invalidateQueries({ queryKey: ["employees"] });
    queryClient.invalidateQueries({ queryKey: ["employee", empId] });
    queryClient.invalidateQueries({ queryKey: ["payroll", empId] });
  };

  const updateEmployee = useMutation({
    mutationFn: async () => {
      const { _id, ...fields } = editing;
      await api.put(`/employees/${_id}`, fields);
      return _id;
    },
    onSuccess: (empId) => {
      refreshEmployee(empId);
      setEditing(null);
      toast.success("Employee updated");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const setActive = useMutation({
    mutationFn: async (emp) => {
      await api.put(`/employees/${emp._id}`, { isActive: !emp.isActive });
      return emp;
    },
    onSuccess: (emp) => {
      refreshEmployee(emp._id);
      toast.success(emp.isActive ? "Employee deactivated" : "Employee reactivated");
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  });

  const deleteEmployee = useMutation({
    mutationFn: async (emp) => {
      const res = await api.delete(`/employees/${emp._id}`);
      return res.data;
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["employees"] });
      setDeleting(null);
      toast.success(data?.message || "Employee deleted");
    },
    onError: (err) => {
      setDeleting(null);
      toast.error(getErrorMessage(err));
    },
  });

  // CSV of the employees currently shown (respects the search box)
  const exportEmployees = () => {
    const csv = toCsv(filtered, [
      { header: "Employee #", value: (e) => e.employeeNumber },
      { header: "First name", value: (e) => e.firstName },
      { header: "Last name", value: (e) => e.lastName },
      { header: "Email", value: (e) => e.email },
      { header: "Phone", value: (e) => e.phone },
      { header: "Position", value: (e) => e.position?.title },
      { header: "Department", value: (e) => e.position?.department },
      { header: "Hire date", value: (e) => (e.hireDate ? String(e.hireDate).slice(0, 10) : "") },
      { header: "Status", value: (e) => (e.isActive ? "Active" : "Inactive") },
      { header: "Monthly salary", value: (e) => e.baseSalary },
      { header: "Tax rate (%)", value: (e) => e.taxRate },
    ]);
    downloadCsv(`employees-${new Date().toISOString().slice(0, 10)}.csv`, csv);
  };

  // CSV of the server's payroll summary for the chosen month (active employees)
  const exportPayroll = async () => {
    setExporting(true);
    try {
      const res = await api.get("/payroll", { params: { period: exportMonth } });
      const { rows, totals } = res.data;
      const columns = [
        { header: "Employee #", value: (r) => r.employeeNumber },
        { header: "Name", value: (r) => r.name },
        { header: "Position", value: (r) => r.position },
        { header: "Gross", value: (r) => r.gross },
        { header: "Tax", value: (r) => r.tax },
        { header: "Other deductions", value: (r) => r.totalDeductions },
        { header: "Net", value: (r) => r.net },
        { header: "Yearly net", value: (r) => r.yearlyNet },
      ];
      const totalRow = {
        employeeNumber: "",
        name: "TOTAL",
        position: "",
        gross: totals.gross,
        tax: totals.tax,
        totalDeductions: totals.totalDeductions,
        net: totals.net,
        yearlyNet: totals.yearlyNet,
      };
      downloadCsv(`payroll-${exportMonth}.csv`, toCsv([...rows, totalRow], columns));
      toast.success("Payroll exported");
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to export payroll"));
    } finally {
      setExporting(false);
    }
  };

  const openEdit = (emp) =>
    setEditing({
      _id: emp._id,
      employeeNumber: emp.employeeNumber || "",
      firstName: emp.firstName || "",
      lastName: emp.lastName || "",
      email: emp.email || "",
      phone: emp.phone || "",
      position: emp.position?._id || "",
      taxRate: String(emp.taxRate ?? ""),
      hireDate: emp.hireDate ? String(emp.hireDate).slice(0, 10) : "",
    });

  const filtered = employees.filter((e) =>
    `${e.firstName} ${e.lastName} ${e.employeeNumber} ${e.position?.title || ""}`
      .toLowerCase()
      .includes(search.toLowerCase())
  );

  return (
    <div className="employees-container">
      <div className="employees-header">
        <div>
          <h1 className="employees-title font-display">Employees</h1>
          <p className="employees-subtitle">{employees.length} total employees</p>
        </div>
        {!isReadOnly && (
<Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
          <DialogTrigger asChild>
            <Button className="employees-add-btn">
              <Plus size={16} /> Add Employee
            </Button>
          </DialogTrigger>
          <DialogContent className="employees-dialog">
            <DialogHeader>
              <DialogTitle>Add New Employee</DialogTitle>
            </DialogHeader>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const err = validateEmployee(form);
                if (err) return toast.error(err);
                addEmployee.mutate();
              }}
              className="employees-form-grid"
            >
              <div className="employees-form-item">
                <Label htmlFor="f1-employee">Employee #</Label>
                <Input id="f1-employee" value={form.employeeNumber} onChange={(e) => setForm({ ...form, employeeNumber: e.target.value })} required />
              </div>
              <div className="employees-form-item">
                <Label htmlFor="f2-hire-date">Hire Date</Label>
                <Input id="f2-hire-date" type="date" value={form.hireDate} onChange={(e) => setForm({ ...form, hireDate: e.target.value })} required />
              </div>
              <div className="employees-form-item">
                <Label htmlFor="f3-first-name">First Name</Label>
                <Input id="f3-first-name" value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} required />
              </div>
              <div className="employees-form-item">
                <Label htmlFor="f4-last-name">Last Name</Label>
                <Input id="f4-last-name" value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} required />
              </div>
              <div className="employees-form-item">
                <Label htmlFor="f5-email">Email</Label>
                <Input id="f5-email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
              </div>
              <div className="employees-form-item">
                <Label htmlFor="f6-phone">Phone</Label>
                <Input id="f6-phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
              </div>
              <div className="employees-form-item">
                <Label htmlFor="f16-position">Position</Label>
                <Select value={form.position} onValueChange={(v) => setForm({ ...form, position: v })}>
                  <SelectTrigger id="f16-position"><SelectValue placeholder="Select position" /></SelectTrigger>
                  <SelectContent>
                    {positions.map((p) => (
                      <SelectItem key={p._id} value={p._id}>{p.title}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="employees-form-item">
                <Label htmlFor="f7-base-salary-monthly">Base Salary (Monthly)</Label>
                <Input id="f7-base-salary-monthly" type="number" step="0.01" min="0" value={form.baseSalary} onChange={(e) => setForm({ ...form, baseSalary: e.target.value })} required />
              </div>
              <div className="employees-form-item col-span-2">
                <Label htmlFor="f8-tax-rate">Tax Rate (%)</Label>
                <Input id="f8-tax-rate" type="number" step="0.01" min="0" max="100" value={form.taxRate} onChange={(e) => setForm({ ...form, taxRate: e.target.value })} required />
              </div>
              <div className="col-span-2">
                <Button type="submit" className="employees-submit-btn" disabled={addEmployee.isPending}>
                  {addEmployee.isPending ? "Adding..." : "Add Employee"}
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
)}
      </div>

      {/* Export */}
      <div className="row-actions" style={{ marginBottom: "1rem", flexWrap: "wrap" }}>
        <Button variant="outline" size="sm" onClick={exportEmployees} disabled={filtered.length === 0}>
          <Download size={14} /> Export employees (CSV)
        </Button>
        <Input
          type="month"
          aria-label="Payroll month"
          value={exportMonth}
          onChange={(e) => setExportMonth(e.target.value)}
          style={{ width: "10.5rem" }}
        />
        <Button variant="outline" size="sm" onClick={exportPayroll} disabled={exporting || !exportMonth}>
          <Download size={14} /> {exporting ? "Exporting..." : "Export payroll (CSV)"}
        </Button>
      </div>

      {/* Search */}
      <div className="employees-search-wrapper">
        <Search className="employees-search-icon" size={16} />
        <Input
          aria-label="Search employees" placeholder="Search by name, number, or position..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="employees-search-input"
        />
      </div>

      {isLoading ? (
        <p className="employees-loading">Loading...</p>
      ) : filtered.length === 0 ? (
        <Card className="employees-empty-card">
          <CardContent className="employees-empty-content">
            {search ? "No employees match your search." : "No employees yet. Add your first employee to get started."}
          </CardContent>
        </Card>
      ) : (
        <div className="employees-table-container">
          <table className="employees-table">
            <thead>
              <tr className="employees-table-header-row">
                <th className="employees-th text-left">Employee</th>
                <th className="employees-th text-left">Position</th>
                <th className="employees-th text-right">Monthly Salary</th>
                <th className="employees-th text-right">Tax Rate</th>
                <th className="employees-th text-center">Status</th>
                <th className="employees-th text-center">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((emp) => (
                <tr key={emp._id} className="employees-table-row">
                  <td className="employees-td">
                    <div>
                      <p className="employees-name-text">{emp.firstName} {emp.lastName}</p>
                      <p className="employees-number-text">#{emp.employeeNumber}</p>
                    </div>
                  </td>
                  <td className="employees-td text-foreground">
                    {emp.position?.title || <span className="employees-muted-text">—</span>}
                  </td>
                  <td className="employees-td text-right font-medium text-foreground">
                    ${Number(emp.baseSalary).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                  </td>
                  <td className="employees-td text-right text-foreground">{emp.taxRate}%</td>
                  <td className="employees-td text-center">
                    <span className={`employees-status-badge ${emp.isActive ? "active" : "inactive"}`}>
                      {emp.isActive ? "Active" : "Inactive"}
                    </span>
                  </td>
                  <td className="employees-td text-center">
                    <div className="row-actions">
                      <Link to={`/employees/${emp._id}`}>
                        <Button variant="ghost" size="sm" className="employees-view-btn">
                          <Eye size={16} /> View
                        </Button>
                      </Link>
                      {!isReadOnly && (
<>
<Button variant="ghost" size="sm" className="icon-action" aria-label="Edit employee" title="Edit" onClick={() => openEdit(emp)}>
                        <Pencil size={16} />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="icon-action"
                        aria-label={emp.isActive ? "Deactivate employee" : "Reactivate employee"}
                        title={emp.isActive ? "Deactivate" : "Reactivate"}
                        disabled={setActive.isPending}
                        onClick={() => setActive.mutate(emp)}
                      >
                        {emp.isActive ? <UserX size={16} /> : <UserCheck size={16} />}
                      </Button>
                      <Button variant="ghost" size="sm" className="icon-action icon-action-danger" aria-label="Delete employee" title="Delete" onClick={() => setDeleting(emp)}>
                        <Trash2 size={16} />
                      </Button>
</>
)}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Edit employee */}
      <Dialog open={!!editing} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="employees-dialog">
          <DialogHeader>
            <DialogTitle>Edit Employee</DialogTitle>
          </DialogHeader>
          {editing && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const err = validateEmployee(editing);
                if (err) return toast.error(err);
                updateEmployee.mutate();
              }}
              className="employees-form-grid"
            >
              <div className="employees-form-item">
                <Label htmlFor="f9-employee">Employee #</Label>
                <Input id="f9-employee" value={editing.employeeNumber} onChange={(e) => setEditing({ ...editing, employeeNumber: e.target.value })} required />
              </div>
              <div className="employees-form-item">
                <Label htmlFor="f10-hire-date">Hire Date</Label>
                <Input id="f10-hire-date" type="date" value={editing.hireDate} onChange={(e) => setEditing({ ...editing, hireDate: e.target.value })} required />
              </div>
              <div className="employees-form-item">
                <Label htmlFor="f11-first-name">First Name</Label>
                <Input id="f11-first-name" value={editing.firstName} onChange={(e) => setEditing({ ...editing, firstName: e.target.value })} required />
              </div>
              <div className="employees-form-item">
                <Label htmlFor="f12-last-name">Last Name</Label>
                <Input id="f12-last-name" value={editing.lastName} onChange={(e) => setEditing({ ...editing, lastName: e.target.value })} required />
              </div>
              <div className="employees-form-item">
                <Label htmlFor="f13-email">Email</Label>
                <Input id="f13-email" type="email" value={editing.email} onChange={(e) => setEditing({ ...editing, email: e.target.value })} />
              </div>
              <div className="employees-form-item">
                <Label htmlFor="f14-phone">Phone</Label>
                <Input id="f14-phone" value={editing.phone} onChange={(e) => setEditing({ ...editing, phone: e.target.value })} />
              </div>
              <div className="employees-form-item">
                <Label htmlFor="f17-position">Position</Label>
                <Select value={editing.position} onValueChange={(v) => setEditing({ ...editing, position: v })}>
                  <SelectTrigger id="f17-position"><SelectValue placeholder="Select position" /></SelectTrigger>
                  <SelectContent>
                    {positions.map((p) => (
                      <SelectItem key={p._id} value={p._id}>{p.title}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="employees-form-item">
                <Label htmlFor="f15-tax-rate">Tax Rate (%)</Label>
                <Input id="f15-tax-rate" type="number" step="0.01" min="0" max="100" value={editing.taxRate} onChange={(e) => setEditing({ ...editing, taxRate: e.target.value })} required />
              </div>
              <p className="employees-muted-text col-span-2">
                To change the salary, use "Change Salary" on the employee's detail page so it is recorded in the salary history.
              </p>
              <div className="col-span-2">
                <Button type="submit" className="employees-submit-btn" disabled={updateEmployee.isPending}>
                  {updateEmployee.isPending ? "Saving..." : "Save Changes"}
                </Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* Delete confirmation */}
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(open) => !open && !deleteEmployee.isPending && setDeleting(null)}
        title={deleting ? `Delete ${deleting.firstName} ${deleting.lastName}?` : ""}
        description={
          deleting?.isActive
            ? "This employee is active. Deactivate them first (the user icon); deleting is only possible for inactive employees because it permanently removes their deductions and salary history."
            : "This permanently deletes the employee together with their deductions and salary history. This cannot be undone."
        }
        pending={deleteEmployee.isPending}
        onConfirm={() => deleteEmployee.mutate(deleting)}
      />
    </div>
  );
}