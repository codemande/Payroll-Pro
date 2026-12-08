import { useNavigate } from "react-router-dom";
import { KeyRound, ShieldCheck } from "lucide-react";
import { useAuth } from "../hooks/useAuth";
import { Card, CardContent, CardHeader, CardTitle } from "../components/ui/card";
import ChangePasswordForm from "../components/portal/ChangePasswordForm";
import PageHeader from "../components/PageHeader";
import { ROLE_OPTIONS, roleLabel } from "../lib/permissions";
import "../styles/portal.css";
import "../styles/users.css";

// "My account" for admins and HR: who you are, what your role allows, and the password form.
// A new user signs in with a temporary password and can open nothing else until it is replaced.
export default function AccountPage() {
  const { user, role, mustChangePassword, refreshUser } = useAuth();
  const navigate = useNavigate();
  const info = ROLE_OPTIONS.find((r) => r.value === role);

  return (
    <div className="portal-narrow">
      <PageHeader
        title={mustChangePassword ? "Choose a new password" : "My account"}
        subtitle={mustChangePassword ? "You signed in with a temporary password. Set your own to continue." : "Your sign-in details and password"}
      />

      {!mustChangePassword && (
        <Card className="section-gap">
          <CardHeader>
            <CardTitle className="portal-card-title"><ShieldCheck size={18} aria-hidden="true" /> Signed in as</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="detail-list">
              {user?.fullName && <div className="detail-row"><span className="detail-row-label">Name</span><span className="detail-row-value">{user.fullName}</span></div>}
              <div className="detail-row"><span className="detail-row-label">Email</span><span className="detail-row-value">{user?.email}</span></div>
              <div className="detail-row"><span className="detail-row-label">Role</span><span className="badge badge-accent">{roleLabel(role)}</span></div>
            </div>
            {info && <p className="form-hint account-role-note">{info.summary}</p>}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="portal-card-title"><KeyRound size={18} aria-hidden="true" /> {mustChangePassword ? "New password" : "Change password"}</CardTitle>
        </CardHeader>
        <CardContent>
          <ChangePasswordForm
            endpoint="/auth/password"
            submitLabel={mustChangePassword ? "Save and continue" : "Change password"}
            onDone={async () => {
              const wasForced = mustChangePassword;
              await refreshUser();
              if (wasForced) navigate("/", { replace: true });
            }}
          />
        </CardContent>
      </Card>
    </div>
  );
}
