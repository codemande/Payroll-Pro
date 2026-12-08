import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, ClipboardCheck } from "lucide-react";
import api from "../../services/api";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Card, CardContent } from "../../components/ui/card";
import { LoadingState } from "../../components/ui/spinner";
import EmptyState from "../../components/EmptyState";
import PageHeader from "../../components/PageHeader";
import { currentMonth, shiftMonth, fmtDate, WEEKDAY_SHORT } from "../../lib/leave";
import { attendanceBadge, monthTitle, payImpactDays } from "../../lib/portal";
import "../../styles/portal.css";

export default function PortalAttendancePage() {
  const [month, setMonth] = useState(currentMonth());
  const valid = /^\d{4}-(0[1-9]|1[0-2])$/.test(month);
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["me-attendance", month],
    queryFn: async () => (await api.get("/me/attendance", { params: { month } })).data,
    enabled: valid,
  });

  const rows = data ? data.days.filter((d) => d.working && (!data.hireDate || d.date >= data.hireDate.slice(0, 10))) : [];
  const s = data?.summary;
  const impact = payImpactDays(s);

  return (
    <div>
      <PageHeader title="My attendance" subtitle="Your days at work, as recorded by your employer. Approved leave shows automatically." />

      <div className="att-bar">
        <span className="att-month">
          <Button variant="outline" size="icon" aria-label="Previous month" onClick={() => valid && setMonth(shiftMonth(month, -1))}><ChevronLeft size={16} /></Button>
          <Input type="month" aria-label="Month" value={month} onChange={(e) => setMonth(e.target.value)} />
          <Button variant="outline" size="icon" aria-label="Next month" onClick={() => valid && setMonth(shiftMonth(month, 1))}><ChevronRight size={16} /></Button>
        </span>
        {month !== currentMonth() && <Button variant="ghost" size="sm" onClick={() => setMonth(currentMonth())}>This month</Button>}
      </div>

      {!valid ? (
        <EmptyState compact icon={ClipboardCheck} title="Choose a month" description="Pick a month to see your attendance." />
      ) : isLoading ? (
        <LoadingState label="Loading your attendance..." />
      ) : isError ? (
        <EmptyState icon={ClipboardCheck} title="Could not load your attendance" description="Something went wrong while fetching it." action={<Button variant="outline" onClick={() => refetch()}>Try again</Button>} />
      ) : (
        <>
          <div className="portal-stats">
            <Stat label="Present" value={s.presentDays} />
            <Stat label="Late" value={s.lateDays} />
            <Stat label="Absent" value={s.absentDays} tone={s.absentDays ? "danger" : undefined} />
            <Stat label="On leave" value={s.paidLeaveDays + s.unpaidLeaveDays} />
            <Stat label="Not recorded" value={Math.max(0, s.unmarkedDays)} />
          </div>
          <p className="form-hint portal-note">
            {monthTitle(month)} has {s.workingDays} working days.
            {impact > 0 && ` ${impact} ${impact === 1 ? "day" : "days"} (absence or unpaid leave) reduce${impact === 1 ? "s" : ""} pay for this month.`}
            {data.locked && " Payroll for this month is closed."}
          </p>

          {rows.length === 0 ? (
            <EmptyState icon={ClipboardCheck} title="No working days" description="There are no working days to show for this month." />
          ) : (
            <Card>
              <CardContent className="portal-days">
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th className="text-left">Day</th>
                        <th className="text-left">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((d) => {
                        const cell = data.cells[d.date];
                        const st = cell ? attendanceBadge[cell.status] : null;
                        return (
                          <tr key={d.date}>
                            <td className="cell-title">
                              <p className="cell-main">{WEEKDAY_SHORT[d.weekday]} {fmtDate(d.date)}</p>
                            </td>
                            <td data-label="Status">
                              {st ? (
                                <span className={`badge ${st.badge}`}>
                                  {st.label}
                                  {cell.status === "leave" && cell.typeName ? `: ${cell.typeName}` : ""}
                                </span>
                              ) : (
                                <span className="text-muted">Not recorded</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  );
}

function Stat({ label, value, tone }) {
  return (
    <div className="portal-stat surface">
      <p className="portal-stat-label">{label}</p>
      <p className={`portal-stat-value tabular${tone === "danger" ? " leave-low" : ""}`}>{value}</p>
    </div>
  );
}
