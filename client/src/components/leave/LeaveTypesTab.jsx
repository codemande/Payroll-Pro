import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertCircle, Pencil, Trash2, Plus, Tags } from "lucide-react";
import api from "../../services/api";
import { useAuth } from "../../hooks/useAuth";
import { useRefreshLeaveData } from "../../hooks/useRefreshLeaveData";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Card, CardContent } from "../ui/card";
import { LoadingState } from "../ui/spinner";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../ui/dialog";
import EmptyState from "../EmptyState";
import ConfirmDialog from "../ConfirmDialog";
import { getErrorMessage } from "../../lib/errors";
import { validateLeaveType } from "../../lib/leave";

const blank = { id: null, name: "", isPaid: true, defaultDays: "", isActive: true };

export default function LeaveTypesTab({ addOpen, setAddOpen }) {
  const { isReadOnly } = useAuth();
  const refresh = useRefreshLeaveData();
  const [form, setForm] = useState(null); // the type being added or edited
  const [deleting, setDeleting] = useState(null);

  const { data: types = [], isLoading, isError, refetch } = useQuery({
    queryKey: ["leave-types"],
    queryFn: async () => (await api.get("/leave/types")).data,
  });

  const open = addOpen || !!form;
  const current = form ?? blank;
  const editing = Boolean(current.id);
  const close = () => { setForm(null); setAddOpen(false); };

  const save = useMutation({
    mutationFn: async () => {
      const body = {
        name: current.name.trim(),
        isPaid: current.isPaid,
        defaultDays: String(current.defaultDays).trim() === "" ? null : Number(current.defaultDays),
        isActive: current.isActive,
      };
      if (editing) return (await api.put(`/leave/types/${current.id}`, body)).data;
      return (await api.post("/leave/types", body)).data;
    },
    onSuccess: () => {
      refresh();
      refetch();
      toast.success(editing ? "Leave type updated" : "Leave type added");
      close();
    },
    onError: (err) => toast.error(getErrorMessage(err, "Failed to save the leave type")),
  });

  const remove = useMutation({
    mutationFn: async (t) => (await api.delete(`/leave/types/${t.id}`)).data,
    onSuccess: (data) => {
      refresh();
      refetch();
      setDeleting(null);
      toast.success(data?.message || "Leave type deleted");
    },
    onError: (err) => {
      setDeleting(null);
      toast.error(getErrorMessage(err, "Failed to delete the leave type"));
    },
  });

  const setField = (patch) => setForm({ ...current, ...patch });

  return (
    <div>
      {isLoading ? (
        <LoadingState label="Loading leave types..." />
      ) : isError ? (
        <EmptyState icon={AlertCircle} title="Could not load leave types" description="Something went wrong while fetching your data." action={<Button variant="outline" onClick={() => refetch()}>Try again</Button>} />
      ) : types.length === 0 ? (
        <EmptyState
          icon={Tags}
          title="No leave types yet"
          description={isReadOnly ? "Leave types such as Annual or Sick leave are listed here." : "Add types like Annual, Sick or Unpaid leave. Unpaid types reduce pay."}
          action={!isReadOnly && <Button variant="accent" onClick={() => setAddOpen(true)}><Plus size={16} /> Add leave type</Button>}
        />
      ) : (
        <div className="card-grid">
          {types.map((t) => (
            <Card key={t.id} className="surface-hover">
              <CardContent className="item-card">
                <div className="item-card-top">
                  <div>
                    <h3 className="item-card-title">{t.name}</h3>
                    <p className="item-card-text">{t.isPaid ? "Paid leave: no effect on pay" : "Unpaid leave: reduces that month's pay"}</p>
                  </div>
                  <span className={`badge ${t.isActive ? "badge-success" : ""}`}>{t.isActive ? "Active" : "Inactive"}</span>
                </div>
                <div className="inset-box">
                  <p className="inset-label">Yearly allowance</p>
                  <p className="inset-value">{t.defaultDays === null ? "No limit" : `${t.defaultDays} working days`}</p>
                </div>
                {!isReadOnly && (
                  <div className="row-actions item-card-actions">
                    <Button variant="ghost" size="sm" className="icon-action" aria-label={`Edit ${t.name}`} title="Edit" onClick={() => setForm({ id: t.id, name: t.name, isPaid: t.isPaid, defaultDays: t.defaultDays === null ? "" : String(t.defaultDays), isActive: t.isActive })}>
                      <Pencil size={16} />
                    </Button>
                    <Button variant="ghost" size="sm" className="icon-action icon-action-danger" aria-label={`Delete ${t.name}`} title="Delete" onClick={() => setDeleting(t)}>
                      <Trash2 size={16} />
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={open} onOpenChange={(o) => !o && !save.isPending && close()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? "Edit leave type" : "Add leave type"}</DialogTitle>
          </DialogHeader>
          <form
            className="form-stack"
            onSubmit={(e) => {
              e.preventDefault();
              const err = validateLeaveType(current);
              if (err) return toast.error(err);
              save.mutate();
            }}
          >
            <div className="form-field">
              <Label htmlFor="lt-name">Name</Label>
              <Input id="lt-name" value={current.name} onChange={(e) => setField({ name: e.target.value })} placeholder="e.g. Study leave" required />
            </div>
            <div className="form-field">
              <Label htmlFor="lt-days">Yearly allowance (working days)</Label>
              <Input id="lt-days" type="number" min="0" max="366" step="1" value={current.defaultDays} onChange={(e) => setField({ defaultDays: e.target.value })} placeholder="Leave empty for no limit" />
            </div>
            <div className="checkbox-row">
              <input id="lt-paid" type="checkbox" checked={current.isPaid} onChange={(e) => setField({ isPaid: e.target.checked })} />
              <Label htmlFor="lt-paid">Paid leave (untick for unpaid: days reduce that month&apos;s pay)</Label>
            </div>
            {editing && (
              <div className="checkbox-row">
                <input id="lt-active" type="checkbox" checked={current.isActive} onChange={(e) => setField({ isActive: e.target.checked })} />
                <Label htmlFor="lt-active">Active (inactive types cannot be used for new requests)</Label>
              </div>
            )}
            <Button type="submit" variant="accent" className="btn-block" loading={save.isPending}>
              {save.isPending ? "Saving..." : editing ? "Save changes" : "Add leave type"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(o) => !o && !remove.isPending && setDeleting(null)}
        title={deleting ? `Delete "${deleting.name}"?` : ""}
        description="This cannot be undone. A leave type that already has requests cannot be deleted; deactivate it instead."
        pending={remove.isPending}
        onConfirm={() => remove.mutate(deleting)}
      />
    </div>
  );
}
