import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CalendarDays, Plus, Trash2 } from "lucide-react";
import api from "../../services/api";
import { useAuth } from "../../hooks/useAuth";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import { Textarea } from "../../components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../../components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../../components/ui/dialog";
import { Card, CardContent, CardHeader, CardTitle } from "../../components/ui/card";
import { LoadingState } from "../../components/ui/spinner";
import EmptyState from "../../components/EmptyState";
import ConfirmDialog from "../../components/ConfirmDialog";
import PageHeader from "../../components/PageHeader";
import { getErrorMessage } from "../../lib/errors";
import { balanceText, fmtRange, requestStatus, validateLeaveRequest, weekdaysBetween } from "../../lib/leave";
import { canCancel } from "../../lib/portal";
import { useMyBalances, useMyRequests } from "../../hooks/usePortalData";
import "../../styles/leave.css";
import "../../styles/portal.css";

const KEYS = ["me-leave-balances", "me-leave-requests", "me-attendance"];

export default function PortalLeavePage() {
  const { isDemoEmployee } = useAuth();
  const queryClient = useQueryClient();
  const balances = useMyBalances();
  const requests = useMyRequests();
  const [open, setOpen] = useState(false);
  const [cancelling, setCancelling] = useState(null);

  const refresh = () => KEYS.forEach((key) => queryClient.invalidateQueries({ queryKey: [key] }));

  const cancel = useMutation({
    mutationFn: async (r) => (await api.delete(`/me/leave/requests/${r.id}`)).data,
    onSuccess: () => {
      refresh();
      toast.success("Leave request cancelled");
      setCancelling(null);
    },
    onError: (err) => {
      refresh();
      toast.error(getErrorMessage(err, "Could not cancel the request"));
      setCancelling(null);
    },
  });

  const loading = balances.isLoading || requests.isLoading;
  const failed = balances.isError || requests.isError;

  return (
    <div>
      <PageHeader title="My leave" subtitle="Your leave balances and requests. New requests wait for your administrator's approval.">
        {!isDemoEmployee && (
          <Button variant="accent" onClick={() => setOpen(true)}>
            <Plus size={16} /> Request leave
          </Button>
        )}
      </PageHeader>

      {loading ? (
        <LoadingState label="Loading your leave..." />
      ) : failed ? (
        <EmptyState icon={CalendarDays} title="Could not load your leave" description="Something went wrong while fetching it." action={<Button variant="outline" onClick={() => { balances.refetch(); requests.refetch(); }}>Try again</Button>} />
      ) : (
        <>
          <h2 className="portal-section-title">Balances for {balances.data.year}</h2>
          {balances.data.balances.length === 0 ? (
            <EmptyState compact icon={CalendarDays} title="No leave types yet" description="Your employer has not set up any leave types." />
          ) : (
            <div className="card-grid">
              {balances.data.balances.map((b) => (
                <Card key={b.leaveType.id}>
                  <CardContent className="portal-balance">
                    <p className="portal-balance-name">
                      {b.leaveType.name}
                      {!b.leaveType.isPaid && <span className="badge leave-unpaid-badge">Unpaid</span>}
                    </p>
                    <p className={`portal-balance-value tabular${b.allowance !== null && b.remaining === 0 ? " leave-low" : ""}`}>{balanceText(b)}</p>
                    <p className="cell-sub">{b.used} used{b.pending ? `, ${b.pending} pending` : ""}</p>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}

          <Card className="section-gap">
            <CardHeader>
              <CardTitle>My requests</CardTitle>
            </CardHeader>
            <CardContent>
              {requests.data.length === 0 ? (
                <EmptyState
                  compact
                  icon={CalendarDays}
                  title="No leave requests yet"
                  description={isDemoEmployee ? "Requests you make appear here with their status." : "Request time off and you will see its status here."}
                  action={!isDemoEmployee && <Button variant="accent" size="sm" onClick={() => setOpen(true)}><Plus size={14} /> Request leave</Button>}
                />
              ) : (
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th className="text-left">Dates</th>
                        <th className="text-left">Leave type</th>
                        <th className="text-right">Days</th>
                        <th className="text-left">Status</th>
                        {!isDemoEmployee && <th className="text-right">Actions</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {requests.data.map((r) => {
                        const st = requestStatus[r.status];
                        return (
                          <tr key={r.id}>
                            <td className="cell-title">
                              <div>
                                <p className="cell-main">{fmtRange(r.startDate, r.endDate)}</p>
                                {r.reason && <p className="cell-sub">{r.reason}</p>}
                              </div>
                            </td>
                            <td data-label="Leave type">
                              {r.leaveType?.name || "Leave"}
                              {r.leaveType && !r.leaveType.isPaid && <span className="badge leave-unpaid-badge">Unpaid</span>}
                            </td>
                            <td data-label="Working days" className="text-right tabular">{r.days}</td>
                            <td data-label="Status">
                              <span className={`badge ${st.badge}`}>{st.label}</span>
                              {r.decisionNote && <p className="cell-sub">{r.decisionNote}</p>}
                            </td>
                            {!isDemoEmployee && (
                              <td className="text-right cell-actions">
                                {canCancel(r) && (
                                  <Button variant="ghost" size="sm" className="icon-action icon-action-danger" aria-label={`Cancel leave request for ${fmtRange(r.startDate, r.endDate)}`} title="Cancel request" onClick={() => setCancelling(r)}>
                                    <Trash2 size={16} /> Cancel
                                  </Button>
                                )}
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>{open && <RequestForm onDone={() => { setOpen(false); refresh(); }} />}</DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(cancelling)}
        onOpenChange={(o) => !o && setCancelling(null)}
        title="Cancel this leave request?"
        description={cancelling ? `Your request for ${fmtRange(cancelling.startDate, cancelling.endDate)} will be withdrawn. You can send a new one any time.` : ""}
        confirmLabel="Cancel request"
        pending={cancel.isPending}
        onConfirm={() => cancel.mutate(cancelling)}
      />
    </div>
  );
}

function RequestForm({ onDone }) {
  const [form, setForm] = useState({ leaveTypeId: "", startDate: "", endDate: "", reason: "" });
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const { data: types = [] } = useQuery({ queryKey: ["me-leave-types"], queryFn: async () => (await api.get("/me/leave/types")).data });

  const submit = useMutation({
    mutationFn: async () => (await api.post("/me/leave/requests", { ...form, reason: form.reason.trim() || null })).data,
    onSuccess: () => {
      toast.success("Leave request sent. You will see its status here once it is decided.");
      onDone();
    },
    onError: (err) => toast.error(getErrorMessage(err, "Could not send the request")),
  });

  const days = weekdaysBetween(form.startDate, form.endDate);
  const type = types.find((t) => t.id === form.leaveTypeId);

  return (
    <>
      <DialogHeader>
        <DialogTitle>Request leave</DialogTitle>
      </DialogHeader>
      <form
        className="form-stack"
        onSubmit={(e) => {
          e.preventDefault();
          const err = validateLeaveRequest({ ...form, employeeId: "me" });
          if (err) return toast.error(err);
          submit.mutate();
        }}
      >
        <div className="form-field">
          <Label htmlFor="my-lr-type">Leave type</Label>
          <Select value={form.leaveTypeId} onValueChange={(v) => set({ leaveTypeId: v })}>
            <SelectTrigger id="my-lr-type"><SelectValue placeholder="Select leave type" /></SelectTrigger>
            <SelectContent>
              {types.map((t) => (
                <SelectItem key={t.id} value={t.id}>{t.name}{t.isPaid ? "" : " (unpaid)"}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="form-grid">
          <div className="form-field">
            <Label htmlFor="my-lr-start">Start date</Label>
            <Input id="my-lr-start" type="date" value={form.startDate} onChange={(e) => set({ startDate: e.target.value, endDate: form.endDate || e.target.value })} required />
          </div>
          <div className="form-field">
            <Label htmlFor="my-lr-end">End date</Label>
            <Input id="my-lr-end" type="date" value={form.endDate} min={form.startDate || undefined} onChange={(e) => set({ endDate: e.target.value })} required />
          </div>
        </div>
        {form.startDate && form.endDate && form.endDate >= form.startDate && (
          <p className="form-hint" role="status">
            {fmtRange(form.startDate, form.endDate)}: about {days} working {days === 1 ? "day" : "days"} (weekends and public holidays are not counted).
            {type && !type.isPaid && " This is unpaid leave, so these days reduce that month's pay once approved."}
          </p>
        )}
        <div className="form-field">
          <Label htmlFor="my-lr-reason">Reason (optional)</Label>
          <Textarea id="my-lr-reason" value={form.reason} maxLength={500} onChange={(e) => set({ reason: e.target.value })} placeholder="e.g. Family event" />
        </div>
        <Button type="submit" variant="accent" className="btn-block" loading={submit.isPending}>
          {submit.isPending ? "Sending..." : "Send request"}
        </Button>
      </form>
    </>
  );
}
