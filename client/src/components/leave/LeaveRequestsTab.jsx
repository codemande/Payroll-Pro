import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { Check, X, Pencil, Trash2, Plus, CalendarDays } from "lucide-react";
import api from "../../services/api";
import { useAuth } from "../../hooks/useAuth";
import { useRefreshLeaveData } from "../../hooks/useRefreshLeaveData";
import { Button } from "../ui/button";
import { Label } from "../ui/label";
import { Textarea } from "../ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../ui/dialog";
import EmptyState from "../EmptyState";
import ConfirmDialog from "../ConfirmDialog";
import LeaveRequestDialog from "./LeaveRequestDialog";
import { getErrorMessage } from "../../lib/errors";
import { fmtRange, requestStatus } from "../../lib/leave";
import { leaveRequestsList } from "../../lib/listConfigs";
import { useListQuery, useListSelection } from "../../hooks/useListQuery";
import { useBulkMutation } from "../../hooks/useBulkMutation";
import ListToolbar from "../list/ListToolbar";
import ListBody from "../list/ListBody";
import SortHeader from "../list/SortHeader";
import Pagination from "../list/Pagination";
import BulkBar from "../list/BulkBar";
import BulkResultDialog from "../list/BulkResultDialog";
import { PageCheckbox, RowCheckbox, MobileSelectAll } from "../list/RowCheckbox";

