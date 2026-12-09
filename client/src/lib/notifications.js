// Small pure helpers for notifications and the payslip email panel (no React), so they can be unit tested.

// The bell shows at most "99+"; nothing at all for zero.
export const badgeText = (count) => {
  const n = Number(count);
  if (!Number.isFinite(n) || n <= 0) return "";
  return n > 99 ? "99+" : String(Math.floor(n));
};

// Screen reader name of the bell link
export const bellLabel = (count) => {
  const n = Number(count);
  if (!Number.isFinite(n) || n <= 0) return "Notifications, none unread";
  return `Notifications, ${badgeText(n)} unread`;
};

// Employees have their own area; everyone else uses the admin app.
export const notificationsPathFor = (user) => (user?.role === "employee" ? "/portal/notifications" : "/notifications");

// "just now", "5 min ago", "3 h ago", "2 days ago", then the date
export const timeAgo = (iso, now = Date.now()) => {
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return "";
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 45) return "just now";
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  if (s < 7 * 86400) {
    const d = Math.round(s / 86400);
    return `${d} day${d === 1 ? "" : "s"} ago`;
  }
  return new Date(t).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
};

// A link from a notification must stay inside the app: only paths that start with a single "/".
export const safeLink = (link) => (typeof link === "string" && /^\/(?!\/)/.test(link) ? link : null);

export const STATE_LABELS = {
  sent: "Sent",
  queued: "Queued",
  sending: "Sending",
  failed: "Failed",
  not_sent: "Not sent yet",
  no_email: "No email address",
  opted_out: "Opted out",
};
export const stateLabel = (state) => STATE_LABELS[state] ?? state;
export const stateBadgeClass = (state) =>
  state === "sent" ? "badge-success" : state === "failed" ? "badge-danger" : state === "queued" || state === "sending" ? "badge-accent" : "";

// Something is still going out: the panel keeps refreshing until this is false.
export const isSending = (summary) => Boolean(summary) && summary.queued + summary.sending > 0;

// One plain sentence for the panel header.
export const summaryText = (s) => {
  if (!s) return "";
  const parts = [];
  if (s.sent) parts.push(`${s.sent} sent`);
  if (s.queued + s.sending) parts.push(`${s.queued + s.sending} sending`);
  if (s.failed) parts.push(`${s.failed} failed`);
  if (s.notSent) parts.push(`${s.notSent} not sent yet`);
  if (s.noEmail) parts.push(`${s.noEmail} without an email address`);
  if (s.optedOut) parts.push(`${s.optedOut} opted out`);
  return parts.length ? `${s.total} payslips: ${parts.join(", ")}.` : `${s.total} payslips.`;
};

// How many a click of "Send" would queue (not yet sent or failed; with resend, the ones already sent too)
export const sendableCount = (s, resend = false) => (s ? s.notSent + s.failed + (resend ? s.sent : 0) : 0);
