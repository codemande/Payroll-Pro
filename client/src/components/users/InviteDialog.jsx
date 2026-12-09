import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import api from "../../services/api";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select";
import { DialogHeader, DialogTitle, DialogDescription } from "../ui/dialog";
import { getErrorMessage } from "../../lib/errors";
import { ROLE_OPTIONS, validateInvite } from "../../lib/permissions";

// Name, email and role. The server creates the login and returns a temporary password once (no email is sent).
export default function InviteDialog({ onInvited }) {
  const [form, setForm] = useState({ fullName: "", email: "", role: "hr" });
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const chosen = ROLE_OPTIONS.find((r) => r.value === form.role);

  const invite = useMutation({
    mutationFn: async () => (await api.post("/users", { fullName: form.fullName.trim(), email: form.email.trim(), role: form.role })).data,
    onSuccess: onInvited,
    onError: (err) => toast.error(getErrorMessage(err, "Could not invite the user")),
  });

  return (
    <>
      <DialogHeader>
        <DialogTitle>Invite a user</DialogTitle>
        <DialogDescription>
          This creates their login straight away with a temporary password that you hand over yourself. They choose their own password when they first sign in. If this email already has a login in another of your companies, that login is simply added to this company.
        </DialogDescription>
      </DialogHeader>
      <form
        className="form-stack"
        onSubmit={(e) => {
          e.preventDefault();
          const err = validateInvite(form);
          if (err) return toast.error(err);
          invite.mutate();
        }}
      >
        <div className="form-field">
          <Label htmlFor="invite-name">Full name</Label>
          <Input id="invite-name" autoComplete="off" maxLength={100} value={form.fullName} onChange={(e) => set({ fullName: e.target.value })} required />
        </div>
        <div className="form-field">
          <Label htmlFor="invite-email">Email (they sign in with this)</Label>
          <Input id="invite-email" type="email" autoComplete="off" maxLength={254} value={form.email} onChange={(e) => set({ email: e.target.value })} required />
        </div>
        <div className="form-field">
          <Label htmlFor="invite-role">Role</Label>
          <Select value={form.role} onValueChange={(role) => set({ role })}>
            <SelectTrigger id="invite-role"><SelectValue placeholder="Choose a role" /></SelectTrigger>
            <SelectContent>
              {ROLE_OPTIONS.map((r) => <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>)}
            </SelectContent>
          </Select>
          {chosen && <p className="form-hint">{chosen.summary}</p>}
        </div>
        <Button type="submit" variant="accent" className="btn-block" loading={invite.isPending}>
          {invite.isPending ? "Inviting..." : "Invite user"}
        </Button>
      </form>
    </>
  );
}