export default function LeaveRequestsTab({ employees, types, addOpen, setAddOpen }) {
  const { isReadOnly } = useAuth();
  const refresh = useRefreshLeaveData();
  const list = useListQuery({ queryKey: ["leave-requests"], url: "/leave/requests", config: leaveRequestsList });
  const selected = useListSelection(list);
  const selection = isReadOnly ? null : selected;
  const bulk = useBulkMutation({
    url: "/leave/requests/bulk",
    invalidate: ["leave-requests", "leave-balances", "leave-summary", "attendance", "payroll", "payroll-summary", "payroll-overview"].map((k) => [k]),
  });
  const [editing, setEditing] = useState(null);
  const [rejecting, setRejecting] = useState(null); // a request, or { bulk: true } for the ticked ones
  const [note, setNote] = useState("");
  const [deleting, setDeleting] = useState(null);

  const bulkDone = (data) => {
    selection.clear();
    if (data.lockedMonths?.length) toast.info(`Payroll for ${data.lockedMonths.join(", ")} is already locked, so its payslips will not change.`);
  };

  const approve = useMutation({
    mutationFn: async (r) => (await api.post(`/leave/requests/${r.id}/approve`, {})).data,
    onSuccess: (data) => {
      refresh();
      toast.success(`Approved: ${data.employee?.firstName} ${data.employee?.lastName}, ${fmtRange(data.startDate, data.endDate)}`);
      if (data.lockedMonths?.length) toast.info(`Payroll for ${data.lockedMonths.join(", ")} is already locked, so its payslips will not change.`);
    },
    onError: (err) => {
      refresh();
      toast.error(getErrorMessage(err, "Failed to approve"));
    },
  });

  const reject = useMutation({
    mutationFn: async () => (await api.post(`/leave/requests/${rejecting.id}/reject`, { note: note.trim() || null })).data,
    onSuccess: () => {
      refresh();
      setRejecting(null);
      setNote("");
      toast.success("Request rejected");
    },
    onError: (err) => {
      refresh();
      setRejecting(null);
      toast.error(getErrorMessage(err, "Failed to reject"));
    },
  });

  const remove = useMutation({
    mutationFn: async (r) => (await api.delete(`/leave/requests/${r.id}`)).data,
    onSuccess: (data) => {
      refresh();
      setDeleting(null);
      toast.success(data?.message || "Leave request deleted");
    },
    onError: (err) => {
      setDeleting(null);
      toast.error(getErrorMessage(err, "Failed to delete"));
    },
  });

  const activeEmployees = employees.filter((e) => e.isActive !== false);
  const activeTypes = types.filter((t) => t.isActive);
  const canAdd = !isReadOnly;
  const filterOptions = {
    employeeId: employees.map((e) => ({ value: e._id, label: `${e.firstName} ${e.lastName}` })),
    leaveTypeId: types.map((t) => ({ value: t.id, label: t.name })),
  };

  return (
    <div>
      <ListToolbar list={list} searchLabel="Search leave requests" placeholder="Search employee, leave type or reason..." filterOptions={filterOptions} sortInHeader />

      <ListBody
        list={list}
        noun="leave requests"
        empty={
          <EmptyState
            icon={CalendarDays}
            title="No leave requests yet"
            description={
              isReadOnly
                ? "Leave requests and their approval status are listed here."
                : "Record a request for an employee, then approve or reject it. Approved leave shows up in the attendance register and, if unpaid, in pay."
            }
            action={canAdd && <Button variant="accent" onClick={() => setAddOpen(true)}><Plus size={16} /> Add leave request</Button>}
          />
        }
      >
        <MobileSelectAll selection={selection} />
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                {selection && <th className="cell-select"><PageCheckbox state={selection.pageState} onChange={selection.togglePage} /></th>}
                <SortHeader list={list} sortKey="employee">Employee</SortHeader>
                <SortHeader list={list} sortKey="type">Leave type</SortHeader>
                <SortHeader list={list} sortKey="start">Dates</SortHeader>
                <SortHeader list={list} sortKey="days" align="right">Days</SortHeader>
                <SortHeader list={list} sortKey="status">Status</SortHeader>
                {!isReadOnly && <th className="text-right">Actions</th>}
              </tr>
            </thead>
            <tbody>
              {list.items.map((r) => {
                const st = requestStatus[r.status];
                const busy = approve.isPending && approve.variables?.id === r.id;
                return (
                  <tr key={r.id} className={selection?.isSelected(r) ? "is-selected" : undefined}>
                    {selection && (
                      <td className="cell-select" data-label="Select">
                        <RowCheckbox checked={selection.isSelected(r)} onChange={() => selection.toggle(r)} label={`Select leave request for ${r.employee?.firstName ?? "deleted employee"}`} />
                      </td>
                    )}
                    <td className="cell-title">
                      <div>
                        <p className="cell-main">{r.employee ? `${r.employee.firstName} ${r.employee.lastName}` : "Deleted employee"}</p>
                        <p className="cell-sub">{r.employee ? `#${r.employee.employeeNumber}` : ""}{r.reason ? `${r.employee ? " · " : ""}${r.reason}` : ""}</p>
                      </div>
                    </td>
                    <td data-label="Leave type">
                      {r.leaveType?.name || "Deleted type"}
                      {r.leaveType && !r.leaveType.isPaid && <span className="badge leave-unpaid-badge">Unpaid</span>}
                    </td>
                    <td data-label="Dates">{fmtRange(r.startDate, r.endDate)}</td>
                    <td data-label="Working days" className="text-right tabular">{r.days}</td>
                    <td data-label="Status">
                      <span className={`badge ${st.badge}`} title={r.decidedBy ? `${st.label} by ${r.decidedBy}${r.decisionNote ? `: ${r.decisionNote}` : ""}` : r.decisionNote || undefined}>
                        {st.label}
                      </span>
                    </td>
                    {!isReadOnly && (
                      <td className="text-right cell-actions">
                        <div className="row-actions">
                          {r.status === "pending" && (
                            <>
                              <Button variant="ghost" size="sm" className="icon-action leave-approve" aria-label={`Approve leave for ${r.employee?.firstName}`} title="Approve" loading={busy} disabled={approve.isPending} onClick={() => approve.mutate(r)}>
                                {!busy && <Check size={16} />}
                              </Button>
                              <Button variant="ghost" size="sm" className="icon-action icon-action-danger" aria-label={`Reject leave for ${r.employee?.firstName}`} title="Reject" onClick={() => { setNote(""); setRejecting(r); }}>
                                <X size={16} />
                              </Button>
                              <Button variant="ghost" size="sm" className="icon-action" aria-label="Edit request" title="Edit" onClick={() => setEditing(r)}>
                                <Pencil size={16} />
                              </Button>
                            </>
                          )}
                          <Button variant="ghost" size="sm" className="icon-action icon-action-danger" aria-label="Delete request" title="Delete" onClick={() => setDeleting(r)}>
                            <Trash2 size={16} />
                          </Button>
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </ListBody>

      <Pagination list={list} noun="requests" />

      <BulkBar list={list} selection={selection} noun="request" nouns="requests">
        <Button size="sm" variant="accent" onClick={() => bulk.run({ action: "approve", ...selection.target() }, { onDone: bulkDone })} loading={bulk.pendingAction === "approve"} disabled={bulk.isPending}>
          {bulk.pendingAction !== "approve" && <Check size={14} />} Approve
        </Button>
        <Button size="sm" variant="outline" onClick={() => { setNote(""); setRejecting({ bulk: true }); }} disabled={bulk.isPending}>
          <X size={14} /> Reject
        </Button>
      </BulkBar>
      <p className="form-hint list-bulk-hint">Only pending requests are decided. Requests that overlap other leave or exceed the yearly allowance are skipped and listed.</p>

      <LeaveRequestDialog open={addOpen} onOpenChange={setAddOpen} request={null} employees={activeEmployees} types={activeTypes} />
      <LeaveRequestDialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)} request={editing} employees={employees} types={types.filter((t) => t.isActive || t.id === editing?.leaveTypeId)} />

      <Dialog open={!!rejecting} onOpenChange={(o) => !o && !reject.isPending && !bulk.isPending && setRejecting(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reject leave request</DialogTitle>
          </DialogHeader>
          {rejecting && (
            <form
              className="form-stack"
              onSubmit={(e) => {
                e.preventDefault();
                if (rejecting.bulk) {
                  bulk.run({ action: "reject", note: note.trim() || null, ...selection.target() }, { onDone: bulkDone, onSettled: () => setRejecting(null) });
                } else reject.mutate();
              }}
            >
              <p className="form-hint">
                {rejecting.bulk
                  ? `${selection?.count ?? 0} selected ${selection?.count === 1 ? "request" : "requests"}. Only pending ones are rejected; the note is saved on each.`
                  : `${rejecting.employee?.firstName} ${rejecting.employee?.lastName}, ${rejecting.leaveType?.name}, ${fmtRange(rejecting.startDate, rejecting.endDate)}.`}
              </p>
              <div className="form-field">
                <Label htmlFor="rj-note">Note (optional)</Label>
                <Textarea id="rj-note" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="Why it was rejected" />
              </div>
              <Button type="submit" variant="destructive" className="btn-block" loading={reject.isPending || bulk.isPending}>
                {reject.isPending || bulk.isPending ? "Rejecting..." : rejecting.bulk ? "Reject selected" : "Reject request"}
              </Button>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(o) => !o && !remove.isPending && setDeleting(null)}
        title="Delete this leave request?"
        description={
          deleting?.status === "approved"
            ? "This cancels approved leave. Those days go back to normal working days in the register and in pay (locked payroll runs keep their figures)."
            : "The request is removed. This cannot be undone."
        }
        pending={remove.isPending}
        onConfirm={() => remove.mutate(deleting)}
      />
      <BulkResultDialog result={bulk.result} onClose={bulk.clearResult} />
    </div>
  );
}
