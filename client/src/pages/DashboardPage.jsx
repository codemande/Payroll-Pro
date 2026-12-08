import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import api from "../services/api";
import { useAuth } from "../hooks/useAuth";

import { Card, CardContent, CardHeader, CardTitle } from "../components/ui/card";
import { Button } from "../components/ui/button";
import { LoadingState } from "../components/ui/spinner";
import EmptyState from "../components/EmptyState";
import PageHeader from "../components/PageHeader";
import LeaveDashboardCard from "../components/leave/LeaveDashboardCard";
import DashboardChartsSection from "../components/charts/DashboardChartsSection";
import { money } from "../lib/chartFormat";
import { Users, Briefcase, DollarSign, TrendingUp, AlertCircle, UserPlus } from "lucide-react";

import "../styles/dashboard.css";


export default function DashboardPage() {
  const { isReadOnly } = useAuth();

  const employeesQuery = useQuery({
    queryKey: ["employees", "active"], // filtered below, so it must not share the unfiltered ["employees"] cache entry
    queryFn: async () => {
      const res = await api.get("/employees");
      return res.data.filter(e => e.isActive !== false);
    },
  });

  const positionsQuery = useQuery({
    queryKey: ["positions"],
    queryFn: async () => {
      const res = await api.get("/positions");
      return res.data;
    },
  });

  // Totals come from the server so the 13-month rule and rounding live in one place
  const summaryQuery = useQuery({
    queryKey: ["payroll-summary"],
    queryFn: async () => {
      const res = await api.get("/payroll");
      return res.data;
    },
  });

  const employees = employeesQuery.data ?? [];
  const positions = positionsQuery.data ?? [];
  const summary = summaryQuery.data;

  const isLoading = employeesQuery.isLoading || positionsQuery.isLoading || summaryQuery.isLoading;
  const isError = employeesQuery.isError || positionsQuery.isError || summaryQuery.isError;

  const months = summary?.monthsPerYear ?? 13;
  const totalMonthly = summary?.totals.gross ?? 0;
  const totalYearly = summary?.totals.yearlyGross ?? 0;
  const totalTax = summary?.totals.tax ?? 0;
  const totalYearlyTax = summary?.totals.yearlyTax ?? 0;
  const totalEmployer = summary?.totals.employer ?? 0;
  const rulesName = summary?.rules?.name ?? null;

  const positionCounts = {};

  employees.forEach((emp) => {
    const pos = emp.position;
    const key = pos ? pos.title : "Unassigned";

    if (!positionCounts[key]) {
      positionCounts[key] = {
        title: key,
        department: pos?.department || "—",
        count: 0,
      };
    }

    positionCounts[key].count++;
  });

  const stats = [
    { label: "Total Employees", value: employees.length, icon: Users, tone: "accent" },
    { label: "Positions", value: positions.length, icon: Briefcase, tone: "success" },
    { label: "Monthly Payroll", value: money(totalMonthly), icon: DollarSign, tone: "accent" },
    { label: `Yearly Payroll (${months}mo)`, value: money(totalYearly), icon: TrendingUp, tone: "success" },
  ];

  const header = <PageHeader title="Dashboard" subtitle="Payroll overview and workforce summary" />;

  if (isLoading) {
    return (
      <div>
        {header}
        <LoadingState label="Loading dashboard..." />
      </div>
    );
  }

  if (isError) {
    return (
      <div>
        {header}
        <EmptyState
          icon={AlertCircle}
          title="Could not load the dashboard"
          description="Something went wrong while fetching your data. Check your connection and try again."
          action={
            <Button
              variant="outline"
              onClick={() => {
                employeesQuery.refetch();
                positionsQuery.refetch();
                summaryQuery.refetch();
              }}
            >
              Try again
            </Button>
          }
        />
      </div>
    );
  }

  const roles = Object.values(positionCounts);

  return (
    <div>
      {header}

      <div className="stat-grid">
        {stats.map((stat) => (
          <Card key={stat.label} className="stat-card">
            <CardContent className="stat-content">
              <div className={`stat-icon-box tone-${stat.tone}`}>
                <stat.icon size={22} />
              </div>
              <div className="stat-text">
                <p className="stat-label">{stat.label}</p>
                <p className="stat-value">{stat.value}</p>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <LeaveDashboardCard attendanceDeduction={summary?.totals.attendanceDeduction ?? 0} />

      <DashboardChartsSection />

      {/* Role breakdown */}
      <Card className="section-gap">
        <CardHeader>
          <CardTitle>Employee Roles & Headcount</CardTitle>
        </CardHeader>
        <CardContent>
          {roles.length === 0 ? (
            <EmptyState
              compact
              icon={Users}
              title="No employees yet"
              description={
                isReadOnly
                  ? "Once employees are added, the headcount per role shows up here."
                  : "Add your first employee to see the headcount per role."
              }
              action={
                !isReadOnly && (
                  <Button asChild variant="accent" size="sm">
                    <Link to="/employees">
                      <UserPlus size={16} /> Add employees
                    </Link>
                  </Button>
                )
              }
            />
          ) : (
            <div className="list-stack">
              {roles.map((pos) => (
                <div key={pos.title} className="list-row">
                  <div>
                    <p className="cell-main">{pos.title}</p>
                    <p className="cell-sub">{pos.department}</p>
                  </div>
                  <span className="badge badge-accent badge-lg">
                    {pos.count} {pos.count === 1 ? "employee" : "employees"}
                  </span>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Monthly tax summary */}
      <Card className="section-gap">
        <CardHeader>
          <CardTitle>Tax Summary</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="tax-grid">
            <div className="tax-box">
              <p className="tax-label">Monthly Tax Obligations</p>
              <p className="tax-value">{money(totalTax, 2)}</p>
            </div>
            <div className="tax-box">
              <p className="tax-label">Yearly Tax Obligations ({months}mo)</p>
              <p className="tax-value">{money(totalYearlyTax, 2)}</p>
            </div>
            {totalEmployer > 0 && (
              <div className="tax-box">
                <p className="tax-label">Employer Contributions (monthly)</p>
                <p className="tax-value">{money(totalEmployer, 2)}</p>
              </div>
            )}
          </div>
          <p className="form-hint">
            {rulesName ? `Tax rules in effect: ${rulesName}. Statutory deductions are included in the deductions totals.` : "No tax rules set up: each employee's own tax rate is used."}{" "}
            <Link to="/tax-rules">Tax rules</Link>
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
