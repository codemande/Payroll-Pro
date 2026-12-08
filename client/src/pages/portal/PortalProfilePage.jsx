import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Pencil, UserRound, KeyRound } from "lucide-react";
import api from "../../services/api";
import { useAuth } from "../../hooks/useAuth";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Label } from "../../components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "../../components/ui/card";
import { LoadingState } from "../../components/ui/spinner";
import EmptyState from "../../components/EmptyState";
import PageHeader from "../../components/PageHeader";
import ChangePasswordForm from "../../components/portal/ChangePasswordForm";
import { getErrorMessage } from "../../lib/errors";
import { fmtDate } from "../../lib/leave";
import { validatePhone } from "../../lib/portal";
import { useMyProfile } from "../../hooks/usePortalData";
import "../../styles/portal.css";

const Row = ({ label, children }) => (
  <div className="detail-row">
    <span className="detail-row-label">{label}</span>
    <span className="detail-row-value portal-value">{children || <span className="text-muted">Not set</span>}</span>
  </div>
);

export default function PortalProfilePage() {
  const { isDemoEmployee } = useAuth();
  const { data, isLoading, isError, refetch } = useMyProfile();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [phone, setPhone] = useState("");

  const save = useMutation({
    mutationFn: async () => (await api.put("/me/profile", { phone: phone.trim() })).data,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["me-profile"] });
      toast.success("Phone number updated");
      setEditing(false);
    },
    onError: (err) => toast.error(getErrorMessage(err, "Could not update your phone number")),
  });

  if (isLoading) return <LoadingState label="Loading your profile..." />;
  if (isError) return <EmptyState icon={UserRound} title="Could not load your profile" description="Something went wrong while fetching it." action={<Button variant="outline" onClick={() => refetch()}>Try again</Button>} />;

  const { employee: e, account } = data;

  return (
    <div>
      <PageHeader title="My profile" subtitle="Your details as your employer has them. Contact your administrator to correct anything other than your phone number." />

      <div className="detail-grid">
        <Card>
          <CardHeader>
            <CardTitle className="portal-card-title"><UserRound size={18} aria-hidden="true" /> Details</CardTitle>
          </CardHeader>
          <CardContent className="detail-list">
            <Row label="Name">{`${e.firstName || ""} ${e.lastName || ""}`.trim()}</Row>
            <Row label="Employee number">{e.employeeNumber}</Row>
            <Row label="Position">{e.position?.title}</Row>
            <Row label="Department">{e.position?.department}</Row>
            <Row label="Email">{e.email}</Row>
            <Row label="Hire date">{fmtDate(e.hireDate)}</Row>
            <div className="detail-row">
              <span className="detail-row-label">Phone</span>
              {editing ? (
                <form
                  className="portal-inline-form"
                  onSubmit={(ev) => {
                    ev.preventDefault();
                    const err = validatePhone(phone);
                    if (err) return toast.error(err);
                    save.mutate();
                  }}
                >
                  <Label htmlFor="profile-phone" className="sr-only">Phone number</Label>
                  <Input id="profile-phone" type="tel" inputMode="tel" autoComplete="tel" maxLength={30} value={phone} onChange={(ev) => setPhone(ev.target.value)} placeholder="e.g. 0801 234 5678" autoFocus />
                  <Button type="submit" size="sm" variant="accent" loading={save.isPending}>Save</Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)} disabled={save.isPending}>Cancel</Button>
                </form>
              ) : (
                <span className="detail-row-value portal-value">
                  {e.phone || <span className="text-muted">Not set</span>}
                  {!isDemoEmployee && (
                    <Button variant="ghost" size="sm" className="icon-action" aria-label="Edit phone number" title="Edit phone number" onClick={() => { setPhone(e.phone || ""); setEditing(true); }}>
                      <Pencil size={14} />
                    </Button>
                  )}
                </span>
              )}
            </div>
            <Row label="Sign-in email">{account.email}</Row>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="portal-card-title"><KeyRound size={18} aria-hidden="true" /> Password</CardTitle>
          </CardHeader>
          <CardContent>
            {isDemoEmployee ? (
              <p className="form-hint">The demo account has no password to change.</p>
            ) : (
              <ChangePasswordForm />
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
