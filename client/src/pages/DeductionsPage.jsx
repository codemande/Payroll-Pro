import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import api from "../services/api";
import { useAuth } from "../hooks/useAuth";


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
import { Textarea } from "../components/ui/textarea";
import { Plus, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import ConfirmDialog from "../components/ConfirmDialog";
import { getErrorMessage } from "../lib/errors";
import { validateDeductionType } from "../lib/validation";

import "../styles/deductions.css";
import "../styles/actions.css";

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

  const { data: deductionTypes = [] } = useQuery({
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
    <div className="deductions-container">
      <div className="deductions-header">
        <div>
          <h1 className="deductions-title font-display">Deduction Types</h1>
          <p className="deductions-subtitle">
            Manage housing, pension, insurance and other deductions
          </p>
        </div>

        {!isReadOnly && (
<Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
          <DialogTrigger asChild>
            <Button className="deductions-add-btn">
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
              className="deductions-form"
            >
              <div className="deductions-form-item">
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

              <div className="deductions-form-item">
                <Label htmlFor="f23-description">Description</Label>
                <Textarea id="f23-description"
                  value={form.description}
                  onChange={(e) =>
                    setForm({ ...form, description: e.target.value })
                  }
                  placeholder="Brief description"
                />
              </div>

              <div className="deductions-form-item">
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

              <Button type="submit" className="deductions-submit-btn" disabled={addType.isPending}>
                Add Deduction Type
              </Button>
            </form>
          </DialogContent>
        </Dialog>
)}
      </div>

      {deductionTypes.length === 0 ? (
        <Card className="deductions-empty-card">
          <CardContent className="deductions-empty-content">
            No deduction types yet. Add types like Housing, Pension, or Insurance.
          </CardContent>
        </Card>
      ) : (
        <div className="deductions-grid">
          {deductionTypes.map((dt) => (
            <Card key={dt._id} className="deduction-card">
              <CardContent className="deduction-card-content">
                <div className="deduction-card-top">
                  <div>
                    <h3 className="deduction-name">{dt.name}</h3>
                    {dt.description && (
                      <p className="deduction-desc">{dt.description}</p>
                    )}
                  </div>

                  <span
                    className={`deduction-status-badge ${
                      dt.isActive !== false ? "active" : "inactive"
                    }`}
                  >
                    {dt.isActive !== false ? "Active" : "Inactive"}
                  </span>
                </div>

                <div className="deduction-rate-box">
                  <p className="deduction-rate-label">Default Rate</p>
                  <p className="deduction-rate-value">{dt.defaultPercentage}%</p>
                </div>

                {!isReadOnly && (
<div className="row-actions">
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
              className="deductions-form"
            >
              <div className="deductions-form-item">
                <Label htmlFor="f25-name">Name</Label>
                <Input id="f25-name" value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} required />
              </div>
              <div className="deductions-form-item">
                <Label htmlFor="f26-description">Description</Label>
                <Textarea id="f26-description" value={editing.description} onChange={(e) => setEditing({ ...editing, description: e.target.value })} />
              </div>
              <div className="deductions-form-item">
                <Label htmlFor="f27-default-percentage">Default Percentage (%)</Label>
                <Input id="f27-default-percentage" type="number" step="0.01" min="0" max="100" value={editing.defaultPercentage} onChange={(e) => setEditing({ ...editing, defaultPercentage: e.target.value })} required />
              </div>
              <div className="deductions-form-item checkbox-row">
                <input
                  id="dt-active"
                  type="checkbox"
                  checked={editing.isActive}
                  onChange={(e) => setEditing({ ...editing, isActive: e.target.checked })}
                />
                <Label htmlFor="dt-active">Active (inactive types can't be added to employees)</Label>
              </div>
              <Button type="submit" className="deductions-submit-btn" disabled={updateType.isPending}>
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