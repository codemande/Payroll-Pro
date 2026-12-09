import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import api from "../services/api";
import { useAuth } from "../hooks/useAuth";


import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import EmptyState from "../components/EmptyState";
import PageHeader from "../components/PageHeader";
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
import { Plus, Users, Eye, Pencil, Trash2, UserX, UserCheck, Download, FileDown, Upload } from "lucide-react";
import { toast } from "sonner";
import ConfirmDialog from "../components/ConfirmDialog";
import { getErrorMessage } from "../lib/errors";
import { money } from "../lib/chartFormat";
import { getActiveCompany, moneyStep } from "../lib/currency";
import { downloadMonthPayslips } from "../lib/monthPayslips";
import { toCsv, downloadCsv } from "../lib/csv";
import { validateEmployee } from "../lib/validation";
import { employeesList } from "../lib/listConfigs";
import { useListQuery, useListSelection } from "../hooks/useListQuery";
import { useBulkMutation } from "../hooks/useBulkMutation";
import ListToolbar from "../components/list/ListToolbar";
import ListBody from "../components/list/ListBody";
import SortHeader from "../components/list/SortHeader";
import Pagination from "../components/list/Pagination";
import BulkBar from "../components/list/BulkBar";
import BulkResultDialog from "../components/list/BulkResultDialog";
import { PageCheckbox, RowCheckbox, MobileSelectAll } from "../components/list/RowCheckbox";


