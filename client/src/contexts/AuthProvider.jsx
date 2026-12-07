import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AuthContext } from "./authContext";
import * as authService from "../services/authService";

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [loading, setLoading] = useState(true);
  const queryClient = useQueryClient();

  const fetchUser = async () => {
    try {
      const data = await authService.getMe();
      setUser(data.user);
      setIsAdmin(data.user?.role === "admin");
      return data.user || null;
    } catch {
      setUser(null);
      setIsAdmin(false);
      return null;
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchUser();
  }, []);

  // Session expired (a data request got a 401): drop the user so the router sends them to /login
  useEffect(() => {
    const onExpired = () => {
      setUser(null);
      setIsAdmin(false);
      queryClient.clear();
    };
    window.addEventListener("auth:expired", onExpired);
    return () => window.removeEventListener("auth:expired", onExpired);
  }, [queryClient]);

  const signIn = async (email, password) => {
    try {
      await authService.login(email, password);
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
      setUser(null);
      setIsAdmin(false);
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
        loading,
        signIn,
        signUp,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}