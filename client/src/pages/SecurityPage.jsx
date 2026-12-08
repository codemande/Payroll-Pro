import { Link } from "react-router-dom";
import { KeyRound, Lock } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "../components/ui/card";
import PageHeader from "../components/PageHeader";
import TwoFactorCard from "../components/security/TwoFactorCard";
import { Button } from "../components/ui/button";
import "../styles/portal.css";
import "../styles/users.css";
import "../styles/security.css";

// Security settings for admins and HR: two-factor sign-in, and a pointer to the password form on My account.
export default function SecurityPage() {
  return (
    <div className="portal-narrow">
      <PageHeader title="Security" subtitle="Protect your sign-in" />
      <TwoFactorCard />
      <Card>
        <CardHeader>
          <CardTitle className="portal-card-title"><KeyRound size={18} aria-hidden="true" /> Password</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="form-hint security-password-note"><Lock size={14} aria-hidden="true" /> Change your password on the My account page. If you forget it, an administrator can issue a temporary one from the Users page.</p>
          <Button asChild variant="outline"><Link to="/account">Change password</Link></Button>
        </CardContent>
      </Card>
    </div>
  );
}
