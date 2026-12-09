import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { AlertCircle, ChevronLeft, ChevronRight, ClipboardCheck, Lock, Info, CheckCheck, Search, SearchX, X } from "lucide-react";
import api from "../services/api";
import { useAuth } from "../hooks/useAuth";
import { useRefreshLeaveData } from "../hooks/useRefreshLeaveData";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { LoadingState } from "../components/ui/spinner";
import EmptyState from "../components/EmptyState";
import PageHeader from "../components/PageHeader";
import { getErrorMessage } from "../lib/errors";
import { monthLong } from "../lib/chartFormat";
import { cellStatus, currentMonth, fmtDate, payImpactText, shiftMonth, today as todayOf, WEEKDAY_SHORT } from "../lib/leave";
import "../styles/leave.css";
import "../styles/lists.css";

const key = (employeeId, date) => `${employeeId}|${date}`;
const MARKS = ["present", "late", "absent"];

// Sends the selection to the server. Cells are grouped by the days they share, so a normal rectangular
// selection (a few people x a few days) is one request.
const groupSelection = (selected) => {
  const byEmployee = new Map();
  for (const k of selected) {
    const [employeeId, date] = k.split("|");
    (byEmployee.get(employeeId) ?? byEmployee.set(employeeId, []).get(employeeId)).push(date);
  }
  const groups = new Map();
  for (const [employeeId, dates] of byEmployee) {
    const sig = dates.sort().join(",");
    (groups.get(sig) ?? groups.set(sig, { dates, employeeIds: [] }).get(sig)).employeeIds.push(employeeId);
  }
  return [...groups.values()];
};

const describe = (status, totals) => {
  const what = status === "clear" ? "Cleared" : `Marked ${status}`;
  const extra = [
    totals.leave && `${totals.leave} on leave`,
    totals.nonWorking && `${totals.nonWorking} non-working`,
    totals.notHired && `${totals.notHired} before hire`,
    totals.marked && `${totals.marked} already marked`,
  ].filter(Boolean);
  return `${what}: ${totals.saved} ${totals.saved === 1 ? "day" : "days"}${extra.length ? ` (skipped ${extra.join(", ")})` : ""}`;
};

