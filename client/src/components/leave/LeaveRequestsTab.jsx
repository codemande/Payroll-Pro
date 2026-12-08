import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertCircle, Check, X, Pencil, Trash2, Plus, CalendarDays, Search } from "lucide-react";
import api from "../../services/api";
import { useAuth } from "../../hooks/useAuth";
import { useRefreshLeaveData } from "../../hooks/useRefreshLeaveData";
import { Button } from "../ui/button";
import { Label } from "../ui/label";
import { Textarea } from "../ui/textarea";
import { LoadingState } from "../ui/spinner";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../ui/dialog";
import EmptyState from "../EmptyState";
import ConfirmDialog from "../ConfirmDialog";
import LeaveRequestDialog from "./LeaveRequestDialog";
import { getErrorMessage } from "../../lib/errors";
import { fmtRange, requestStatus } from "../../lib/leave";

const ALL = "all";

export default function LeaveRequestsTab({ employees, types, initialStatus = ALL, addOpen, setAddOpen }) {
  const { isReadOnly } = useAuth();
  const refresh = useRefreshLeaveData();
  const [status, setStatus] = useState(initialStatus);
  const [employeeId, setEmployeeId] = useState(ALL);
  const [typeId, setTypeId] = useState(ALL);
  const [editing, setEditing] = useState(null);
  const [rejecting, setRejecting] = useState(null);
  const [note, setNote] = useState("");
  const [deleting, setDeleting] = useState(null);

  const { data: requests = [], isLoading, isError, refetch } = useQuery({
    queryKey: ["leave-requests", { status, employeeId, typeId }],
    queryFn: async () => {
      const params = {};
      if (status !== ALL) params.status = status;
      if (employeeId !== ALL) params.employeeId = employeeId;
      if (typeId !== ALL) params.leaveTypeId = typeId;
      return (await api.get("/leave/requests", { params })).data;
    },
  });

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

  const filtered = status !== ALL || employeeId !== ALL || typeId !== ALL;
  const activeEmployees = employees.filter((e) => e.isActive !== false);
  const activeTypes = types.filter((t) => t.isActive);
  const canAdd = !isReadOnly;

  return (
    <div>
      <div className="toolbar leave-filters">
        <div className="leave-filter">
          <Label htmlFor="lf-status" className="sr-only">Status</Label>
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger id="lf-status" aria-label="Filter by status"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All statuses</SelectItem>
              <SelectItem value="pending">Pending</SelectItem>
              <SelectItem value="approved">Approved</SelectItem>
              <SelectItem value="rejected">Rejected</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="leave-filter">
          <Select value={employeeId} onValueChange={setEmployeeId}>
            <SelectTrigger aria-label="Filter by employee"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All employees</SelectItem>
              {employees.map((e) => (
                <SelectItem key={e._id} value={e._id}>{e.firstName} {e.lastName}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="leave-filter">
          <Select value={typeId} onValueChange={setTypeId}>
            <SelectTrigger aria-label="Filter by leave type"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All leave types</SelectItem>
              {types.map((t) => (
                <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {filtered && (
          <Button variant="ghost" size="sm" onClick={() => { setStatus(ALL); setEmployeeId(ALL); setTypeId(ALL); }}>
            Clear filters
          </Button>
        )}
      </div>

      {isLoading ? (
        <LoadingState label="Loading leave requests..." />
      ) : isError ? (
        <EmptyState
          icon={AlertCircle}
          title="Could not load leave requests"
          description="Something went wrong while fetching your data."
          action={<Button variant="outline" onClick={() => refetch()}>Try again</Button>}
        />
      ) : requests.length === 0 ? (
        filtered ? (
          <EmptyState compact icon={Search} title="No matching requests" description="Try different filters." />
        ) : (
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
        )
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th className="text-left">Employee</th>
                <th className="text-left">Leave type</th>
                <th className="text-left">Dates</th>
                <th className="text-right">Days</th>
                <th className="text-left">Status</th>
                {!isReadOnly && <th className="text-right">Actions</th>}
              </tr>
            </thead>
            <tbody>
              {requests.map((r) => {
                const st = requestStatus[r.status];
                const busy = approve.isPending && approve.variables?.id === r.id;
                return (
                  <tr key={r.id}>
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
      )}

      <LeaveRequestDialog open={addOpen} onOpenChange={setAddOpen} request={null} employees={activeEmployees} types={activeTypes} />
      <LeaveRequestDialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)} request={editing} employees={employees} types={types.filter((t) => t.isActive || t.id === editing?.leaveTypeId)} />

      <Dialog open={!!rejecting} onOpenChange={(o) => !o && !reject.isPending && setRejecting(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reject leave request</DialogTitle>
          </DialogHeader>
          {rejecting && (
            <form className="form-stack" onSubmit={(e) => { e.preventDefault(); reject.mutate(); }}>
              <p className="form-hint">
                {rejecting.employee?.firstName} {rejecting.employee?.lastName}, {rejecting.leaveType?.name}, {fmtRange(rejecting.startDate, rejecting.endDate)}.
              </p>
              <div className="form-field">
                <Label htmlFor="rj-note">Note (optional)</Label>
                <Textarea id="rj-note" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="Why it was rejected" />
              </div>
              <Button type="submit" variant="destructive" className="btn-block" loading={reject.isPending}>
                {reject.isPending ? "Rejecting..." : "Reject request"}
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
    </div>
  );
}
