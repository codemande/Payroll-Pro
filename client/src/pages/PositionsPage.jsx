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
import { Plus, Pencil, Trash2, Briefcase, AlertCircle } from "lucide-react";
import { toast } from "sonner";
import ConfirmDialog from "../components/ConfirmDialog";
import { getErrorMessage } from "../lib/errors";
import { validatePosition } from "../lib/validation";


export default function PositionsPage() {
  const { isReadOnly } = useAuth();
  const queryClient = useQueryClient();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [form, setForm] = useState({ title: "", department: "" });
  const [editing, setEditing] = useState(null); // { _id, title, department }
  const [deleting, setDeleting] = useState(null);

  const { data: positions = [], isLoading, isError, refetch } = useQuery({
    queryKey: ["positions"],
    queryFn: async () => {
      const res = await api.get("/positions");
      return res.data;
    },
  });

  const { data: employees = [] } = useQuery({
    queryKey: ["employees", "active"], // filtered below, so it must not share the unfiltered ["employees"] cache entry
    queryFn: async () => {
      const res = await api.get("/employees");
      return res.data.filter((e) => e.isActive !== false);
    },
  });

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

  const countForPosition = (posId) =>
    employees.filter((e) => {
      const empPosId =
        typeof e.position === "object"
          ? e.position?._id
          : e.position;
      return empPosId === posId;
    }).length;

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

      {isLoading ? (
        <LoadingState label="Loading positions..." />
      ) : isError ? (
        <EmptyState
          icon={AlertCircle}
          title="Could not load positions"
          description="Something went wrong while fetching your data."
          action={<Button variant="outline" onClick={() => refetch()}>Try again</Button>}
        />
      ) : positions.length === 0 ? (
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
      ) : (
        <div className="card-grid">
          {positions.map((pos) => (
            <Card key={pos._id} className="surface-hover">
              <CardContent className="item-card">
                <h3 className="item-card-title">{pos.title}</h3>
                <p className="item-card-text">
                  {pos.department}
                </p>

                <div className="item-card-footer">
                  <span className="badge badge-accent badge-lg">
                    {countForPosition(pos._id)} {countForPosition(pos._id) === 1 ? "employee" : "employees"}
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
      )}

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
    </div>
  );
}