export default function EmployeesPage() {
  const { isReadOnly } = useAuth();
  const queryClient = useQueryClient();
  const list = useListQuery({ queryKey: ["employees"], url: "/employees", config: employeesList });
  const selected = useListSelection(list, (e) => e._id);
  const selection = isReadOnly ? null : selected; // the demo viewer sees no bulk or write controls
  const bulk = useBulkMutation({ url: "/employees/bulk", invalidate: [["employees"], ["payroll"], ["payroll-overview"], ["leave-balances"]] });
  const [bulkDelete, setBulkDelete] = useState(false);
  const [bulkExporting, setBulkExporting] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState(null); // employee form being edited
  const [deleting, setDeleting] = useState(null); // employee pending delete confirmation
  const [exportMonth, setExportMonth] = useState(new Date().toISOString().slice(0, 7));
  const [exporting, setExporting] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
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

  const employeeColumns = [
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
  ];

  // Every employee that matches the current search and filters (not just the page on screen), in the current order
  const fetchAllMatching = async () => (await api.get("/employees", { params: { ...list.filterParams, sort: list.state.sort, dir: list.state.dir } })).data;

  // The ticked employees: the rows ticked one by one, or everything matching when "select all matching" is on
  const fetchSelected = async () => (selection.allMatching ? fetchAllMatching() : selection.rows);

  const runExport = async (getRows, label) => {
    setBulkExporting(true);
    try {
      const rows = await getRows();
      if (rows.length === 0) return toast.info("There is nothing to export.");
      downloadCsv(`employees-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(rows, employeeColumns));
      toast.success(`${label}: ${rows.length} ${rows.length === 1 ? "employee" : "employees"}`);
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to export employees"));
    } finally {
      setBulkExporting(false);
    }
  };

  const bulkPayslipsForSelected = async () => {
    setBulkBusy(true);
    try {
      const rows = await fetchSelected();
      const count = await downloadMonthPayslips(exportMonth, { employeeIds: rows.map((e) => e._id) });
      if (count === 0) toast.info("None of the selected employees has a payslip for that month (inactive, or hired later).");
      else toast.success(`${count} ${count === 1 ? "payslip" : "payslips"} downloaded`);
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to create payslips"));
    } finally {
      setBulkBusy(false);
    }
  };

  const bulkAct = (action) => bulk.run({ action, ...selection.target() }, { onDone: selection.clear });

  // CSV of the server's payroll summary for the chosen month (active employees)
  // One PDF with every payslip of the chosen month (locked run, or a labelled draft preview)
  const bulkPayslips = async () => {
    setBulkBusy(true);
    try {
      if ((await downloadMonthPayslips(exportMonth)) === 0) toast.info("There are no active employees to make payslips for that month.");
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to create payslips"));
    } finally {
      setBulkBusy(false);
    }
  };

  const exportPayroll = async () => {
    setExporting(true);
    try {
      const res = await api.get("/payroll", { params: { period: exportMonth } });
      const { rows, totals } = res.data;
      const columns = [
        { header: "Employee #", value: (r) => r.employeeNumber },
        { header: "Name", value: (r) => r.name },
        { header: "Position", value: (r) => r.position },
        { header: "Base pay", value: (r) => r.basePay ?? r.gross },
        { header: "Unpaid leave days", value: (r) => r.unpaidLeaveDays ?? 0 },
        { header: "Absent days", value: (r) => r.absentDays ?? 0 },
        { header: "Unpaid leave / absence deduction", value: (r) => r.attendanceDeduction ?? 0 },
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
        basePay: Math.round((totals.gross + (totals.attendanceDeduction || 0)) * 100) / 100,
        unpaidLeaveDays: "",
        absentDays: "",
        attendanceDeduction: totals.attendanceDeduction || 0,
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

  const positionOptions = positions.map((p) => ({ value: p._id, label: p.title }));
  const addButton = (
    <Button variant="accent" onClick={() => setDialogOpen(true)}>
      <Plus size={16} /> Add Employee
    </Button>
  );

  return (
    <div>
      <PageHeader
        title="Employees"
        subtitle={list.isLoading ? "Loading..." : `${list.total} ${list.hasFilters ? "matching" : "total"} ${list.total === 1 ? "employee" : "employees"}`}
      >
        {!isReadOnly && (
          <Button variant="outline" asChild>
            <Link to="/employees/import"><Upload size={16} aria-hidden="true" /> Import</Link>
          </Button>
        )}
        {!isReadOnly && (
<Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
          <DialogTrigger asChild>
            <Button variant="accent">
              <Plus size={16} /> Add Employee
            </Button>
          </DialogTrigger>
          <DialogContent>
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
              className="form-grid"
            >
              <div className="form-field">
                <Label htmlFor="f1-employee">Employee #</Label>
                <Input id="f1-employee" value={form.employeeNumber} onChange={(e) => setForm({ ...form, employeeNumber: e.target.value })} required />
              </div>
              <div className="form-field">
                <Label htmlFor="f2-hire-date">Hire Date</Label>
                <Input id="f2-hire-date" type="date" value={form.hireDate} onChange={(e) => setForm({ ...form, hireDate: e.target.value })} required />
              </div>
              <div className="form-field">
                <Label htmlFor="f3-first-name">First Name</Label>
                <Input id="f3-first-name" value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} required />
              </div>
              <div className="form-field">
                <Label htmlFor="f4-last-name">Last Name</Label>
                <Input id="f4-last-name" value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} required />
              </div>
              <div className="form-field">
                <Label htmlFor="f5-email">Email</Label>
                <Input id="f5-email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
              </div>
              <div className="form-field">
                <Label htmlFor="f6-phone">Phone</Label>
                <Input id="f6-phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
              </div>
              <div className="form-field">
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
              <div className="form-field">
                <Label htmlFor="f7-base-salary-monthly">Base Salary (Monthly)</Label>
                <Input id="f7-base-salary-monthly" type="number" step={moneyStep()} min="0" value={form.baseSalary} onChange={(e) => setForm({ ...form, baseSalary: e.target.value })} required />
                <p className="form-hint">In {getActiveCompany().currency}</p>
              </div>
              <div className="form-field col-span-2">
                <Label htmlFor="f8-tax-rate">Tax Rate (%)</Label>
                <Input id="f8-tax-rate" type="number" step="0.01" min="0" max="100" value={form.taxRate} onChange={(e) => setForm({ ...form, taxRate: e.target.value })} required />
              </div>
              <div className="col-span-2">
                <Button type="submit" variant="accent" className="btn-block" loading={addEmployee.isPending}>
                  {addEmployee.isPending ? "Adding..." : "Add Employee"}
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
)}
      </PageHeader>

      <ListToolbar
        list={list}
        searchLabel="Search employees"
        placeholder="Search name, number, email or position..."
        filterOptions={{ positionId: positionOptions }}
        sortInHeader
      />

      {/* Exports: the CSV covers every employee matching the search and filters, not just this page */}
      <div className="toolbar">
        <Button variant="outline" size="sm" onClick={() => runExport(fetchAllMatching, "Exported")} loading={bulkExporting && !selection?.count} disabled={list.total === 0}>
          {!(bulkExporting && !selection?.count) && <Download size={14} />} Export employees (CSV){list.hasFilters ? ` (${list.total} matching)` : ""}
        </Button>
        <Input
          type="month"
          aria-label="Payroll month"
          value={exportMonth}
          onChange={(e) => setExportMonth(e.target.value)}
        />
        <Button variant="outline" size="sm" onClick={exportPayroll} disabled={!exportMonth} loading={exporting}>
          {!exporting && <Download size={14} />} {exporting ? "Exporting..." : "Export payroll (CSV)"}
        </Button>
        <Button variant="outline" size="sm" onClick={bulkPayslips} disabled={!exportMonth} loading={bulkBusy}>
          {!bulkBusy && <FileDown size={14} />} {bulkBusy ? "Creating..." : "All payslips (PDF)"}
        </Button>
      </div>

      <ListBody
        list={list}
        noun="employees"
        empty={
          <EmptyState
            icon={Users}
            title="No employees yet"
            description={isReadOnly ? "Employees will be listed here once they are added." : "Add your first employee to start calculating payroll."}
            action={!isReadOnly && addButton}
          />
        }
      >
        <MobileSelectAll selection={selection} />
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                {selection && (
                  <th className="cell-select"><PageCheckbox state={selection.pageState} onChange={selection.togglePage} /></th>
                )}
                <SortHeader list={list} sortKey="name">Employee</SortHeader>
                <SortHeader list={list} sortKey="position">Position</SortHeader>
                <SortHeader list={list} sortKey="salary" align="right">Monthly Salary</SortHeader>
                <SortHeader list={list} sortKey="taxRate" align="right">Tax Rate</SortHeader>
                <SortHeader list={list} sortKey="status" align="center">Status</SortHeader>
                <th className="text-center">Actions</th>
              </tr>
            </thead>
            <tbody>
              {list.items.map((emp) => (
                <tr key={emp._id} className={selection?.isSelected(emp) ? "is-selected" : undefined}>
                  {selection && (
                    <td className="cell-select" data-label="Select">
                      <RowCheckbox checked={selection.isSelected(emp)} onChange={() => selection.toggle(emp)} label={`Select ${emp.firstName} ${emp.lastName}`} />
                    </td>
                  )}
                  <td className="cell-title">
                    <div>
                      <p className="cell-main">{emp.firstName} {emp.lastName}</p>
                      <p className="cell-sub">#{emp.employeeNumber}</p>
                    </div>
                  </td>
                  <td data-label="Position">
                    {emp.position?.title || <span className="text-muted">—</span>}
                  </td>
                  <td data-label="Monthly salary" className="text-right font-medium tabular">
                    {money(emp.baseSalary, 2)}
                  </td>
                  <td data-label="Tax rate" className="text-right tabular">{emp.taxRate}%</td>
                  <td data-label="Status" className="text-center">
                    <span className={`badge ${emp.isActive ? "badge-success" : "badge-danger"}`}>
                      {emp.isActive ? "Active" : "Inactive"}
                    </span>
                  </td>
                  <td className="text-center cell-actions">
                    <div className="row-actions">
                      <Button asChild variant="ghost" size="sm" className="icon-action">
                        <Link to={`/employees/${emp._id}`}>
                          <Eye size={16} /> View
                        </Link>
                      </Button>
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
      </ListBody>

      <Pagination list={list} noun="employees" />

      <BulkBar list={list} selection={selection} noun="employee" nouns="employees">
        <Button variant="outline" size="sm" onClick={() => runExport(fetchSelected, "Exported selected")} loading={bulkExporting} disabled={bulk.isPending}>
          {!bulkExporting && <Download size={14} />} Export CSV
        </Button>
        <Button variant="outline" size="sm" onClick={bulkPayslipsForSelected} loading={bulkBusy} disabled={bulk.isPending || !exportMonth} title={`Payslips for ${exportMonth}`}>
          {!bulkBusy && <FileDown size={14} />} Payslips (PDF)
        </Button>
        <Button variant="outline" size="sm" onClick={() => bulkAct("deactivate")} loading={bulk.pendingAction === "deactivate"} disabled={bulk.isPending}>
          {bulk.pendingAction !== "deactivate" && <UserX size={14} />} Deactivate
        </Button>
        <Button variant="outline" size="sm" onClick={() => bulkAct("reactivate")} loading={bulk.pendingAction === "reactivate"} disabled={bulk.isPending}>
          {bulk.pendingAction !== "reactivate" && <UserCheck size={14} />} Reactivate
        </Button>
        <Button variant="destructive" size="sm" onClick={() => setBulkDelete(true)} disabled={bulk.isPending}>
          <Trash2 size={14} /> Delete
        </Button>
      </BulkBar>

      {/* Edit employee */}
      <Dialog open={!!editing} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent>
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
              className="form-grid"
            >
              <div className="form-field">
                <Label htmlFor="f9-employee">Employee #</Label>
                <Input id="f9-employee" value={editing.employeeNumber} onChange={(e) => setEditing({ ...editing, employeeNumber: e.target.value })} required />
              </div>
              <div className="form-field">
                <Label htmlFor="f10-hire-date">Hire Date</Label>
                <Input id="f10-hire-date" type="date" value={editing.hireDate} onChange={(e) => setEditing({ ...editing, hireDate: e.target.value })} required />
              </div>
              <div className="form-field">
                <Label htmlFor="f11-first-name">First Name</Label>
                <Input id="f11-first-name" value={editing.firstName} onChange={(e) => setEditing({ ...editing, firstName: e.target.value })} required />
              </div>
              <div className="form-field">
                <Label htmlFor="f12-last-name">Last Name</Label>
                <Input id="f12-last-name" value={editing.lastName} onChange={(e) => setEditing({ ...editing, lastName: e.target.value })} required />
              </div>
              <div className="form-field">
                <Label htmlFor="f13-email">Email</Label>
                <Input id="f13-email" type="email" value={editing.email} onChange={(e) => setEditing({ ...editing, email: e.target.value })} />
              </div>
              <div className="form-field">
                <Label htmlFor="f14-phone">Phone</Label>
                <Input id="f14-phone" value={editing.phone} onChange={(e) => setEditing({ ...editing, phone: e.target.value })} />
              </div>
              <div className="form-field">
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
              <div className="form-field">
                <Label htmlFor="f15-tax-rate">Tax Rate (%)</Label>
                <Input id="f15-tax-rate" type="number" step="0.01" min="0" max="100" value={editing.taxRate} onChange={(e) => setEditing({ ...editing, taxRate: e.target.value })} required />
              </div>
              <p className="form-hint col-span-2">
                To change the salary, use "Change Salary" on the employee's detail page so it is recorded in the salary history.
              </p>
              <div className="col-span-2">
                <Button type="submit" variant="accent" className="btn-block" loading={updateEmployee.isPending}>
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

      <ConfirmDialog
        open={bulkDelete}
        onOpenChange={(open) => !open && !bulk.isPending && setBulkDelete(false)}
        title={`Delete ${selection?.count ?? 0} selected ${selection?.count === 1 ? "employee" : "employees"}?`}
        description="Only inactive employees are deleted, and it permanently removes their deductions and salary history. Active employees in the selection are skipped (deactivate them first). Locked payroll runs are never touched. This cannot be undone."
        confirmLabel="Delete inactive"
        pending={bulk.isPending}
        onConfirm={() => bulk.run({ action: "delete", ...selection.target() }, { onDone: selection.clear, onSettled: () => setBulkDelete(false) })}
      />
      <BulkResultDialog result={bulk.result} onClose={bulk.clearResult} />
    </div>
  );
}