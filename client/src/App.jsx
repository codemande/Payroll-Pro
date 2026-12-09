import { ThemeProvider } from "next-themes";
import { Toaster as Sonner } from "./components/ui/sonner";
import { LoadingState } from "./components/ui/spinner";
import { TooltipProvider } from "./components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { useAuth } from "./hooks/useAuth.js";
import { AuthProvider } from "./contexts/AuthProvider.jsx";
import { Button } from "./components/ui/button";
import { ShieldOff } from "lucide-react";
import { homePathFor } from "./lib/portal";
import { mustChangeStaffPassword, STAFF_ROLES } from "./lib/permissions";
import { sessionHint } from "./lib/sessionHint";
import { toast } from "sonner";
import { lazy, Suspense, useEffect } from "react";

import AppLayout from "./components/AppLayout";
import PageEffects from "./components/PageEffects";
import LoginPage from "./pages/LoginPage";
import EmptyState from "./components/EmptyState";
import PortalLayout from "./components/portal/PortalLayout";
import "./styles/app.css";

// Each page is its own download, fetched when first visited, so the first screen stays small and fast.
const pageLoaders = {
  RegisterPage: () => import("./pages/RegisterPage"),
  DashboardPage: () => import("./pages/DashboardPage"),
  EmployeesPage: () => import("./pages/EmployeesPage"),
  EmployeeDetailPage: () => import("./pages/EmployeeDetailPage"),
  ImportEmployeesPage: () => import("./pages/ImportEmployeesPage"),
  PositionsPage: () => import("./pages/PositionsPage"),
  DeductionsPage: () => import("./pages/DeductionsPage"),
  TaxRulesPage: () => import("./pages/TaxRulesPage"),
  LeavePage: () => import("./pages/LeavePage"),
  AttendancePage: () => import("./pages/AttendancePage"),
  PayrollRunsPage: () => import("./pages/PayrollRunsPage"),
  PayrollRunDetailPage: () => import("./pages/PayrollRunDetailPage"),
  AuditLogPage: () => import("./pages/AuditLogPage"),
  UsersPage: () => import("./pages/UsersPage"),
  CompaniesPage: () => import("./pages/CompaniesPage"),
  AccountPage: () => import("./pages/AccountPage"),
  SecurityPage: () => import("./pages/SecurityPage"),
  NotificationsPage: () => import("./pages/NotificationsPage"),
  PortalOverviewPage: () => import("./pages/portal/PortalOverviewPage"),
  PortalPayslipsPage: () => import("./pages/portal/PortalPayslipsPage"),
  PortalLeavePage: () => import("./pages/portal/PortalLeavePage"),
  PortalAttendancePage: () => import("./pages/portal/PortalAttendancePage"),
  PortalProfilePage: () => import("./pages/portal/PortalProfilePage"),
  PortalPasswordPage: () => import("./pages/portal/PortalPasswordPage"),
  NotFound: () => import("./pages/NotFound"),
};
const RegisterPage = lazy(pageLoaders.RegisterPage);
const DashboardPage = lazy(pageLoaders.DashboardPage);
const EmployeesPage = lazy(pageLoaders.EmployeesPage);
const EmployeeDetailPage = lazy(pageLoaders.EmployeeDetailPage);
const ImportEmployeesPage = lazy(pageLoaders.ImportEmployeesPage);
const PositionsPage = lazy(pageLoaders.PositionsPage);
const DeductionsPage = lazy(pageLoaders.DeductionsPage);
const TaxRulesPage = lazy(pageLoaders.TaxRulesPage);
const LeavePage = lazy(pageLoaders.LeavePage);
const AttendancePage = lazy(pageLoaders.AttendancePage);
const PayrollRunsPage = lazy(pageLoaders.PayrollRunsPage);
const PayrollRunDetailPage = lazy(pageLoaders.PayrollRunDetailPage);
const AuditLogPage = lazy(pageLoaders.AuditLogPage);
const UsersPage = lazy(pageLoaders.UsersPage);
const CompaniesPage = lazy(pageLoaders.CompaniesPage);
const AccountPage = lazy(pageLoaders.AccountPage);
const SecurityPage = lazy(pageLoaders.SecurityPage);
const NotificationsPage = lazy(pageLoaders.NotificationsPage);
const PortalOverviewPage = lazy(pageLoaders.PortalOverviewPage);
const PortalPayslipsPage = lazy(pageLoaders.PortalPayslipsPage);
const PortalLeavePage = lazy(pageLoaders.PortalLeavePage);
const PortalAttendancePage = lazy(pageLoaders.PortalAttendancePage);
const PortalProfilePage = lazy(pageLoaders.PortalProfilePage);
const PortalPasswordPage = lazy(pageLoaders.PortalPasswordPage);
const NotFound = lazy(pageLoaders.NotFound);

