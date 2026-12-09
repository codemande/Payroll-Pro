import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AuthContext } from "./authContext";
import * as authService from "../services/authService";
import { can as userCan, isStaff as userIsStaff } from "../lib/permissions";
import { sessionHint as hint } from "../lib/sessionHint";
import { setActiveCompany, setStoredCompanyId } from "../lib/currency";

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [isReadOnly, setIsReadOnly] = useState(false); // read-only "viewer" account (the public demo)
  const [isEmployee, setIsEmployee] = useState(false); // employee self-service portal account
  const [loading, setLoading] = useState(hint.has); // nothing to wait for when this browser has never signed in
  const queryClient = useQueryClient();

  const fetchUser = async () => {
    try {
      const data = await authService.getMe();
      // The server tells which company the request was about (the remembered one, or the login's first). Remember it,
      // and let the money formatters know its currency.
      setActiveCompany(data.user?.company);
      setStoredCompanyId(data.user?.company?.id ?? null);
      setUser(data.user);
      setIsAdmin(data.user?.role === "admin");
      setIsReadOnly(data.user?.role === "viewer");
      setIsEmployee(data.user?.role === "employee");
      if (data.user) hint.set();
      return data.user || null;
    } catch (err) {
      // Only forget the marker when the server really said "not signed in" (a network error must not sign anyone out)
      if (err?.response?.status === 401) hint.clear();
      setActiveCompany(null);
      setUser(null);
      setIsAdmin(false);
      setIsReadOnly(false);
      setIsEmployee(false);
      return null;
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    // Initial session check on mount: fetchUser awaits the network before it sets state.
    if (!hint.has()) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchUser();
  }, []);

  // Session expired (a data request got a 401): drop the user so the router sends them to /login
  useEffect(() => {
    const onExpired = () => {
      setUser(null);
      setIsAdmin(false);
      setIsReadOnly(false);
      setIsEmployee(false);
      queryClient.clear();
      hint.clear();
      setActiveCompany(null);
    };
    window.addEventListener("auth:expired", onExpired);
    return () => window.removeEventListener("auth:expired", onExpired);
  }, [queryClient]);

  // The remembered company is no longer one this login can use: forget it, so the server picks a working one
  useEffect(() => {
    const onInvalid = () => {
      setStoredCompanyId(null);
      queryClient.clear();
      fetchUser();
    };
    window.addEventListener("company:invalid", onInvalid);
    return () => window.removeEventListener("company:invalid", onInvalid);
  }, [queryClient]);

  // Company switcher: remember the choice (sent as X-Company-Id with every request), drop everything loaded for the
  // old company and load who-am-I again, because the role (and so the permissions) can differ per company.
  const switchCompany = async (companyId) => {
    if (!companyId || companyId === user?.company?.id) return;
    setStoredCompanyId(companyId);
    queryClient.clear();
    await fetchUser();
  };

  // Result: { error } | { mfaRequired: true, mfaToken } (a 2FA code is needed: call signInWithCode) | { error: null }
  const signIn = async (email, password) => {
    try {
      const data = await authService.login(email, password);
      if (data?.mfaRequired) return { error: null, mfaRequired: true, mfaToken: data.mfaToken };
      const me = await fetchUser();
      if (!me) {
        return {
          error:
            "Signed in, but the browser did not keep the session cookie. Check that CLIENT_URL in server/.env matches this page's address and restart the server.",
        };
      }
      return { error: null };
    } catch (err) {
      if (err.response) return { error: err.response.data?.message || "Login failed" };
      return { error: "Cannot reach the server. Is it running, and does VITE_API_URL in client/.env point to it?" };
    }
  };

  // Second step of a two-factor sign-in. `expired: true` means the first step timed out and must be repeated.
  const signInWithCode = async (mfaToken, code) => {
    try {
      await authService.verifyTwoFactor(mfaToken, code);
      const me = await fetchUser();
      if (!me) return { error: "Signed in, but the browser did not keep the session cookie." };
      return { error: null };
    } catch (err) {
      if (err.response) return { error: err.response.data?.message || "Verification failed", expired: err.response.data?.code === "MFA_EXPIRED", locked: err.response.data?.code === "MFA_LOCKED" };
      return { error: "Cannot reach the server. Is it running, and does VITE_API_URL in client/.env point to it?" };
    }
  };

  const signInDemo = async () => {
    try {
      await authService.demoLogin();
      const me = await fetchUser();
      if (!me) return { error: "Signed in, but the browser did not keep the session cookie." };
      return { error: null };
    } catch (err) {
      if (err.response) return { error: err.response.data?.message || "Demo login failed" };
      return { error: "Cannot reach the server. It may be waking up; try again in a few seconds." };
    }
  };

  const signInDemoEmployee = async () => {
    try {
      await authService.demoEmployeeLogin();
      const me = await fetchUser();
      if (!me) return { error: "Signed in, but the browser did not keep the session cookie." };
      return { error: null };
    } catch (err) {
      if (err.response) return { error: err.response.data?.message || "Demo login failed" };
      return { error: "Cannot reach the server. It may be waking up; try again in a few seconds." };
    }
  };

  const signUp = async (email, password, fullName) => {
    try {
      await authService.register(email, password, fullName);
      return { error: null };
    } catch {
      return { error: "Signup failed" };
    }
  };

  const signOut = async () => {
    try {
      await authService.logout();
      hint.clear();
      setStoredCompanyId(null);
      setActiveCompany(null);
      setUser(null);
      setIsAdmin(false);
      setIsReadOnly(false);
      setIsEmployee(false);
      queryClient.clear(); // don't show the previous user's data to the next login
    } catch (error) {
      console.error("Logout error:", error);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isAdmin,
        company: user?.company ?? null,
        companies: user?.companies ?? [],
        switchCompany,
        isHr: user?.role === "hr",
        isStaff: userIsStaff(user),
        role: user?.role ?? null,
        can: (permission) => userCan(user, permission),
        isReadOnly,
        isEmployee,
        isDemoEmployee: Boolean(user?.isDemo),
        mustChangePassword: Boolean(user?.mustChangePassword),
        refreshUser: fetchUser,
        loading,
        signIn,
        signInWithCode,
        signInDemo,
        signInDemoEmployee,
        signUp,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}