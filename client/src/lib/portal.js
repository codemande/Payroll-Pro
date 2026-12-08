// Small pure helpers for the employee portal (no React), so they can be unit tested.

// Where a signed-in user belongs: employees in the portal, everyone else (admin, demo viewer) in the admin app.
export const homePathFor = (user) => (user?.role === "employee" ? "/portal" : "/");

export const PORTAL_NAV = [
  { label: "Overview", path: "/portal", icon: "home" },
  { label: "My payslips", path: "/portal/payslips", icon: "payslips" },
  { label: "My leave", path: "/portal/leave", icon: "leave" },
  { label: "My attendance", path: "/portal/attendance", icon: "attendance" },
  { label: "My profile", path: "/portal/profile", icon: "profile" },
];

// Mirrors the server (utils/schemas.js changePasswordSchema + meController.changePassword). "" means fine.
export const validateNewPassword = ({ currentPassword = "", newPassword = "", confirmPassword = "" }) => {
  if (!currentPassword) return "Enter your current password";
  if (!newPassword) return "Enter a new password";
  if (newPassword.length < 8) return "New password must be at least 8 characters";
  if (newPassword.length > 72) return "New password must be at most 72 characters";
  if (newPassword === currentPassword) return "Choose a new password that is different from the current one";
  if (newPassword !== confirmPassword) return "The new passwords do not match";
  return "";
};

// Mirrors the server's phone rule. Empty is allowed (it clears the number).
export const validatePhone = (phone) => {
  const v = String(phone ?? "").trim();
  if (v === "") return "";
  if (v.length > 30) return "Phone must be at most 30 characters";
  if (!/^\+?[\d\s().-]{7,30}$/.test(v) || v.replace(/\D/g, "").length < 7) return "Enter a valid phone number (digits, spaces and + - ( ) only)";
  return "";
};

export const monthTitle = (period) => {
  const [y, m] = String(period).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
};

// The "Annual Leave" style headline for the overview card: the first balance that has a limit, else the first one.
export const headlineBalance = (balances = []) => balances.find((b) => b.allowance !== null) ?? balances[0] ?? null;

// Requests the employee can still cancel
export const canCancel = (request) => request?.status === "pending";

// How a register day looks: label and badge class
export const attendanceBadge = {
  present: { label: "Present", badge: "badge-success" },
  late: { label: "Late", badge: "badge-accent" },
  absent: { label: "Absent", badge: "badge-danger" },
  leave: { label: "On leave", badge: "" },
};

// A payslip summary from the server -> what the PDF helper needs as `run` and `line` (the list gives a summary, the detail the full line)
export const runForPdf = (detail) => ({ period: detail.run.period, status: detail.run.status, lockedAt: detail.run.lockedAt });

// Sum of the days that cost pay in a month summary, for the one-line explanation under the register
export const payImpactDays = (summary) => (summary?.absentDays || 0) + (summary?.unpaidLeaveDays || 0);