// Start downloading the page for this address right away, in parallel with the "who is signed in?" request, instead of
// only after that request has finished. (Same function object as the one lazy() uses, so the page is downloaded once.)
const PRELOAD_BY_PATH = {
  "/": "DashboardPage",
  "/employees": "EmployeesPage",
  "/employees/import": "ImportEmployeesPage",
  "/positions": "PositionsPage",
  "/deductions": "DeductionsPage",
  "/tax-rules": "TaxRulesPage",
  "/leave": "LeavePage",
  "/attendance": "AttendancePage",
  "/payroll-runs": "PayrollRunsPage",
  "/audit-log": "AuditLogPage",
  "/users": "UsersPage",
  "/companies": "CompaniesPage",
  "/account": "AccountPage",
  "/security": "SecurityPage",
  "/notifications": "NotificationsPage",
  "/portal/notifications": "NotificationsPage",
  "/register": "RegisterPage",
  "/portal": "PortalOverviewPage",
  "/portal/payslips": "PortalPayslipsPage",
  "/portal/leave": "PortalLeavePage",
  "/portal/attendance": "PortalAttendancePage",
  "/portal/profile": "PortalProfilePage",
  "/portal/change-password": "PortalPasswordPage",
};
const PRELOAD_BY_PATTERN = [
  [/^\/employees\/[^/]+\/?$/, "EmployeeDetailPage"],
  [/^\/payroll-runs\/[^/]+\/?$/, "PayrollRunDetailPage"],
];
function preloadPage(pathname) {
  const clean = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  const name = PRELOAD_BY_PATH[clean] || PRELOAD_BY_PATTERN.find(([re]) => re.test(clean))?.[1];
  if (name) pageLoaders[name]().catch(() => {}); // a failed download is retried by React when the page is rendered
}
if (typeof window !== "undefined" && sessionHint.has()) preloadPage(window.location.pathname);

// Do not retry requests the server refused on purpose (retrying a 429 only makes the wait longer)
const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: (count, error) => count < 2 && ![400, 401, 403, 404, 409, 429].includes(error?.response?.status) } },
});

// One friendly notice (not one per failed request) when the server says "too many requests" to a page that was loading data
function RateLimitNotice() {
  useEffect(() => {
    const onLimited = (e) => toast.warning(e.detail?.message || "You are sending requests too quickly. Please wait a moment and try again.", { id: "rate-limited", duration: 8000 });
    window.addEventListener("api:rate-limited", onLimited);
    return () => window.removeEventListener("api:rate-limited", onLimited);
  }, []);
  return null;
}

// permission: optional, the permission a page needs (see lib/permissions.js). Without it, anyone with a staff role may open the page.
function ProtectedRoute({ children, permission, allowTempPassword = false }) {
  const { user, role, can, isEmployee, loading, signOut } = useAuth();

  if (loading) return <LoadingState page label="Loading PayrollPro..." />;

  if (!user) return <Navigate to="/login" replace />;

  // Employees have their own area; they never see the admin app
  if (isEmployee) return <Navigate to="/portal" replace />;

  if (!STAFF_ROLES.includes(role))
    return (
      <div className="access-denied">
        <h2>Access Denied</h2>
        <p>Your login has no access to this system. Ask an administrator to give you a role.</p>
        <Button variant="outline" onClick={signOut}>Sign Out</Button>
      </div>
    );

  // A new user with a temporary password can open nothing but the account page until they choose their own
  if (mustChangeStaffPassword(user) && !allowTempPassword) return <Navigate to="/account" replace />;

  if (permission && !can(permission))
    return (
      <AppLayout>
        <EmptyState
          icon={ShieldOff}
          title="This page is not available to your role"
          description="Ask an administrator if you need access. You can still use everything else in the menu."
          action={<Button variant="outline" onClick={() => window.history.back()}>Go back</Button>}
        />
      </AppLayout>
    );

  return (
    <AppLayout>
      <Suspense fallback={<LoadingState label="Loading page..." />}>{children}</Suspense>
    </AppLayout>
  );
}

