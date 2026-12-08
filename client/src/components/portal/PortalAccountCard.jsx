import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Copy, KeyRound, Power, Trash2, UserPlus, Check } from "lucide-react";
import api from "../../services/api";
import { useAuth } from "../../hooks/useAuth";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "../ui/dialog";
import { LoadingState } from "../ui/spinner";
import EmptyState from "../EmptyState";
import ConfirmDialog from "../ConfirmDialog";
import { getErrorMessage } from "../../lib/errors";
import "../../styles/portal.css";

// Admin: the employee's self-service login (create, reset password, disable, remove).
// Passwords are shown once, in a dialog, and never stored or logged by the app.
export default function PortalAccountCard({ employeeId, employeeEmail }) {
  const { isReadOnly } = useAuth();
  const queryClient = useQueryClient();
  const key = ["portal-account", employeeId];
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: key, queryFn: async () => (await api.get(`/employees/${employeeId}/portal-account`)).data });

  const [createOpen, setCreateOpen] = useState(false);
  const [secret, setSecret] = useState(null); // { email, password } shown once
  const [removing, setRemoving] = useState(false);
  const [resetting, setResetting] = useState(false);

  const done = (message) => {
    queryClient.invalidateQueries({ queryKey: key });
    toast.success(message);
  };

  const reset = useMutation({
    mutationFn: async () => (await api.post(`/employees/${employeeId}/portal-account/reset-password`, {})).data,
    onSuccess: (res) => {
      setResetting(false);
      done("Password reset");
      if (res.temporaryPassword) setSecret({ email: res.account.email, password: res.temporaryPassword });
    },
    onError: (err) => { setResetting(false); toast.error(getErrorMessage(err, "Could not reset the password")); },
  });

  const toggle = useMutation({
    mutationFn: async (isActive) => (await api.put(`/employees/${employeeId}/portal-account`, { isActive })).data,
    onSuccess: (res) => done(res.account.isActive ? "Login enabled" : "Login disabled"),
    onError: (err) => toast.error(getErrorMessage(err, "Could not update the login")),
  });

  const remove = useMutation({
    mutationFn: async () => (await api.delete(`/employees/${employeeId}/portal-account`)).data,
    onSuccess: () => { setRemoving(false); done("Portal login removed"); },
    onError: (err) => { setRemoving(false); toast.error(getErrorMessage(err, "Could not remove the login")); },
  });

  const account = data?.account;

  return (
    <Card className="section-gap">
      <CardHeader className="card-header-row">
        <CardTitle>Employee portal login</CardTitle>
        {account && (
          <span className={`badge ${account.isActive ? "badge-success" : "badge-danger"}`}>{account.isActive ? "Active" : "Disabled"}</span>
        )}
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <LoadingState label="Loading portal login..." />
        ) : isError ? (
          <EmptyState compact icon={KeyRound} title="Could not load the portal login" description="Run migration 006 in Supabase if you have not yet." action={<Button variant="outline" size="sm" onClick={() => refetch()}>Try again</Button>} />
        ) : !account ? (
          <EmptyState
            compact
            icon={KeyRound}
            title="No portal login yet"
            description={isReadOnly ? "Admins can give an employee a login to see their own payslips, leave and attendance." : "Give this employee a login so they can see their own payslips, leave and attendance. They can see nothing else."}
            action={!isReadOnly && <Button variant="accent" size="sm" onClick={() => setCreateOpen(true)}><UserPlus size={14} /> Create login</Button>}
          />
        ) : (
          <>
            <div className="portal-account-row">
              <div>
                <p className="cell-main">{account.email}</p>
                <p className="cell-sub">
                  {account.isDemo ? "Read-only demo account" : account.mustChangePassword ? "Has not set their own password yet" : "Password set by the employee"}
                  {account.lastLoginAt ? ` · last sign-in ${new Date(account.lastLoginAt).toLocaleString()}` : " · never signed in"}
                </p>
              </div>
            </div>
            {!isReadOnly && (
              <div className="portal-account-actions">
                {!account.isDemo && (
                  <Button variant="outline" size="sm" onClick={() => setResetting(true)}><KeyRound size={14} /> Reset password</Button>
                )}
                <Button variant="outline" size="sm" onClick={() => toggle.mutate(!account.isActive)} loading={toggle.isPending}>
                  {!toggle.isPending && <Power size={14} />} {account.isActive ? "Disable login" : "Enable login"}
                </Button>
                <Button variant="ghost" size="sm" className="icon-action-danger" onClick={() => setRemoving(true)}><Trash2 size={14} /> Remove login</Button>
              </div>
            )}
          </>
        )}
      </CardContent>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          {createOpen && (
            <CreateForm
              employeeId={employeeId}
              defaultEmail={data?.suggestedEmail || employeeEmail || ""}
              onCreated={(res) => {
                setCreateOpen(false);
                done("Portal login created");
                if (res.temporaryPassword) setSecret({ email: res.account.email, password: res.temporaryPassword });
              }}
            />
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(secret)} onOpenChange={(o) => !o && setSecret(null)}>
        <DialogContent>{secret && <Secret secret={secret} onClose={() => setSecret(null)} />}</DialogContent>
      </Dialog>

      <ConfirmDialog
        open={resetting}
        onOpenChange={setResetting}
        title="Reset this password?"
        description="A new temporary password is generated and the old one stops working. The employee must choose their own at next sign-in."
        confirmLabel="Reset password"
        pending={reset.isPending}
        onConfirm={() => reset.mutate()}
      />
      <ConfirmDialog
        open={removing}
        onOpenChange={setRemoving}
        title="Remove this portal login?"
        description="The employee can no longer sign in. Their employee record, payslips and leave are not affected. You can create a new login later."
        confirmLabel="Remove login"
        pending={remove.isPending}
        onConfirm={() => remove.mutate()}
      />
    </Card>
  );
}

