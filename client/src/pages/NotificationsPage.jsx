import { useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { AlertCircle, Bell, BellOff, CheckCheck } from "lucide-react";
import { useAuth } from "../hooks/useAuth";
import { Button } from "../components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "../components/ui/card";
import { LoadingState } from "../components/ui/spinner";
import EmptyState from "../components/EmptyState";
import PageHeader from "../components/PageHeader";
import { getErrorMessage } from "../lib/errors";
import { safeLink, timeAgo } from "../lib/notifications";
import { useMarkAllRead, useMarkRead, useNotificationList, usePreferences, useUpdatePreferences } from "../hooks/useNotifications";
import "../styles/notifications.css";

function Preferences({ isEmployee, readOnly }) {
  const { data, isLoading, isError } = usePreferences();
  const update = useUpdatePreferences();
  // The switch flips at once (this state is updated inside the click), and goes back if the server refuses
  const [pending, setPending] = useState({});
  if (isLoading) return null;
  if (isError || !data) return null;
  const change = (key) => (e) => {
    const value = e.target.checked;
    setPending((p) => ({ ...p, [key]: value }));
    const done = () => setPending((p) => Object.fromEntries(Object.entries(p).filter(([k]) => k !== key)));
    update.mutate({ [key]: value }, { onError: (err) => { done(); toast.error(getErrorMessage(err, "Could not save the setting")); }, onSuccess: done });
  };
  const rows = [{ key: "emailNotifications", label: "Email me about new notifications", hint: "Leave requests, decisions and locked payroll runs." }];
  if (isEmployee) rows.push({ key: "emailPayslips", label: "Email me my payslip each month", hint: "A PDF is attached when your employer sends payslips by email." });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Email settings</CardTitle>
        <CardDescription>The bell always shows everything. These switches only control email.</CardDescription>
      </CardHeader>
      <CardContent>
        {data.available === false && <p className="form-hint">Notification settings need a database update (migration 011), so they cannot be saved yet.</p>}
        <ul className="pref-list">
          {rows.map((r) => (
            <li key={r.key} className="pref-row">
              <input id={`pref-${r.key}`} type="checkbox" checked={(pending[r.key] ?? data[r.key]) !== false} onChange={change(r.key)} disabled={readOnly || data.available === false} />
              <label htmlFor={`pref-${r.key}`}>
                {r.label}
                <span className="form-hint pref-hint">{r.hint}</span>
              </label>
            </li>
          ))}
        </ul>
        {readOnly && <p className="form-hint">This is a read-only demo login, so settings cannot be changed.</p>}
      </CardContent>
    </Card>
  );
}

export default function NotificationsPage() {
  const { isReadOnly, isDemoEmployee, isEmployee } = useAuth();
  const readOnly = isReadOnly || isDemoEmployee;
  const [page, setPage] = useState(1);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const { data, isLoading, isError, error, refetch } = useNotificationList({ page, unreadOnly });
  const markRead = useMarkRead();
  const markAll = useMarkAllRead();

  const onError = (err) => toast.error(getErrorMessage(err, "Could not update notifications"));
  const open = (n) => {
    if (!n.readAt && !readOnly) markRead.mutate(n.id, { onError });
  };

  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <div>
      <PageHeader title="Notifications" subtitle={data?.unread ? `${data.unread} unread` : "You are all caught up"}>
        <Button variant="outline" size="sm" onClick={() => { setUnreadOnly((v) => !v); setPage(1); }} aria-pressed={unreadOnly}>
          {unreadOnly ? "Show all" : "Unread only"}
        </Button>
        {!readOnly && (
          <Button variant="outline" size="sm" onClick={() => markAll.mutate(undefined, { onError })} loading={markAll.isPending} disabled={!data?.unread}>
            {!markAll.isPending && <CheckCheck size={14} />} Mark all as read
          </Button>
        )}
      </PageHeader>

      {isLoading ? (
        <LoadingState label="Loading notifications..." />
      ) : isError ? (
        <EmptyState
          icon={AlertCircle}
          title="Could not load notifications"
          description={getErrorMessage(error, "Something went wrong.")}
          action={<Button variant="outline" onClick={() => refetch()}>Try again</Button>}
        />
      ) : data.available === false ? (
        <EmptyState icon={BellOff} title="Notifications are not set up yet" description="The database needs migration 011_notifications_email.sql. Ask an administrator." />
      ) : data.items.length === 0 ? (
        <EmptyState icon={Bell} title={unreadOnly ? "Nothing unread" : "No notifications yet"} description="Leave requests, approvals, locked payroll runs and new payslips show up here." />
      ) : (
        <>
          <ul className="notification-list" aria-label="Notifications">
            {data.items.map((n) => {
              const link = safeLink(n.link);
              return (
                <li key={n.id} className={`notification-item${n.readAt ? "" : " unread"}`}>
                  <div className="notification-main">
                    <p className="notification-title">
                      {!n.readAt && <span className="sr-only">Unread: </span>}
                      {n.title}
                    </p>
                    {n.body && <p className="notification-body">{n.body}</p>}
                    <p className="notification-meta">
                      <time dateTime={n.createdAt}>{timeAgo(n.createdAt)}</time>
                    </p>
                  </div>
                  <div className="notification-actions">
                    {link && (
                      <Link to={link} className="notification-link" onClick={() => open(n)}>
                        View<span className="sr-only">: {n.title}</span>
                      </Link>
                    )}
                    {!n.readAt && !readOnly && (
                      <Button variant="ghost" size="sm" onClick={() => open(n)} disabled={markRead.isPending}>
                        Mark read<span className="sr-only">: {n.title}</span>
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          {pages > 1 && (
            <nav className="notification-pager" aria-label="Pagination">
              <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
              <span aria-live="polite">Page {page} of {pages}</span>
              <Button variant="outline" size="sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</Button>
            </nav>
          )}
        </>
      )}

      <Preferences isEmployee={isEmployee} readOnly={readOnly} />
    </div>
  );
}
