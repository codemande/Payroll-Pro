import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import api from "../../services/api";
import { Button } from "../ui/button";
import { Label } from "../ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select";
import { DialogHeader, DialogTitle, DialogDescription } from "../ui/dialog";
import { getErrorMessage } from "../../lib/errors";
import { ROLE_OPTIONS, roleLabel } from "../../lib/permissions";

// Changes take effect on the user's very next request: the server checks the role on every call.
export default function ChangeRoleDialog({ user, onChanged }) {
  const [role, setRole] = useState(user.role);
  const chosen = ROLE_OPTIONS.find((r) => r.value === role);

  const save = useMutation({
    mutationFn: async () => (await api.put(`/users/${user.id}`, { role })).data,
    onSuccess: (res) => onChanged(res.user),
    onError: (err) => toast.error(getErrorMessage(err, "Could not change the role")),
  });

  return (
    <>
      <DialogHeader>
        <DialogTitle>Change role</DialogTitle>
        <DialogDescription>{user.fullName ? `${user.fullName} (${user.email})` : user.email} is currently {roleLabel(user.role)}. The new role applies the next time they open or refresh a page.</DialogDescription>
      </DialogHeader>
      <form className="form-stack" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <div className="form-field">
          <Label htmlFor="change-role">Role</Label>
          <Select value={role} onValueChange={setRole}>
            <SelectTrigger id="change-role"><SelectValue /></SelectTrigger>
            <SelectContent>
              {ROLE_OPTIONS.map((r) => <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>)}
            </SelectContent>
          </Select>
          {chosen && <p className="form-hint">{chosen.summary}</p>}
        </div>
        <Button type="submit" variant="accent" className="btn-block" loading={save.isPending} disabled={role === user.role}>
          {save.isPending ? "Saving..." : "Save role"}
        </Button>
      </form>
    </>
  );
}
