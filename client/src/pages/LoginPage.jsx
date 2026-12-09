import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { Card, CardContent, CardHeader } from "../components/ui/card";

import { Lock, Mail, AlertCircle, Eye, UserRound, ShieldCheck, ArrowLeft } from "lucide-react";
import { validateCode } from "../lib/security";

import ThemeToggle from "../components/ThemeToggle";
import { SkipLink, MAIN_ID } from "../components/PageEffects";
import "../styles/login.css";

export default function LoginPage() {
  const { signIn, signInWithCode, signInDemo, signInDemoEmployee } = useAuth();
  const navigate = useNavigate();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);
  const [demoEmployeeLoading, setDemoEmployeeLoading] = useState(false);
  const [mfaToken, setMfaToken] = useState(null); // set after the password step when a 2FA code is needed
  const [code, setCode] = useState("");
  const [useBackup, setUseBackup] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setLoading(true);

    const result = await signIn(email, password);

    if (result.error) {
      setError(result.error);
    } else if (result.mfaRequired) {
      setMfaToken(result.mfaToken);
      setPassword(""); // not needed any more
    } else {
      navigate("/");
    }

    setLoading(false);
  };

  const backToPassword = () => {
    setMfaToken(null);
    setCode("");
    setUseBackup(false);
    setError("");
  };

  const handleCode = async (e) => {
    e.preventDefault();
    const problem = validateCode(code, { allowBackup: useBackup });
    if (problem) return setError(problem);
    setError("");
    setLoading(true);
    const result = await signInWithCode(mfaToken, code.trim());
    if (result.error) {
      setError(result.error);
      if (result.expired) {
        setMfaToken(null);
        setUseBackup(false);
      }
      setCode("");
    } else {
      navigate("/");
    }
    setLoading(false);
  };

  const handleDemo = async () => {
    setError("");
    setLoading(true);
    setDemoLoading(true);
    const result = await signInDemo();
    if (result.error) setError(result.error);
    else navigate("/");
    setLoading(false);
    setDemoLoading(false);
  };

  const handleDemoEmployee = async () => {
    setError("");
    setLoading(true);
    setDemoEmployeeLoading(true);
    const result = await signInDemoEmployee();
    if (result.error) setError(result.error);
    else navigate("/portal");
    setLoading(false);
    setDemoEmployeeLoading(false);
  };

  return (
    <>
      <SkipLink />
      <main id={MAIN_ID} tabIndex={-1} className="login-page">
      <ThemeToggle className="login-theme-toggle" />
      <div className="login-container animate-fade-in">
        {/* Header */}
        <div className="login-header">
          <img src="/payroll-logo-trimmed.svg" alt="PayrollPro logo" className="login-logo" width="118" height="140" fetchPriority="high" />
          <h1 className="login-title font-display">PayrollPro</h1>
          <p className="login-subtitle">
            Payroll management for your team
          </p>
        </div>

        {/* Card */}
        <Card className="login-card">
          <CardHeader className="login-card-header">
            <h2 className="login-card-title">
              {mfaToken ? "Two-factor verification" : "Sign in to your account"}
            </h2>
          </CardHeader>

          <CardContent>
            {mfaToken ? (
              <form onSubmit={handleCode} className="login-form" noValidate>
                {error && (
                  <div className="form-error" role="alert">
                    <AlertCircle size={16} />
                    {error}
                  </div>
                )}
                <p className="login-mfa-intro">
                  {useBackup
                    ? "Enter one of your backup codes. Each code works only once."
                    : "Open your authenticator app and enter the 6-digit code for Payroll Pro."}
                </p>
                <div className="login-field">
                  <Label htmlFor="mfa-code">{useBackup ? "Backup code" : "Verification code"}</Label>
                  <div className="login-input-wrapper">
                    <ShieldCheck className="login-input-icon" size={16} />
                    <Input
                      id="mfa-code"
                      type="text"
                      inputMode={useBackup ? "text" : "numeric"}
                      autoComplete="one-time-code"
                      autoFocus
                      placeholder={useBackup ? "K7M2P-9QXRD" : "123456"}
                      maxLength={useBackup ? 16 : 7}
                      value={code}
                      onChange={(e) => setCode(e.target.value)}
                      className="login-input login-code-input"
                      aria-invalid={Boolean(error)}
                    />
                  </div>
                </div>
                <Button type="submit" variant="accent" className="btn-block" loading={loading} disabled={loading}>
                  {loading ? "Verifying..." : "Verify and sign in"}
                </Button>
                <div className="login-mfa-links">
                  <button type="button" className="login-link login-link-button" onClick={() => { setUseBackup((v) => !v); setCode(""); setError(""); }}>
                    {useBackup ? "Use my authenticator app instead" : "Use a backup code instead"}
                  </button>
                  <button type="button" className="login-link login-link-button" onClick={backToPassword}>
                    <ArrowLeft size={14} /> Back to sign in
                  </button>
                </div>
              </form>
            ) : (
              <>
            <form onSubmit={handleSubmit} className="login-form">
              {error && (
                <div className="form-error" role="alert">
                  <AlertCircle size={16} />
                  {error}
                </div>
              )}

              {/* Email */}
              <div className="login-field">
                <Label htmlFor="email">Email</Label>
                <div className="login-input-wrapper">
                  <Mail className="login-input-icon" size={16} />
                  <Input
                    id="email"
                    type="email"
                    autoComplete="username"
                    placeholder="you@company.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="login-input"
                    required
                  />
                </div>
              </div>

              {/* Password */}
              <div className="login-field">
                <Label htmlFor="password">Password</Label>
                <div className="login-input-wrapper">
                  <Lock className="login-input-icon" size={16} />
                  <Input
                    id="password"
                    type="password"
                    autoComplete="current-password"
                    placeholder="••••••••"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="login-input"
                    required
                  />
                </div>
              </div>

              <Button type="submit" variant="accent" className="btn-block" loading={loading && !demoLoading && !demoEmployeeLoading} disabled={loading}>
                {loading && !demoLoading && !demoEmployeeLoading ? "Signing in..." : "Sign In"}
              </Button>
            </form>

            <div className="login-divider"><span>or</span></div>
            <Button type="button" variant="outline" className="btn-block" onClick={handleDemo} disabled={loading} loading={demoLoading}>
              {!demoLoading && <Eye size={16} />} {demoLoading ? "Starting demo..." : "Try the demo"}
            </Button>
            <Button type="button" variant="outline" className="btn-block login-demo-second" onClick={handleDemoEmployee} disabled={loading} loading={demoEmployeeLoading}>
              {!demoEmployeeLoading && <UserRound size={16} />} {demoEmployeeLoading ? "Starting demo..." : "Try the employee portal"}
            </Button>
            <p className="login-demo-hint">Read-only tours with sample data. No sign-up needed. The demo shows what an admin sees, or what an employee sees.</p>
              </>
            )}
          </CardContent>
        </Card>

        <p className="login-footer-text">
          Employees: sign in with the email and temporary password your administrator gave you.
          <br />
          First time here? <Link to="/register" className="login-link">Create the first admin account</Link>
        </p>
      </div>
    </main>
    </>
  );
}