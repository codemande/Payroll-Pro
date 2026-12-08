import { useNavigate } from "react-router-dom";
import { KeyRound } from "lucide-react";
import { useAuth } from "../../hooks/useAuth";
import { Card, CardContent, CardHeader, CardTitle } from "../../components/ui/card";
import ChangePasswordForm from "../../components/portal/ChangePasswordForm";
import PageHeader from "../../components/PageHeader";
import "../../styles/portal.css";

// First sign-in: the temporary password from the administrator must be replaced before anything else opens.
export default function PortalPasswordPage() {
  const { refreshUser } = useAuth();
  const navigate = useNavigate();
  return (
    <div className="portal-narrow">
      <PageHeader title="Choose a new password" subtitle="Your administrator gave you a temporary password. Set your own to continue." />
      <Card>
        <CardHeader>
          <CardTitle className="portal-card-title"><KeyRound size={18} aria-hidden="true" /> New password</CardTitle>
        </CardHeader>
        <CardContent>
          <ChangePasswordForm
            submitLabel="Save and continue"
            onDone={async () => {
              await refreshUser();
              navigate("/portal", { replace: true });
            }}
          />
        </CardContent>
      </Card>
    </div>
  );
}