// Employee portal pages: employees only. Admins and the demo viewer are sent back to the admin app.
// Until the temporary password is replaced, the only page that opens is the change-password screen.
function PortalRoute({ children, passwordPage = false }) {
  const { user, isEmployee, mustChangePassword, loading } = useAuth();

  if (loading) return <LoadingState page label="Loading PayrollPro..." />;
  if (!user) return <Navigate to="/login" replace />;
  if (!isEmployee) return <Navigate to="/" replace />;
  if (mustChangePassword && !passwordPage) return <Navigate to="/portal/change-password" replace />;
  if (!mustChangePassword && passwordPage) return <Navigate to="/portal" replace />;

  return (
    <PortalLayout>
      <Suspense fallback={<LoadingState label="Loading page..." />}>{children}</Suspense>
    </PortalLayout>
  );
}

function AppRoutes() {
  const { user, loading } = useAuth();

  if (loading) return <LoadingState page label="Loading PayrollPro..." />;

  return (
    <>
      <PageEffects />
      <Suspense fallback={<LoadingState page label="Loading PayrollPro..." />}>
        <Routes>
          <Route
            path="/login"
            element={user ? <Navigate to={homePathFor(user)} replace /> : <LoginPage />}
          />

          <Route
            path="/register"
            element={user ? <Navigate to={homePathFor(user)} replace /> : <RegisterPage />}
          />

          <Route
            path="/"
            element={
              <ProtectedRoute>
                <DashboardPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/employees"
            element={
              <ProtectedRoute>
                <EmployeesPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/employees/import"
            element={
              <ProtectedRoute permission="write">
                <ImportEmployeesPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/employees/:id"
            element={
              <ProtectedRoute>
                <EmployeeDetailPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/positions"
            element={
              <ProtectedRoute>
                <PositionsPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/deductions"
            element={
              <ProtectedRoute>
                <DeductionsPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/tax-rules"
            element={
              <ProtectedRoute>
                <TaxRulesPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/leave"
            element={
              <ProtectedRoute>
                <LeavePage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/attendance"
            element={
              <ProtectedRoute>
                <AttendancePage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/payroll-runs"
            element={
              <ProtectedRoute>
                <PayrollRunsPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/payroll-runs/:id"
            element={
              <ProtectedRoute>
                <PayrollRunDetailPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/audit-log"
            element={
              <ProtectedRoute permission="viewAuditLog">
                <AuditLogPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/users"
            element={
              <ProtectedRoute permission="manageUsers">
                <UsersPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/companies"
            element={
              <ProtectedRoute>
                <CompaniesPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/account"
            element={
              <ProtectedRoute allowTempPassword>
                <AccountPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/security"
            element={
              <ProtectedRoute>
                <SecurityPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/notifications"
            element={
              <ProtectedRoute>
                <NotificationsPage />
              </ProtectedRoute>
            }
          />

          <Route path="/portal/notifications" element={<PortalRoute><NotificationsPage /></PortalRoute>} />
          <Route path="/portal" element={<PortalRoute><PortalOverviewPage /></PortalRoute>} />
          <Route path="/portal/payslips" element={<PortalRoute><PortalPayslipsPage /></PortalRoute>} />
          <Route path="/portal/leave" element={<PortalRoute><PortalLeavePage /></PortalRoute>} />
          <Route path="/portal/attendance" element={<PortalRoute><PortalAttendancePage /></PortalRoute>} />
          <Route path="/portal/profile" element={<PortalRoute><PortalProfilePage /></PortalRoute>} />
          <Route path="/portal/change-password" element={<PortalRoute passwordPage><PortalPasswordPage /></PortalRoute>} />

          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
    </>
  );
}

function App() {
  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem storageKey="payrollpro-theme" disableTransitionOnChange>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <Sonner />
          <RateLimitNotice />

          <BrowserRouter>
            <AuthProvider>
              <AppRoutes />
            </AuthProvider>
          </BrowserRouter>
        </TooltipProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}

export default App;