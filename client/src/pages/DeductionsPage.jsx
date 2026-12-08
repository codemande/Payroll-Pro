import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import api from "../services/api";
import { useAuth } from "../hooks/useAuth";


import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { Card, CardContent } from "../components/ui/card";
import { LoadingState } from "../components/ui/spinner";
import EmptyState from "../components/EmptyState";
import PageHeader from "../components/PageHeader";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "../components/ui/dialog";
import { Textarea } from "../components/ui/textarea";
import { Plus, Pencil, Trash2, Receipt, AlertCircle } from "lucide-react";
import { toast } from "sonner";
import ConfirmDialog from "../components/ConfirmDialog";
import { getErrorMessage } from "../lib/errors";
import { validateDeductionType } from "../lib/validation";


export default function DeductionsPage() {
  const { isReadOnly } = useAuth();
  const queryClient = useQueryClient();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState(null); // deduction type being edited
  const [deleting, setDeleting] = useState(null);
  const [form, setForm] = useState({
    name: "",
    description: "",
    defaultPercentage: "",
  });

  const { data: deductionTypes = [], isLoading, isError, refetch } = useQuery({
    queryKey: ["deduction-types"],
    queryFn: async () => {
      const res = await api.get("/deduction-types");
      return res.data;
    },
  });

  const addType = useMutation({
    mutationFn: async () => {
      await api.post("/deduction-types", {
        name: form.name,
        description: form.description || null,
        defaultPercentage: parseFloat(form.defaultPercentage) || 0,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["deduction-types"] });
      setDialogOpen(false);
      setForm({ name: "", description: "", defaultPercentage: "" });
      toast.success("Deduction type added");
    },
    onError: (err) =>
      toast.error(getErrorMessage(err, "Failed to add deduction type")),
  });

  const refreshTypes = () => {
    queryClient.invalidateQueries({ queryKey: ["deduction-types"] });
    queryClient.invalidateQueries({ queryKey: ["employee-deductions"] });
  };

  const updateType = useMutation({
    mutationFn: async () => {
      await api.put(`/deduction-types/${editing._id}`, {
        name: editing.name,
        description: editing.description || null,
        defaultPercentage: parseFloat(editing.defaultPercentage) || 0,
        isActive: editing.isActive,
      });
    },
    onSuccess: () => {
      refreshTypes();
      setEditing(null);
      toast.success("Deduction type updated");
    },
    onError: (err) => toast.error(getErrorMessage(err, "Failed to update deduction type")),
  });

  const deleteType = useMutation({
    mutationFn: async (dt) => {
      const res = await api.delete(`/deduction-types/${dt._id}`);
      return res.data;
    },
    onSuccess: (data) => {
      refreshTypes();
      setDeleting(null);
      toast.success(data?.message || "Deduction type deleted");
    },
    onError: (err) => {
      setDeleting(null);
      toast.error(getErrorMessage(err, "Failed to delete deduction type"));
    },
  });

  return (
    <div>
      <PageHeader title="Deduction Types" subtitle="Manage housing, pension, insurance and other deductions">
        {!isReadOnly && (
<Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
          <DialogTrigger asChild>
            <Button variant="accent">
              <Plus size={16} /> Add Deduction Type
            </Button>
          </DialogTrigger>

          <DialogContent>
            <DialogHeader>
              <DialogTitle>Add Deduction Type</DialogTitle>
            </DialogHeader>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                const err = validateDeductionType(form);
                if (err) return toast.error(err);
                addType.mutate();
              }}
              className="form-stack"
            >
              <div className="form-field">
                <Label htmlFor="f22-name">Name</Label>
                <Input id="f22-name"
                  value={form.name}
                  onChange={(e) =>
                    setForm({ ...form, name: e.target.value })
                  }
                  placeholder="e.g. Housing, Pension"
                  required
                />
              </div>

              <div className="form-field">
                <Label htmlFor="f23-description">Description</Label>
                <Textarea id="f23-description"
                  value={form.description}
                  onChange={(e) =>
                    setForm({ ...form, description: e.target.value })
                  }
                  placeholder="Brief description"
                />
              </div>

              <div className="form-field">
                <Label htmlFor="f24-default-percentage">Default Percentage (%)</Label>
                <Input id="f24-default-percentage"
                  type="number"
                  step="0.01"
                  value={form.defaultPercentage}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      defaultPercentage: e.target.value,
                    })
                  }
                  required
                />
              </div>

              <Button type="submit" variant="accent" className="btn-block" loading={addType.isPending}>
                {addType.isPending ? "Adding..." : "Add Deduction Type"}
              </Button>
            </form>
          </DialogContent>
        </Dialog>
)}
      </PageHeader>

      {isLoading ? (
        <LoadingState label="Loading deduction types..." />
      ) : isError ? (
        <EmptyState
          icon={AlertCircle}
          title="Could not load deduction types"
          description="Something went wrong while fetching your data."
          action={<Button variant="outline" onClick={() => refetch()}>Try again</Button>}
        />
      ) : deductionTypes.length === 0 ? (
        <EmptyState
          icon={Receipt}
          title="No deduction types yet"
          description={
            isReadOnly
              ? "Deduction types such as Housing, Pension or Insurance are listed here."
              : "Add types like Housing, Pension or Insurance, then apply them to employees."
          }
          action={
            !isReadOnly && (
              <Button variant="accent" onClick={() => setDialogOpen(true)}>
                <Plus size={16} /> Add Deduction Type
              </Button>
            )
          }
        />
      ) : (
        <div className="card-grid">
          {deductionTypes.map((dt) => (
            <Card key={dt._id} className="surface-hover">
              <CardContent className="item-card">
                <div className="item-card-top">
                  <div>
                    <h3 className="item-card-title">{dt.name}</h3>
                    {dt.description && (
                      <p className="item-card-text">{dt.description}</p>
                    )}
                  </div>

                  <span className={`badge ${dt.isActive !== false ? "badge-success" : ""}`}>
                    {dt.isActive !== false ? "Active" : "Inactive"}
                  </span>
                </div>

                <div className="inset-box">
                  <p className="inset-label">Default Rate</p>
                  <p className="inset-value">{dt.defaultPercentage}%</p>
                </div>

                {!isReadOnly && (
<div className="row-actions item-card-actions">
                  <Button variant="ghost" size="sm" className="icon-action" aria-label="Edit deduction type" title="Edit"
                    onClick={() =>
                      setEditing({
                        _id: dt._id,
                        name: dt.name,
                        description: dt.description || "",
                        defaultPercentage: String(dt.defaultPercentage ?? 0),
                        isActive: dt.isActive !== false,
                      })
                    }>
                    <Pencil size={16} />
                  </Button>
                  <Button variant="ghost" size="sm" className="icon-action icon-action-danger" aria-label="Delete deduction type" title="Delete"
                    onClick={() => setDeleting(dt)}>
                    <Trash2 size={16} />
                  </Button>
                </div>
)}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Edit deduction type */}
      <Dialog open={!!editing} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Deduction Type</DialogTitle>
          </DialogHeader>
          {editing && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const err = validateDeductionType(editing);
                if (err) return toast.error(err);
                updateType.mutate();
              }}
              className="form-stack"
            >
              <div className="form-field">
                <Label htmlFor="f25-name">Name</Label>
                <Input id="f25-name" value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} required />
              </div>
              <div className="form-field">
                <Label htmlFor="f26-description">Description</Label>
                <Textarea id="f26-description" value={editing.description} onChange={(e) => setEditing({ ...editing, description: e.target.value })} />
              </div>
              <div className="form-field">
                <Label htmlFor="f27-default-percentage">Default Percentage (%)</Label>
                <Input id="f27-default-percentage" type="number" step="0.01" min="0" max="100" value={editing.defaultPercentage} onChange={(e) => setEditing({ ...editing, defaultPercentage: e.target.value })} required />
              </div>
              <div className="checkbox-row">
                <input
                  id="dt-active"
                  type="checkbox"
                  checked={editing.isActive}
                  onChange={(e) => setEditing({ ...editing, isActive: e.target.checked })}
                />
                <Label htmlFor="dt-active">Active (inactive types can't be added to employees)</Label>
              </div>
              <Button type="submit" variant="accent" className="btn-block" loading={updateType.isPending}>
                {updateType.isPending ? "Saving..." : "Save Changes"}
              </Button>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* Delete confirmation */}
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(open) => !open && !deleteType.isPending && setDeleting(null)}
        title={deleting ? `Delete "${deleting.name}"?` : ""}
        description="This cannot be undone. A deduction type already used by employees cannot be deleted; deactivate it instead."
        pending={deleteType.isPending}
        onConfirm={() => deleteType.mutate(deleting)}
      />
    </div>
  );
}