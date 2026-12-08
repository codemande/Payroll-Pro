import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import api from "../../services/api";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { getErrorMessage } from "../../lib/errors";
import { validateNewPassword } from "../../lib/portal";

// Current password + new password (twice). Used on the forced first-login screen and on My profile.
// endpoint: "/me/password" for employee portal logins, "/auth/password" for staff (admin / hr).
export default function ChangePasswordForm({ onDone, submitLabel = "Change password", endpoint = "/me/password" }) {
  const [form, setForm] = useState({ currentPassword: "", newPassword: "", confirmPassword: "" });
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));

  const save = useMutation({
    mutationFn: async () => (await api.post(endpoint, { currentPassword: form.currentPassword, newPassword: form.newPassword })).data,
    onSuccess: () => {
      toast.success("Password changed");
      setForm({ currentPassword: "", newPassword: "", confirmPassword: "" });
      onDone?.();
    },
    onError: (err) => toast.error(getErrorMessage(err, "Could not change the password")),
  });

  return (
    <form
      className="form-stack"
      onSubmit={(e) => {
        e.preventDefault();
        const err = validateNewPassword(form);
        if (err) return toast.error(err);
        save.mutate();
      }}
    >
      <div className="form-field">
        <Label htmlFor="pw-current">Current password</Label>
        <Input id="pw-current" type="password" autoComplete="current-password" value={form.currentPassword} onChange={(e) => set({ currentPassword: e.target.value })} required />
      </div>
      <div className="form-field">
        <Label htmlFor="pw-new">New password</Label>
        <Input id="pw-new" type="password" autoComplete="new-password" minLength={8} maxLength={72} value={form.newPassword} onChange={(e) => set({ newPassword: e.target.value })} required />
        <p className="form-hint">At least 8 characters. Use something you do not use anywhere else.</p>
      </div>
      <div className="form-field">
        <Label htmlFor="pw-confirm">Confirm new password</Label>
        <Input id="pw-confirm" type="password" autoComplete="new-password" value={form.confirmPassword} onChange={(e) => set({ confirmPassword: e.target.value })} required />
      </div>
      <Button type="submit" variant="accent" className="btn-block" loading={save.isPending}>
        {save.isPending ? "Saving..." : submitLabel}
      </Button>
    </form>
  );
}
