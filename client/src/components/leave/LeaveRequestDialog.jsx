import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import api from "../../services/api";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Textarea } from "../ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../ui/dialog";
import { getErrorMessage } from "../../lib/errors";
import { validateLeaveRequest, weekdaysBetween, fmtRange } from "../../lib/leave";
import { useRefreshLeaveData } from "../../hooks/useRefreshLeaveData";

const blank = { employeeId: "", leaveTypeId: "", startDate: "", endDate: "", reason: "", approveNow: false };

const fromRequest = (r) => ({
  employeeId: r.employeeId,
  leaveTypeId: r.leaveTypeId,
  startDate: r.startDate,
  endDate: r.endDate,
  reason: r.reason || "",
  approveNow: false,
});

// Add (request = null) or edit (a pending request) a leave request. The admin records it for the employee.
export default function LeaveRequestDialog({ open, onOpenChange, request, employees, types }) {
  // The form is reset by remounting (key) whenever the dialog opens for a different request.
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        {open && <Form key={request?.id || "new"} request={request} employees={employees} types={types} onDone={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  );
}

function Form({ request, employees, types, onDone }) {
  const editing = Boolean(request);
  const refresh = useRefreshLeaveData();
  const [form, setForm] = useState(editing ? fromRequest(request) : blank);
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));

  const save = useMutation({
    mutationFn: async () => {
      const body = {
        employeeId: form.employeeId,
        leaveTypeId: form.leaveTypeId,
        startDate: form.startDate,
        endDate: form.endDate,
        reason: form.reason.trim() || null,
      };
      if (editing) return (await api.put(`/leave/requests/${request.id}`, body)).data;
      return (await api.post("/leave/requests", { ...body, ...(form.approveNow ? { status: "approved" } : {}) })).data;
    },
    onSuccess: (data) => {
      refresh();
      toast.success(editing ? "Leave request updated" : form.approveNow ? "Leave recorded and approved" : "Leave request added");
      if (data.lockedMonths?.length) {
        toast.info(`Payroll for ${data.lockedMonths.join(", ")} is already locked, so its payslips will not change.`);
      }
      onDone();
    },
    onError: (err) => toast.error(getErrorMessage(err, "Failed to save the leave request")),
  });

  const days = weekdaysBetween(form.startDate, form.endDate);
  const type = types.find((t) => t.id === form.leaveTypeId);

  return (
    <>
      <DialogHeader>
        <DialogTitle>{editing ? "Edit leave request" : "Add leave request"}</DialogTitle>
      </DialogHeader>
      <form
        className="form-stack"
        onSubmit={(e) => {
          e.preventDefault();
          const err = validateLeaveRequest(form);
          if (err) return toast.error(err);
          save.mutate();
        }}
      >
        <div className="form-field">
          <Label htmlFor="lr-employee">Employee</Label>
          <Select value={form.employeeId} onValueChange={(v) => set({ employeeId: v })} disabled={editing}>
            <SelectTrigger id="lr-employee"><SelectValue placeholder="Select employee" /></SelectTrigger>
            <SelectContent>
              {employees.map((e) => (
                <SelectItem key={e._id} value={e._id}>{e.firstName} {e.lastName} (#{e.employeeNumber})</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="form-field">
          <Label htmlFor="lr-type">Leave type</Label>
          <Select value={form.leaveTypeId} onValueChange={(v) => set({ leaveTypeId: v })}>
            <SelectTrigger id="lr-type"><SelectValue placeholder="Select leave type" /></SelectTrigger>
            <SelectContent>
              {types.map((t) => (
                <SelectItem key={t.id} value={t.id}>{t.name}{t.isPaid ? "" : " (unpaid)"}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="form-grid">
          <div className="form-field">
            <Label htmlFor="lr-start">Start date</Label>
            <Input id="lr-start" type="date" value={form.startDate} onChange={(e) => set({ startDate: e.target.value, endDate: form.endDate || e.target.value })} required />
          </div>
          <div className="form-field">
            <Label htmlFor="lr-end">End date</Label>
            <Input id="lr-end" type="date" value={form.endDate} min={form.startDate || undefined} onChange={(e) => set({ endDate: e.target.value })} required />
          </div>
        </div>

        {form.startDate && form.endDate && form.endDate >= form.startDate && (
          <p className="form-hint" role="status">
            {fmtRange(form.startDate, form.endDate)}: about {days} working {days === 1 ? "day" : "days"} (weekends and public holidays are not counted).
            {type && !type.isPaid && " This is unpaid leave, so these days reduce that month's pay once approved."}
          </p>
        )}

        <div className="form-field">
          <Label htmlFor="lr-reason">Reason (optional)</Label>
          <Textarea id="lr-reason" value={form.reason} maxLength={500} onChange={(e) => set({ reason: e.target.value })} placeholder="e.g. Family vacation" />
        </div>

        {!editing && (
          <div className="checkbox-row">
            <input id="lr-approve" type="checkbox" checked={form.approveNow} onChange={(e) => set({ approveNow: e.target.checked })} />
            <Label htmlFor="lr-approve">Already agreed: record it as approved</Label>
          </div>
        )}

        <Button type="submit" variant="accent" className="btn-block" loading={save.isPending}>
          {save.isPending ? "Saving..." : editing ? "Save changes" : "Add request"}
        </Button>
      </form>
    </>
  );
}
