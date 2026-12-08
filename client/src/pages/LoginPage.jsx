import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { Card, CardContent, CardHeader } from "../components/ui/card";

import { Lock, Mail, AlertCircle, Eye } from "lucide-react";

import ThemeToggle from "../components/ThemeToggle";
import "../styles/login.css";

export default function LoginPage() {
  const { signIn, signInDemo } = useAuth();
  const navigate = useNavigate();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setLoading(true);

    const result = await signIn(email, password);

    if (result.error) {
      setError(result.error);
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

  return (
    <div className="login-page">
      <ThemeToggle className="login-theme-toggle" />
      <div className="login-container animate-fade-in">
        {/* Header */}
        <div className="login-header">
          <img src="/payroll-logo-trimmed.svg" alt="PayrollPro logo" className="login-logo" width="118" height="140" />
          <h1 className="login-title font-display">PayrollPro</h1>
          <p className="login-subtitle">
            Admin Payroll Management System
          </p>
        </div>

        {/* Card */}
        <Card className="login-card">
          <CardHeader className="login-card-header">
            <h2 className="login-card-title">
              Sign in to your account
            </h2>
          </CardHeader>

          <CardContent>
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
                    placeholder="admin@company.com"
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

              <Button type="submit" variant="accent" className="btn-block" loading={loading && !demoLoading} disabled={loading}>
                {loading && !demoLoading ? "Signing in..." : "Sign In"}
              </Button>
            </form>

            <div className="login-divider"><span>or</span></div>
            <Button type="button" variant="outline" className="btn-block" onClick={handleDemo} disabled={loading} loading={demoLoading}>
              {!demoLoading && <Eye size={16} />} {demoLoading ? "Starting demo..." : "Try the demo"}
            </Button>
            <p className="login-demo-hint">Read-only tour with sample data. No sign-up needed.</p>
          </CardContent>
        </Card>

        <p className="login-footer-text">
          First time here? <Link to="/register" className="login-link">Create the first admin account</Link>
          <br />
          Otherwise, contact your system administrator for access
        </p>
      </div>
    </div>
  );
}