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

import AppLayout from "./components/AppLayout";
import LoginPage from "./pages/LoginPage";
import RegisterPage from "./pages/RegisterPage";
import DashboardPage from "./pages/DashboardPage";
import EmployeesPage from "./pages/EmployeesPage";
import EmployeeDetailPage from "./pages/EmployeeDetailPage";
import PositionsPage from "./pages/PositionsPage";
import DeductionsPage from "./pages/DeductionsPage";
import TaxRulesPage from "./pages/TaxRulesPage";
import LeavePage from "./pages/LeavePage";
import AttendancePage from "./pages/AttendancePage";
import PayrollRunsPage from "./pages/PayrollRunsPage";
import PayrollRunDetailPage from "./pages/PayrollRunDetailPage";
import AuditLogPage from "./pages/AuditLogPage";
import UsersPage from "./pages/UsersPage";
import AccountPage from "./pages/AccountPage";
import EmptyState from "./components/EmptyState";
import PortalLayout from "./components/portal/PortalLayout";
import PortalOverviewPage from "./pages/portal/PortalOverviewPage";
import PortalPayslipsPage from "./pages/portal/PortalPayslipsPage";
import PortalLeavePage from "./pages/portal/PortalLeavePage";
import PortalAttendancePage from "./pages/portal/PortalAttendancePage";
import PortalProfilePage from "./pages/portal/PortalProfilePage";
import PortalPasswordPage from "./pages/portal/PortalPasswordPage";
import NotFound from "./pages/NotFound";
import "./styles/app.css";

const queryClient = new QueryClient();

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

  return <AppLayout>{children}</AppLayout>;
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

  return <PortalLayout>{children}</PortalLayout>;
}

function AppRoutes() {
  const { user, loading } = useAuth();

  if (loading) return <LoadingState page label="Loading PayrollPro..." />;

  return (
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
        path="/account"
        element={
          <ProtectedRoute allowTempPassword>
            <AccountPage />
          </ProtectedRoute>
        }
      />

      <Route path="/portal" element={<PortalRoute><PortalOverviewPage /></PortalRoute>} />
      <Route path="/portal/payslips" element={<PortalRoute><PortalPayslipsPage /></PortalRoute>} />
      <Route path="/portal/leave" element={<PortalRoute><PortalLeavePage /></PortalRoute>} />
      <Route path="/portal/attendance" element={<PortalRoute><PortalAttendancePage /></PortalRoute>} />
      <Route path="/portal/profile" element={<PortalRoute><PortalProfilePage /></PortalRoute>} />
      <Route path="/portal/change-password" element={<PortalRoute passwordPage><PortalPasswordPage /></PortalRoute>} />

      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}

function App() {
  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem storageKey="payrollpro-theme" disableTransitionOnChange>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <Sonner />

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