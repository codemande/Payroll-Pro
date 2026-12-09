// Who may do what. This file is the single place that says what each role can do:
//   - the middleware (middleware/access.js) enforces it on every request,
//   - GET /api/auth/me sends `permissions` to the browser so it can hide or disable the right buttons,
//   - the README table and the tests are written from it.
// The browser never decides anything on its own: hiding a button is a courtesy, the server answers 403 regardless.

export const STAFF_ROLES = ["admin", "hr", "viewer"]; // logins for the admin app (employees use the portal)
export const ASSIGNABLE_ROLES = STAFF_ROLES; // roles an administrator can give on the Users page

export const ROLE_INFO = {
  admin: {
    label: "Administrator",
    summary: "Everything: tax rules, audit log, users and locking payroll runs, plus all day-to-day work.",
  },
  hr: {
    label: "HR",
    summary: "Day-to-day work: employees, positions, deductions, leave, attendance and draft payroll runs. Can read tax rules, but cannot change them, lock runs, open the audit log or manage users.",
  },
  viewer: {
    label: "Viewer",
    summary: "Read-only. Can browse everything (including tax rules and the audit log) but every change is refused. This is the role of the public demo.",
  },
};

const FLAGS = {
  // browse employees, positions, deductions, leave, attendance, payroll runs, tax rules (read) and the dashboard
  view: ["admin", "hr", "viewer"],
  // create, edit and delete employees, positions, deductions, leave, attendance, portal logins and draft payroll runs
  write: ["admin", "hr"],
  // create, edit, turn on/off and delete tax rule sets
  editTaxRules: ["admin"],
  // lock a payroll run (permanent)
  lockPayroll: ["admin"],
  // the Audit Log page and each employee's History tab
  viewAuditLog: ["admin", "viewer"],
  // the Users page: invite, change role, deactivate, reset passwords
  manageUsers: ["admin"],
  // "Email payslips" on a locked payroll run, and retrying failed emails (needs Brevo set up, or the demo sender)
  emailPayslips: ["admin", "hr"],
};

export const can = (role, permission) => Object.hasOwn(FLAGS, permission) && FLAGS[permission].includes(role);

export const permissionsFor = (role) => Object.fromEntries(Object.keys(FLAGS).map((p) => [p, can(role, p)]));
