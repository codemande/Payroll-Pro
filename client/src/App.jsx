import { ThemeProvider } from "next-themes";
import { Toaster as Sonner } from "./components/ui/sonner";
import { LoadingState } from "./components/ui/spinner";
import { TooltipProvider } from "./components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { useAuth } from "./hooks/useAuth.js";
import { AuthProvider } from "./contexts/AuthProvider.jsx";
import { Button } from "./components/ui/button";

import AppLayout from "./components/AppLayout";
import LoginPage from "./pages/LoginPage";
import RegisterPage from "./pages/RegisterPage";
import DashboardPage from "./pages/DashboardPage";
import EmployeesPage from "./pages/EmployeesPage";
import EmployeeDetailPage from "./pages/EmployeeDetailPage";
import PositionsPage from "./pages/PositionsPage";
import DeductionsPage from "./pages/DeductionsPage";
import LeavePage from "./pages/LeavePage";
import AttendancePage from "./pages/AttendancePage";
import PayrollRunsPage from "./pages/PayrollRunsPage";
import PayrollRunDetailPage from "./pages/PayrollRunDetailPage";
import NotFound from "./pages/NotFound";
import "./styles/app.css";

const queryClient = new QueryClient();

function ProtectedRoute({ children }) {
  const { user, isAdmin, isReadOnly, loading, signOut } = useAuth();

  if (loading) return <LoadingState page label="Loading PayrollPro..." />;

  if (!user) return <Navigate to="/login" replace />;

  if (!isAdmin && !isReadOnly)
    return (
      <div className="access-denied">
        <h2>Access Denied</h2>
        <p>You need admin privileges to access this system.</p>
        <Button variant="outline" onClick={signOut}>Sign Out</Button>
      </div>
    );

  return <AppLayout>{children}</AppLayout>;
}

function AppRoutes() {
  const { user, loading } = useAuth();

  if (loading) return <LoadingState page label="Loading PayrollPro..." />;

  return (
    <Routes>
      <Route
        path="/login"
        element={user ? <Navigate to="/" replace /> : <LoginPage />}
      />

      <Route
        path="/register"
        element={user ? <Navigate to="/" replace /> : <RegisterPage />}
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