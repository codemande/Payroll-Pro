import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import * as authService from "../services/authService";
import { validateRegister } from "../lib/validation";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { Card, CardContent, CardHeader } from "../components/ui/card";

import { Lock, Mail, User, AlertCircle } from "lucide-react";

import ThemeToggle from "../components/ThemeToggle";
import { SkipLink, MAIN_ID } from "../components/PageEffects";
import "../styles/login.css";

export default function RegisterPage() {
  const { signIn } = useAuth();
  const navigate = useNavigate();

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    const problem = validateRegister({ fullName, email, password });
    if (problem) return setError(problem);
    setLoading(true);

    try {
      await authService.register(email, password, fullName);
    } catch (err) {
      const status = err.response?.status;
      if (status === 401 || status === 403) {
        setError("Sign up is closed: an admin account already exists. Please sign in instead.");
      } else {
        setError(err.response?.data?.message || "Signup failed");
      }
      setLoading(false);
      return;
    }

    // Account created: sign in straight away
    const result = await signIn(email, password);
    if (result.error) {
      navigate("/login");
    } else {
      navigate("/");
    }
    setLoading(false);
  };

  return (
    <>
      <SkipLink />
      <main id={MAIN_ID} tabIndex={-1} className="login-page">
      <ThemeToggle className="login-theme-toggle" />
      <div className="login-container animate-fade-in">
        <div className="login-header">
          <img src="/payroll-logo-trimmed.svg" alt="PayrollPro logo" className="login-logo" width="118" height="140" />
          <h1 className="login-title font-display">PayrollPro</h1>
          <p className="login-subtitle">Create the first admin account</p>
        </div>

        <Card className="login-card">
          <CardHeader className="login-card-header">
            <h2 className="login-card-title">Create your account</h2>
          </CardHeader>

          <CardContent>
            <form onSubmit={handleSubmit} className="login-form">
              {error && (
                <div className="form-error" role="alert">
                  <AlertCircle size={16} />
                  {error}
                </div>
              )}

              <div className="login-field">
                <Label htmlFor="fullName">Full name</Label>
                <div className="login-input-wrapper">
                  <User className="login-input-icon" size={16} />
                  <Input
                    id="fullName"
                    type="text"
                    placeholder="Jane Doe"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="login-input"
                    required
                  />
                </div>
              </div>

              <div className="login-field">
                <Label htmlFor="email">Email</Label>
                <div className="login-input-wrapper">
                  <Mail className="login-input-icon" size={16} />
                  <Input
                    id="email"
                    type="email"
                    placeholder="admin@company.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="login-input"
                    required
                  />
                </div>
              </div>

              <div className="login-field">
                <Label htmlFor="password">Password</Label>
                <div className="login-input-wrapper">
                  <Lock className="login-input-icon" size={16} />
                  <Input
                    id="password"
                    type="password"
                    autoComplete="new-password"
                    placeholder="At least 8 characters"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="login-input"
                    minLength={8}
                    required
                  />
                </div>
              </div>

              <Button type="submit" variant="accent" className="btn-block" loading={loading}>
                {loading ? "Creating account..." : "Sign Up"}
              </Button>
            </form>
          </CardContent>
        </Card>

        <p className="login-footer-text">
          Already have an account? <Link to="/login" className="login-link">Sign in</Link>
        </p>
      </div>
    </main>
    </>
  );
}