function CreateForm({ employeeId, defaultEmail, onCreated }) {
  const [email, setEmail] = useState(defaultEmail);
  const [password, setPassword] = useState("");

  const create = useMutation({
    mutationFn: async () =>
      (await api.post(`/employees/${employeeId}/portal-account`, { email: email.trim(), ...(password ? { password } : {}) })).data,
    onSuccess: onCreated,
    onError: (err) => toast.error(getErrorMessage(err, "Could not create the login")),
  });

  return (
    <>
      <DialogHeader>
        <DialogTitle>Create portal login</DialogTitle>
        <DialogDescription>The employee signs in with this email and sees only their own payslips, leave and attendance.</DialogDescription>
      </DialogHeader>
      <form
        className="form-stack"
        onSubmit={(e) => {
          e.preventDefault();
          if (!email.trim()) return toast.error("Enter the email this employee will sign in with");
          if (password && (password.length < 8 || password.length > 72)) return toast.error("Password must be 8 to 72 characters");
          create.mutate();
        }}
      >
        <div className="form-field">
          <Label htmlFor="portal-email">Sign-in email</Label>
          <Input id="portal-email" type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </div>
        <div className="form-field">
          <Label htmlFor="portal-password">Initial password (optional)</Label>
          <Input id="portal-password" type="text" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Leave blank to generate one" />
          <p className="form-hint">Either way, the employee must choose their own password the first time they sign in.</p>
        </div>
        <Button type="submit" variant="accent" className="btn-block" loading={create.isPending}>
          {create.isPending ? "Creating..." : "Create login"}
        </Button>
      </form>
    </>
  );
}

function Secret({ secret, onClose }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(secret.password);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Could not copy. Select the password and copy it by hand.");
    }
  };
  return (
    <>
      <DialogHeader>
        <DialogTitle>Temporary password</DialogTitle>
        <DialogDescription>
          Give this to the employee securely (in person or by a private message). It is shown only once and cannot be looked up later; if it is lost, reset the password.
        </DialogDescription>
      </DialogHeader>
      <p className="form-hint">Sign-in email: <strong>{secret.email}</strong></p>
      <div className="portal-secret">
        <code data-testid="temporary-password">{secret.password}</code>
        <Button variant="outline" size="sm" onClick={copy} aria-label="Copy password">
          {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? "Copied" : "Copy"}
        </Button>
      </div>
      <Button variant="accent" className="btn-block" onClick={onClose}>I have saved it</Button>
    </>
  );
}