export default function AttendancePage() {
  const { isReadOnly } = useAuth();
  const refresh = useRefreshLeaveData();
  const [month, setMonth] = useState(currentMonth());
  const [view, setView] = useState(() => (typeof window !== "undefined" && window.matchMedia?.("(max-width: 767px)").matches ? "day" : "month"));
  const [selected, setSelected] = useState(() => new Set());
  const [dayPick, setDayPick] = useState(todayOf());
  // Name / number search for the register. It filters what is shown (the register of one month is a single small
  // request, so there is no paging here) and lives in the URL like the other lists.
  const [params, setParams] = useSearchParams();
  const q = params.get("q") ?? "";
  const setQ = (value) => {
    setSelected(new Set()); // ticked days that are no longer visible must not be sent by accident
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      if (value.trim()) next.set("q", value);
      else next.delete("q");
      return next;
    }, { replace: true });
  };

  const { data, isLoading, isError, isFetching, refetch } = useQuery({
    queryKey: ["attendance", month],
    queryFn: async () => (await api.get("/attendance", { params: { month } })).data,
    placeholderData: (prev) => prev,
  });

  const today = todayOf();
  const locked = data?.locked;
  const canEdit = !isReadOnly && !locked;
  const allRows = data?.rows ?? [];
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const rows = words.length ? allRows.filter((r) => words.every((w) => `${r.name} ${r.employeeNumber}`.toLowerCase().includes(w))) : allRows;
  const days = data?.days ?? [];
  const markable = (d) => d.working && d.date <= today;

  const mark = useMutation({
    mutationFn: async ({ groups, status, onlyEmpty }) => {
      const totals = { saved: 0, nonWorking: 0, leave: 0, notHired: 0, marked: 0 };
      for (const g of groups) {
        const res = (await api.post("/attendance/mark", { employeeIds: g.employeeIds, dates: g.dates, status, ...(onlyEmpty ? { onlyEmpty: true } : {}) })).data;
        totals.saved += res.saved;
        for (const k of ["nonWorking", "leave", "notHired", "marked"]) totals[k] += res.skipped[k] || 0;
      }
      return { status, totals };
    },
    onSuccess: ({ status, totals }) => {
      refresh();
      setSelected(new Set());
      toast.success(describe(status, totals));
    },
    onError: (err) => {
      refresh();
      toast.error(getErrorMessage(err, "Failed to save attendance"));
    },
  });

  const changeMonth = (m) => {
    setMonth(m);
    setSelected(new Set());
    if (m !== currentMonth()) setDayPick(`${m}-01`);
    else setDayPick(todayOf());
  };

  const toggle = (keys) =>
    setSelected((prev) => {
      const next = new Set(prev);
      const allIn = keys.every((k) => next.has(k));
      keys.forEach((k) => (allIn ? next.delete(k) : next.add(k)));
      return next;
    });

  const cellSelectable = (row, d) => canEdit && markable(d) && row.cells[d.date]?.source !== "leave" && (!row.hireDate || row.hireDate.slice(0, 10) <= d.date);
  const rowKeys = (row) => days.filter((d) => cellSelectable(row, d)).map((d) => key(row.employeeId, d.date));
  const colKeys = (d) => rows.filter((r) => cellSelectable(r, d)).map((r) => key(r.employeeId, d.date));

  const send = (status) => mark.mutate({ groups: groupSelection([...selected]), status });
  const fillBlanks = () =>
    mark.mutate({
      groups: [{ employeeIds: allRows.map((r) => r.employeeId), dates: days.filter(markable).map((d) => d.date) }], // everyone, not just the people searched for
      status: "present",
      onlyEmpty: true,
    });
  const markOne = (employeeId, date, status) => mark.mutate({ groups: [{ employeeIds: [employeeId], dates: [date] }], status });

  const monthIsFuture = month > currentMonth();
  const dayInfo = days.find((d) => d.date === dayPick);

  const header = (
    <PageHeader title="Attendance" subtitle="Daily register. Absences and unpaid leave reduce that month's pay.">
      {!isReadOnly && (
        <Button variant="accent" onClick={fillBlanks} loading={mark.isPending && mark.variables?.onlyEmpty} disabled={!canEdit || monthIsFuture || allRows.length === 0 || mark.isPending}>
          {!(mark.isPending && mark.variables?.onlyEmpty) && <CheckCheck size={16} />} Fill blank days as present
        </Button>
      )}
    </PageHeader>
  );

  const controls = (
    <div className="att-bar">
      <div className="att-month">
        <Button variant="outline" size="icon" aria-label="Previous month" onClick={() => changeMonth(shiftMonth(month, -1))}><ChevronLeft size={16} /></Button>
        <Input type="month" aria-label="Month" value={month} onChange={(e) => e.target.value && changeMonth(e.target.value)} />
        <Button variant="outline" size="icon" aria-label="Next month" onClick={() => changeMonth(shiftMonth(month, 1))}><ChevronRight size={16} /></Button>
      </div>
      <div className="att-view" role="group" aria-label="View">
        <button type="button" aria-pressed={view === "month"} onClick={() => setView("month")}>Month grid</button>
        <button type="button" aria-pressed={view === "day"} onClick={() => setView("day")}>Day by day</button>
      </div>
      <div className="list-search att-search">
        <Search size={16} className="list-search-icon" aria-hidden="true" />
        <Input type="search" aria-label="Search employees in the register" placeholder="Search name or number..." value={q} maxLength={100} onChange={(e) => setQ(e.target.value)} className="list-search-input" />
        {q && (
          <button type="button" className="list-search-clear" aria-label="Clear search" onClick={() => setQ("")}>
            <X size={14} />
          </button>
        )}
      </div>
      {isFetching && !isLoading && <span className="loading-inline"><span className="spinner spinner-sm" aria-hidden="true" /> Updating...</span>}
    </div>
  );

  if (isLoading) return <div>{header}{controls}<LoadingState label="Loading attendance..." /></div>;

  if (isError) {
    return (
      <div>
        {header}
        {controls}
        <EmptyState icon={AlertCircle} title="Could not load attendance" description="Something went wrong while fetching your data." action={<Button variant="outline" onClick={() => refetch()}>Try again</Button>} />
      </div>
    );
  }

  return (
    <div>
      {header}
      {controls}

      {locked && (
        <div className="run-banner run-banner-locked" role="status">
          <Lock size={16} aria-hidden="true" />
          <span><strong>Payroll for {monthLong(month)} is locked.</strong> Its attendance can no longer be changed, and payslips never change.</span>
        </div>
      )}
      {!locked && isReadOnly && (
        <div className="run-banner run-banner-draft" role="status">
          <Info size={16} aria-hidden="true" />
          <span>Read-only demo: you can browse the register but not change it.</span>
        </div>
      )}

      {allRows.length > 0 && rows.length === 0 ? (
        <EmptyState
          icon={SearchX}
          title="No employees match your search"
          description={`Nobody in the register matches "${q.trim()}". Check the spelling or try a name or number.`}
          action={<Button variant="outline" onClick={() => setQ("")}>Clear search</Button>}
        />
      ) : allRows.length === 0 ? (
        <EmptyState
          icon={ClipboardCheck}
          title="No employees to track"
          description={isReadOnly ? "Active employees appear in the register here." : "Add employees first. Everyone active in this month shows up in the register."}
        />
      ) : (
        <>
          <div className="att-legend" aria-label="Legend">
            <span><span className="att-key cell-present">P</span> Present</span>
            <span><span className="att-key cell-late">L</span> Late (still paid)</span>
            <span><span className="att-key cell-absent">A</span> Absent (unpaid)</span>
            <span><span className="att-key cell-leave">V</span> Paid leave</span>
            <span><span className="att-key cell-leave cell-leave-unpaid">V</span> Unpaid leave (reduces pay)</span>
            <span>Blank = not recorded (no pay effect). {data.workingDays} working days this month.</span>
          </div>

          {canEdit && selected.size > 0 && view === "month" && (
            <div className="att-selection" role="region" aria-label="Selected days">
              <strong>{selected.size} {selected.size === 1 ? "day" : "days"} selected</strong>
              {MARKS.map((s) => (
                <Button key={s} variant="outline" size="sm" onClick={() => send(s)} disabled={mark.isPending}>{cellStatus[s].label}</Button>
              ))}
              <Button variant="outline" size="sm" onClick={() => send("clear")} disabled={mark.isPending}>Clear</Button>
              <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())} disabled={mark.isPending}>Deselect</Button>
            </div>
          )}

          {view === "month" ? (
            <>
              {canEdit && selected.size === 0 && (
                <p className="form-hint" style={{ marginBottom: "0.75rem" }}>
                  Tap days to select them, or tap a name or a date to select a whole row or column, then choose a status.
                </p>
              )}
              <div className="register-wrap">
                <table className="register">
                  <thead>
                    <tr>
                      <th className="col-name">Employee</th>
                      {days.map((d) => {
                        const keys = colKeys(d);
                        const Head = canEdit && keys.length ? "button" : "div";
                        return (
                          <th key={d.date} className={d.working ? "" : "reg-off"} title={d.holiday ? `${fmtDate(d.date)}: public holiday` : fmtDate(d.date)}>
                            <Head className="reg-head" {...(Head === "button" ? { type: "button", onClick: () => toggle(keys) } : {})}>
                              <small>{WEEKDAY_SHORT[d.weekday].slice(0, 2)}</small>{" "}
                              <span>{Number(d.date.slice(8))}</span>
                              {Head === "button" && <span className="sr-only">. Select {fmtDate(d.date)} for everyone</span>}
                            </Head>
                          </th>
                        );
                      })}
                      <th className="col-sum col-sum-first" title="Present">P</th>
                      <th className="col-sum" title="Late">L</th>
                      <th className="col-sum" title="Absent">A</th>
                      <th className="col-sum" title="Leave days">V</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => {
                      const keys = rowKeys(row);
                      const impact = payImpactText(row.summary);
                      const Name = canEdit && keys.length ? "button" : "div";
                      return (
                        <tr key={row.employeeId}>
                          <td className="col-name">
                            <Name className="reg-name" {...(Name === "button" ? { type: "button", onClick: () => toggle(keys) } : {})}>
                              <span className="cell-main">{row.name}</span>
                              <span className="cell-sub">#{row.employeeNumber}</span>
                              {impact && <span className="att-impact">{impact}</span>}
                              {Name === "button" && <span className="sr-only">. Select all days for {row.name}</span>}
                            </Name>
                          </td>
                          {days.map((d) => {
                            const cell = row.cells[d.date];
                            const k = key(row.employeeId, d.date);
                            if (!d.working) return <td key={d.date} className="reg-off" />;
                            const st = cell ? cellStatus[cell.status] : null;
                            const selectable = cellSelectable(row, d);
                            const label = cell
                              ? `${cell.status === "leave" ? `${cell.typeName || "Leave"}${cell.paid ? "" : " (unpaid)"}` : st.label}`
                              : "Not recorded";
                            return (
                              <td key={d.date}>
                                <button
                                  type="button"
                                  className={`cell-btn${cell ? ` cell-${cell.status}` : ""}${cell?.status === "leave" && !cell.paid ? " cell-leave-unpaid" : ""}`}
                                  disabled={!selectable}
                                  aria-pressed={selectable ? selected.has(k) : undefined}
                                  aria-label={`${row.name}, ${fmtDate(d.date)}: ${label}`}
                                  title={`${fmtDate(d.date)}: ${label}`}
                                  onClick={() => toggle([k])}
                                >
                                  {st?.letter ?? ""}
                                </button>
                              </td>
                            );
                          })}
                          <td className="col-sum col-sum-first">{row.summary.presentDays}</td>
                          <td className="col-sum">{row.summary.lateDays}</td>
                          <td className="col-sum">{row.summary.absentDays}</td>
                          <td className="col-sum">{row.summary.paidLeaveDays + row.summary.unpaidLeaveDays}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <div>
              <div className="toolbar">
                <Input
                  type="date"
                  aria-label="Day"
                  value={dayPick}
                  min={`${month}-01`}
                  max={`${month}-${String(new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate()).padStart(2, "0")}`}
                  onChange={(e) => e.target.value && setDayPick(e.target.value)}
                  style={{ maxWidth: "11rem" }}
                />
                <span className="form-hint">
                  {!dayInfo ? "Pick a day in this month." : !dayInfo.working ? `${fmtDate(dayPick)} is ${dayInfo.holiday ? "a public holiday" : "a weekend"}: nothing to record.` : dayPick > today ? "That day has not happened yet." : fmtDate(dayPick)}
                </span>
              </div>
              {dayInfo?.working && (
                <div className="day-list">
                  {rows.map((row) => {
                    const cell = row.cells[dayPick];
                    const hired = !row.hireDate || row.hireDate.slice(0, 10) <= dayPick;
                    const editable = canEdit && dayPick <= today && hired && cell?.source !== "leave";
                    return (
                      <div className="day-row" key={row.employeeId}>
                        <div>
                          <p className="cell-main">{row.name}</p>
                          <p className="cell-sub">#{row.employeeNumber}{!hired ? " · not hired yet" : ""}</p>
                        </div>
                        {cell?.source === "leave" ? (
                          <span className={`badge ${cell.paid ? "badge-accent" : "badge-danger"}`}>{cell.typeName || "Leave"}{cell.paid ? "" : " (unpaid)"}</span>
                        ) : (
                          <div className="day-choices" role="group" aria-label={`Attendance for ${row.name}`}>
                            {MARKS.map((s) => (
                              <Button
                                key={s}
                                variant="outline"
                                size="sm"
                                className={`day-choice is-${s}`}
                                aria-pressed={cell?.status === s}
                                disabled={!editable || mark.isPending}
                                onClick={() => markOne(row.employeeId, dayPick, cell?.status === s ? "clear" : s)}
                              >
                                {cellStatus[s].label}
                              </Button>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
