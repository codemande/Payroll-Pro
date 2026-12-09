// What each role may do, for the browser. This mirrors server/src/utils/permissions.js, and GET /api/auth/me also
// sends the server's own answer as user.permissions (which wins). Hiding a control here is a courtesy: the server
// refuses the request anyway.

export const STAFF_ROLES = ["admin", "hr", "viewer"];

export const ROLE_LABELS = { admin: "Administrator", hr: "HR", viewer: "Viewer", employee: "Employee" };
export const roleLabel = (role) => ROLE_LABELS[role] ?? "User";

// Roles an administrator can give on the Users page, with a plain description for the invite form.
export const ROLE_OPTIONS = [
  { value: "hr", label: "HR", summary: "Day-to-day work: employees, positions, deductions, leave, attendance and draft payroll runs. Can read tax rules but not change them, and cannot lock runs, see the audit log or manage users." },
  { value: "admin", label: "Administrator", summary: "Everything, including tax rules, the audit log, locking payroll runs and managing users." },
  { value: "viewer", label: "Viewer", summary: "Read-only. Can browse everything but every change is refused." },
];

const FLAGS = {
  view: ["admin", "hr", "viewer"],
  write: ["admin", "hr"],
  editTaxRules: ["admin"],
  lockPayroll: ["admin"],
  viewAuditLog: ["admin", "viewer"],
  manageUsers: ["admin"],
  emailPayslips: ["admin", "hr"],
};

// Own properties only, so a made-up permission such as "constructor" can never come out as allowed.
export const can = (user, permission) =>
  user?.permissions
    ? Object.hasOwn(user.permissions, permission) && Boolean(user.permissions[permission])
    : Object.hasOwn(FLAGS, permission) && FLAGS[permission].includes(user?.role);

export const isStaff = (user) => STAFF_ROLES.includes(user?.role);

// Staff who still use a temporary password may only open the account page until they replace it.
export const mustChangeStaffPassword = (user) => isStaff(user) && Boolean(user?.mustChangePassword);

// Menu entries a user may see (each entry can name the permission it needs).
export const visibleNav = (items, user) => items.filter((item) => !item.permission || can(user, item.permission));

// Status shown for a user on the Users page.
export const userStatus = (u) =>
  !u.isActive
    ? { label: "Deactivated", tone: "badge-danger" }
    : u.mustChangePassword
      ? { label: "Invited", tone: "badge-accent" }
      : { label: "Active", tone: "badge-success" };

// What an administrator may do to a row on the Users page (the server enforces the same rules).
export const userRowActions = (u) => {
  if (u.isDemo) return { reason: "The public demo account cannot be changed.", role: false, status: false, reset: false, twoFactor: false };
  if (u.isSelf) return { reason: "You cannot change your own role or deactivate yourself. Ask another administrator.", role: false, status: false, reset: false, twoFactor: false };
  return { reason: null, role: true, status: true, reset: true, twoFactor: Boolean(u.twoFactorEnabled) };
};

// Client-side checks that mirror the server's invite validation. "" means fine.
export const validateInvite = ({ fullName = "", email = "", role = "" } = {}) => {
  if (!fullName.trim()) return "Enter the person's full name";
  if (fullName.trim().length > 100) return "Full name must be at most 100 characters";
  if (!email.trim()) return "Enter an email address";
  if (email.trim().length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return "Enter a valid email address";
  if (!ROLE_OPTIONS.some((r) => r.value === role)) return "Choose a role";
  return "";
};
