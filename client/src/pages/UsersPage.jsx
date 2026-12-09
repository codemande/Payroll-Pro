import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertCircle, KeyRound, Power, ShieldCheck, ShieldOff, UserCog, UserPlus, Users } from "lucide-react";
import api from "../services/api";
import { Button } from "../components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../components/ui/card";
import { Dialog, DialogContent } from "../components/ui/dialog";
import { LoadingState } from "../components/ui/spinner";
import PageHeader from "../components/PageHeader";
import EmptyState from "../components/EmptyState";
import ConfirmDialog from "../components/ConfirmDialog";
import InviteDialog from "../components/users/InviteDialog";
import ChangeRoleDialog from "../components/users/ChangeRoleDialog";
import TempPasswordDialog from "../components/users/TempPasswordDialog";
import { getErrorMessage } from "../lib/errors";
import { ROLE_OPTIONS, roleLabel, userRowActions, userStatus } from "../lib/permissions";
import "../styles/users.css";

const when = (iso) => (iso ? new Date(iso).toLocaleString(undefined, { year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : null);

// Administrators only: invite staff, change roles, deactivate or reactivate logins, reset passwords.
export default function UsersPage() {
  const queryClient = useQueryClient();
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ["users"], queryFn: async () => (await api.get("/users")).data });

  const [inviteOpen, setInviteOpen] = useState(false);
  const [roleFor, setRoleFor] = useState(null);
  const [toggleFor, setToggleFor] = useState(null);
  const [resetFor, setResetFor] = useState(null);
  const [mfaFor, setMfaFor] = useState(null);
  const [secret, setSecret] = useState(null); // { email, name, password, invited } shown once

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["users"] });
  const nameOf = (u) => u.fullName || u.email;

  const toggle = useMutation({
    mutationFn: async (u) => (await api.put(`/users/${u.id}`, { isActive: !u.isActive })).data,
    onSuccess: (res) => {
      refresh();
      setToggleFor(null);
      toast.success(res.user.isActive ? `${nameOf(res.user)} can sign in again` : `${nameOf(res.user)} has been deactivated`);
      // the audit log learns about it too
      queryClient.invalidateQueries({ queryKey: ["audit-log"] });
    },
    onError: (err) => { setToggleFor(null); toast.error(getErrorMessage(err, "Could not update the user")); },
  });

  const reset = useMutation({
    mutationFn: async (u) => (await api.post(`/users/${u.id}/reset-password`, {})).data,
    onSuccess: (res) => {
      refresh();
      setResetFor(null);
      setSecret({ email: res.user.email, name: nameOf(res.user), password: res.temporaryPassword, invited: false });
    },
    onError: (err) => { setResetFor(null); toast.error(getErrorMessage(err, "Could not reset the password")); },
  });

  const disableMfa = useMutation({
    mutationFn: async (u) => (await api.post(`/users/${u.id}/disable-2fa`, {})).data,
    onSuccess: (res) => {
      refresh();
      setMfaFor(null);
      toast.success(`Two-factor sign-in is off for ${nameOf(res.user)}. They can sign in with their password and set it up again.`);
      queryClient.invalidateQueries({ queryKey: ["audit-log"] });
    },
    onError: (err) => { setMfaFor(null); toast.error(getErrorMessage(err, "Could not turn off two-factor sign-in")); },
  });

  const users = data?.users ?? [];

  return (
    <div>
      <PageHeader title="Users" subtitle="Invite staff, choose what each person can do, and switch logins off when someone leaves">
        <Button variant="accent" onClick={() => setInviteOpen(true)}><UserPlus size={16} /> Invite user</Button>
      </PageHeader>

      <Card className="section-gap">
        <CardHeader><CardTitle className="portal-card-title"><ShieldCheck size={18} aria-hidden="true" /> What each role can do</CardTitle></CardHeader>
        <CardContent>
          <dl className="role-guide">
            {ROLE_OPTIONS.map((r) => (
              <div key={r.value}>
                <dt><span className="badge badge-accent">{r.label}</span></dt>
                <dd>{r.summary}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>

      {isLoading ? (
        <LoadingState label="Loading users..." />
      ) : isError ? (
        <EmptyState icon={AlertCircle} title="Could not load users" description="Something went wrong while fetching the users." action={<Button variant="outline" onClick={() => refetch()}>Try again</Button>} />
      ) : users.length === 0 ? (
        <EmptyState icon={Users} title="No users yet" description="Invite the people who will run payroll with you." action={<Button variant="accent" onClick={() => setInviteOpen(true)}><UserPlus size={16} /> Invite user</Button>} />
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>User</th>
                <th>Role</th>
                <th className="text-center">Status</th>
                <th>Last sign-in</th>
                <th className="text-center">Actions</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => {
                const allowed = userRowActions(u);
                const status = userStatus(u);
                return (
                  <tr key={u.id} className={u.isActive ? undefined : "user-row-off"}>
                    <td className="cell-title">
                      <div>
                        <p className="cell-main">
                          {u.fullName || u.email}
                          {u.isSelf && <span className="badge user-tag">You</span>}
                          {u.isDemo && <span className="badge user-tag">Public demo</span>}
                        </p>
                        <p className="cell-sub">{u.fullName ? u.email : "No name on file"}{u.invitedByEmail ? ` · invited by ${u.invitedByEmail}` : ""}</p>
                      </div>
                    </td>
                    <td data-label="Role"><span className="badge badge-accent">{roleLabel(u.role)}</span></td>
                    <td data-label="Status" className="text-center"><span className={`badge ${status.tone}`}>{status.label}</span>{u.twoFactorEnabled && <span className="badge user-tag" title="Signs in with an authenticator app code"><ShieldCheck size={12} aria-hidden="true" /> 2FA</span>}</td>
                    <td data-label="Last sign-in">{when(u.lastLoginAt) ?? <span className="text-muted">Never</span>}</td>
                    <td className="text-center cell-actions">
                      {allowed.reason ? (
                        <span className="cell-sub" title={allowed.reason}>{u.isDemo ? "Fixed" : "Not for yourself"}</span>
                      ) : (
                        <div className="row-actions">
                          <Button variant="ghost" size="sm" onClick={() => setRoleFor(u)} aria-label={`Change role of ${nameOf(u)}`}><UserCog size={14} /> Role</Button>
                          <Button variant="ghost" size="sm" onClick={() => setResetFor(u)} aria-label={`Reset password of ${nameOf(u)}`}><KeyRound size={14} /> Reset</Button>
                          {allowed.twoFactor && (
                            <Button variant="ghost" size="sm" onClick={() => setMfaFor(u)} aria-label={`Turn off two-factor sign-in for ${nameOf(u)}`}><ShieldOff size={14} /> 2FA off</Button>
                          )}
                          <Button
                            variant="ghost"
                            size="sm"
                            className={u.isActive ? "icon-action-danger" : undefined}
                            onClick={() => (u.isActive ? setToggleFor(u) : toggle.mutate(u))}
                            loading={toggle.isPending && toggle.variables?.id === u.id}
                            aria-label={`${u.isActive ? "Deactivate" : "Reactivate"} ${nameOf(u)}`}
                          >
                            <Power size={14} /> {u.isActive ? "Deactivate" : "Reactivate"}
                          </Button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <p className="form-hint users-footnote">
        Every invite, role change, deactivation, password reset and two-factor reset is recorded in the audit log (never the passwords). There is always at least one active administrator.
      </p>

      <Dialog open={inviteOpen} onOpenChange={setInviteOpen}>
        <DialogContent>
          {inviteOpen && (
            <InviteDialog
              onInvited={(res) => {
                setInviteOpen(false);
                refresh();
                if (res.existingLogin) return toast.success(`${res.user.fullName || res.user.email} already had a login: they now also have access to this company. Nothing else changed for them.`);
                toast.success(`${res.user.fullName || res.user.email} invited`);
                setSecret({ email: res.user.email, name: res.user.fullName, password: res.temporaryPassword, invited: true });
              }}
            />
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(roleFor)} onOpenChange={(o) => !o && setRoleFor(null)}>
        <DialogContent>
          {roleFor && (
            <ChangeRoleDialog
              user={roleFor}
              onChanged={(u) => {
                setRoleFor(null);
                refresh();
                toast.success(`${nameOf(u)} is now ${roleLabel(u.role)}`);
              }}
            />
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(secret)} onOpenChange={(o) => !o && setSecret(null)}>
        <DialogContent>{secret && <TempPasswordDialog secret={secret} onClose={() => setSecret(null)} />}</DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(toggleFor)}
        onOpenChange={(o) => !o && !toggle.isPending && setToggleFor(null)}
        title={`Deactivate ${toggleFor ? nameOf(toggleFor) : ""}?`}
        description="They are signed out of every device straight away and cannot sign in until you reactivate them. Nothing they created is deleted."
        confirmLabel="Deactivate"
        pending={toggle.isPending}
        onConfirm={() => toggle.mutate(toggleFor)}
      />
      <ConfirmDialog
        open={Boolean(mfaFor)}
        onOpenChange={(o) => !o && !disableMfa.isPending && setMfaFor(null)}
        title={`Turn off two-factor sign-in for ${mfaFor ? nameOf(mfaFor) : ""}?`}
        description="Use this when they lost their phone and their backup codes. They can then sign in with their password alone, and should set up two-factor again from the Security page. Their other sessions are not affected."
        confirmLabel="Turn off 2FA"
        pending={disableMfa.isPending}
        onConfirm={() => disableMfa.mutate(mfaFor)}
      />
      <ConfirmDialog
        open={Boolean(resetFor)}
        onOpenChange={(o) => !o && !reset.isPending && setResetFor(null)}
        title={`Reset the password of ${resetFor ? nameOf(resetFor) : ""}?`}
        description="A new temporary password is generated and the old one stops working. They must choose their own at next sign-in."
        confirmLabel="Reset password"
        pending={reset.isPending}
        onConfirm={() => reset.mutate(resetFor)}
      />
    </div>
  );
}
