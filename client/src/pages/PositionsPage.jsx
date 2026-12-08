import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import api from "../services/api";
import { useAuth } from "../hooks/useAuth";


import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { Card, CardContent } from "../components/ui/card";
import EmptyState from "../components/EmptyState";
import PageHeader from "../components/PageHeader";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "../components/ui/dialog";
import { Plus, Pencil, Trash2, Briefcase } from "lucide-react";
import { toast } from "sonner";
import ConfirmDialog from "../components/ConfirmDialog";
import { getErrorMessage } from "../lib/errors";
import { validatePosition } from "../lib/validation";
import { positionsList } from "../lib/listConfigs";
import { useListQuery, useListSelection } from "../hooks/useListQuery";
import { useBulkMutation } from "../hooks/useBulkMutation";
import ListToolbar from "../components/list/ListToolbar";
import ListBody from "../components/list/ListBody";
import Pagination from "../components/list/Pagination";
import BulkBar from "../components/list/BulkBar";
import BulkResultDialog from "../components/list/BulkResultDialog";
import { RowCheckbox, MobileSelectAll } from "../components/list/RowCheckbox";


export default function PositionsPage() {
  const { isReadOnly } = useAuth();
  const queryClient = useQueryClient();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [form, setForm] = useState({ title: "", department: "" });
  const [editing, setEditing] = useState(null); // { _id, title, department }
  const [deleting, setDeleting] = useState(null);

  const list = useListQuery({ queryKey: ["positions"], url: "/positions", config: positionsList });
  const selected = useListSelection(list, (p) => p._id);
  const selection = isReadOnly ? null : selected;
  const bulk = useBulkMutation({ url: "/positions/bulk", invalidate: [["positions"]] });
  const [bulkDelete, setBulkDelete] = useState(false);

  // Departments for the filter, from the full (small) positions list that the add / edit forms also use
  const { data: allPositions = [] } = useQuery({
    queryKey: ["positions", "all"],
    queryFn: async () => (await api.get("/positions")).data,
  });
  const departmentOptions = [...new Set(allPositions.map((p) => p.department).filter(Boolean))].sort().map((d) => ({ value: d, label: d }));

  const addPosition = useMutation({
    mutationFn: async () => {
      await api.post("/positions", {
        title: form.title,
        department: form.department || "General",
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["positions"] });
      setDialogOpen(false);
      setForm({ title: "", department: "" });
      toast.success("Position added");
    },
    onError: (err) => toast.error(getErrorMessage(err, "Failed to add position")),
  });

  const refreshPositions = () => {
    queryClient.invalidateQueries({ queryKey: ["positions"] });
    queryClient.invalidateQueries({ queryKey: ["employees"] });
  };

  const updatePosition = useMutation({
    mutationFn: async () => {
      await api.put(`/positions/${editing._id}`, {
        title: editing.title,
        department: editing.department,
      });
    },
    onSuccess: () => {
      refreshPositions();
      setEditing(null);
      toast.success("Position updated");
    },
    onError: (err) => toast.error(getErrorMessage(err, "Failed to update position")),
  });

  const deletePosition = useMutation({
    mutationFn: async (pos) => {
      const res = await api.delete(`/positions/${pos._id}`);
      return res.data;
    },
    onSuccess: (data) => {
      refreshPositions();
      setDeleting(null);
      toast.success(data?.message || "Position deleted");
    },
    onError: (err) => {
      setDeleting(null);
      toast.error(getErrorMessage(err, "Failed to delete position"));
    },
  });

  return (
    <div>
      <PageHeader title="Positions" subtitle="Manage employee roles and departments">
        {!isReadOnly && (
<Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
          <DialogTrigger asChild>
            <Button variant="accent">
              <Plus size={16} /> Add Position
            </Button>
          </DialogTrigger>

          <DialogContent>
            <DialogHeader>
              <DialogTitle>Add Position</DialogTitle>
            </DialogHeader>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                const err = validatePosition(form);
                if (err) return toast.error(err);
                addPosition.mutate();
              }}
              className="form-stack"
            >
              <div className="form-field">
                <Label htmlFor="f18-title">Title</Label>
                <Input id="f18-title"
                  value={form.title}
                  onChange={(e) =>
                    setForm({ ...form, title: e.target.value })
                  }
                  required
                />
              </div>

              <div className="form-field">
                <Label htmlFor="f19-department">Department</Label>
                <Input id="f19-department"
                  value={form.department}
                  onChange={(e) =>
                    setForm({ ...form, department: e.target.value })
                  }
                  placeholder="General"
                />
              </div>

              <Button type="submit" variant="accent" className="btn-block" loading={addPosition.isPending}>
                {addPosition.isPending ? "Adding..." : "Add Position"}
              </Button>
            </form>
          </DialogContent>
        </Dialog>
)}
      </PageHeader>

      <ListToolbar
        list={list}
        searchLabel="Search positions"
        placeholder="Search title or department..."
        filterOptions={{ department: departmentOptions }}
      />

      <ListBody
        list={list}
        noun="positions"
        empty={
          <EmptyState
            icon={Briefcase}
            title="No positions yet"
            description={
              isReadOnly
                ? "Positions group employees by role and department."
                : "Add positions such as Accountant or Engineer, then assign employees to them."
            }
            action={
              !isReadOnly && (
                <Button variant="accent" onClick={() => setDialogOpen(true)}>
                  <Plus size={16} /> Add Position
                </Button>
              )
            }
          />
        }
      >
        <MobileSelectAll selection={selection} always />
        <div className="card-grid">
          {list.items.map((pos) => (
            <Card key={pos._id} className={`surface-hover select-card${selection?.isSelected(pos) ? " is-selected" : ""}`}>
              <CardContent className="item-card">
                <div className="select-card-head">
                  {selection && <RowCheckbox checked={selection.isSelected(pos)} onChange={() => selection.toggle(pos)} label={`Select ${pos.title}`} />}
                  <h3 className="item-card-title">{pos.title}</h3>
                </div>
                <p className="item-card-text">
                  {pos.department}
                </p>

                <div className="item-card-footer">
                  <span className="badge badge-accent badge-lg">
                    {pos.employeeCount} {pos.employeeCount === 1 ? "employee" : "employees"}
                  </span>
                  {!isReadOnly && (
                    <span className="row-actions">
                      <Button variant="ghost" size="sm" className="icon-action" aria-label="Edit position" title="Edit"
                        onClick={() => setEditing({ _id: pos._id, title: pos.title, department: pos.department || "" })}>
                        <Pencil size={16} />
                      </Button>
                      <Button variant="ghost" size="sm" className="icon-action icon-action-danger" aria-label="Delete position" title="Delete"
                        onClick={() => setDeleting(pos)}>
                        <Trash2 size={16} />
                      </Button>
                    </span>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </ListBody>

      <Pagination list={list} noun="positions" />

      <BulkBar list={list} selection={selection} noun="position" nouns="positions">
        <Button variant="destructive" size="sm" onClick={() => setBulkDelete(true)} disabled={bulk.isPending}>
          <Trash2 size={14} /> Delete
        </Button>
      </BulkBar>

      {/* Edit position */}
      <Dialog open={!!editing} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Position</DialogTitle>
          </DialogHeader>
          {editing && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const err = validatePosition(editing);
                if (err) return toast.error(err);
                updatePosition.mutate();
              }}
              className="form-stack"
            >
              <div className="form-field">
                <Label htmlFor="f20-title">Title</Label>
                <Input id="f20-title" value={editing.title} onChange={(e) => setEditing({ ...editing, title: e.target.value })} required />
              </div>
              <div className="form-field">
                <Label htmlFor="f21-department">Department</Label>
                <Input id="f21-department" value={editing.department} onChange={(e) => setEditing({ ...editing, department: e.target.value })} required />
              </div>
              <Button type="submit" variant="accent" className="btn-block" loading={updatePosition.isPending}>
                {updatePosition.isPending ? "Saving..." : "Save Changes"}
              </Button>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* Delete confirmation */}
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(open) => !open && !deletePosition.isPending && setDeleting(null)}
        title={deleting ? `Delete position "${deleting.title}"?` : ""}
        description="This cannot be undone. A position that still has employees assigned cannot be deleted."
        pending={deletePosition.isPending}
        onConfirm={() => deletePosition.mutate(deleting)}
      />

      <ConfirmDialog
        open={bulkDelete}
        onOpenChange={(open) => !open && !bulk.isPending && setBulkDelete(false)}
        title={`Delete ${selection?.count ?? 0} selected ${selection?.count === 1 ? "position" : "positions"}?`}
        description="This cannot be undone. Positions that still have employees assigned (including inactive ones) are skipped, and you will see which ones."
        confirmLabel="Delete"
        pending={bulk.isPending}
        onConfirm={() => bulk.run({ action: "delete", ...selection.target() }, { onDone: selection.clear, onSettled: () => setBulkDelete(false) })}
      />
      <BulkResultDialog result={bulk.result} onClose={bulk.clearResult} />
    </div>
  );
}