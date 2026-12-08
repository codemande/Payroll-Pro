import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { CalendarDays, CheckCircle2, Sun } from "lucide-react";
import api from "../../services/api";
import { Button } from "../ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";
import { LoadingState } from "../ui/spinner";
import EmptyState from "../EmptyState";
import { fmtRange } from "../../lib/leave";
import { money } from "../../lib/chartFormat";
import "../../styles/leave.css";

// Dashboard card: leave requests waiting for a decision, who is away today, and what absences cost this month.
export default function LeaveDashboardCard({ attendanceDeduction = 0 }) {
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["leave-summary"],
    queryFn: async () => (await api.get("/leave/summary")).data,
  });

  const name = (r) => (r.employee ? `${r.employee.firstName} ${r.employee.lastName}` : "Former employee");

  return (
    <Card className="section-gap">
      <CardHeader>
        <CardTitle>Leave &amp; Attendance</CardTitle>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <LoadingState label="Loading leave..." />
        ) : isError ? (
          <EmptyState compact icon={CalendarDays} title="Could not load leave" description="Something went wrong while fetching leave requests." action={<Button variant="outline" size="sm" onClick={() => refetch()}>Try again</Button>} />
        ) : (
          <>
            <div className="leave-card-grid">
              <div>
                <p className="leave-card-title">
                  <span>Waiting for approval</span>
                  {data.pendingCount > 0 && <span className="badge badge-accent badge-lg">{data.pendingCount}</span>}
                </p>
                {data.pending.length === 0 ? (
                  <EmptyState compact icon={CheckCircle2} title="Nothing waiting" description="All leave requests have been decided." />
                ) : (
                  <div className="list-stack">
                    {data.pending.map((r) => (
                      <div key={r.id} className="list-row">
                        <div>
                          <p className="cell-main">{name(r)}</p>
                          <p className="cell-sub">{r.leaveType?.name} · {fmtRange(r.startDate, r.endDate)}</p>
                        </div>
                        <span className="badge">{r.days} {r.days === 1 ? "day" : "days"}</span>
                      </div>
                    ))}
                    <Button asChild variant="outline" size="sm">
                      <Link to="/leave?status=pending">{data.pendingCount > data.pending.length ? `See all ${data.pendingCount} requests` : "Review requests"}</Link>
                    </Button>
                  </div>
                )}
              </div>

              <div>
                <p className="leave-card-title">
                  <span>On leave today</span>
                  {data.onLeaveToday.length > 0 && <span className="badge badge-lg">{data.onLeaveToday.length}</span>}
                </p>
                {data.onLeaveToday.length === 0 ? (
                  <EmptyState compact icon={Sun} title="Everyone is in" description="Nobody is on approved leave today." />
                ) : (
                  <div className="list-stack">
                    {data.onLeaveToday.map((r) => (
                      <div key={r.id} className="list-row">
                        <div>
                          <p className="cell-main">{name(r)}</p>
                          <p className="cell-sub">{r.leaveType?.name} · back after {fmtRange(r.endDate, r.endDate)}</p>
                        </div>
                        {r.leaveType && !r.leaveType.isPaid && <span className="badge badge-danger">Unpaid</span>}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <p className="leave-card-note">
              {attendanceDeduction > 0
                ? `Unpaid leave and absences reduce this month's payroll by ${money(attendanceDeduction, 2)}.`
                : "No unpaid leave or absences are reducing this month's payroll."}{" "}
              <Link to="/attendance" className="run-link">Open the attendance register</Link>
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
