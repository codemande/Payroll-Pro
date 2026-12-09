// Every action the audit log can record, with a plain-English label and a group (used by the filters on the page).
// The client reads this list from GET /api/audit-log/meta, so adding an action here is enough to make it filterable.
export const AUDIT_ACTIONS = [
  { value: "auth.login", label: "Signed in", group: "Sign-in" },
  { value: "auth.login_failed", label: "Failed sign-in", group: "Sign-in" },
  { value: "auth.demo_login", label: "Demo sign-in", group: "Sign-in" },
  { value: "auth.password_change", label: "Changed own password", group: "Sign-in" },
  { value: "auth.2fa_enable", label: "Turned on two-factor", group: "Sign-in" },
  { value: "auth.2fa_disable", label: "Turned off two-factor", group: "Sign-in" },
  { value: "auth.2fa_failed", label: "Wrong two-factor code", group: "Sign-in" },
  { value: "auth.2fa_backup_used", label: "Signed in with a backup code", group: "Sign-in" },
  { value: "auth.2fa_backup_regenerate", label: "Made new backup codes", group: "Sign-in" },
  { value: "user.create", label: "Created a login", group: "Sign-in" },
  { value: "user.invite", label: "Invited a user", group: "Users" },
  { value: "user.role_change", label: "Changed a user's role", group: "Users" },
  { value: "user.deactivate", label: "Deactivated a user", group: "Users" },
  { value: "user.reactivate", label: "Reactivated a user", group: "Users" },
  { value: "user.reset_password", label: "Reset a user's password", group: "Users" },
  { value: "user.disable_2fa", label: "Turned off a user's two-factor", group: "Users" },

  { value: "company.create", label: "Created a company", group: "Company" },
  { value: "company.update", label: "Edited company settings", group: "Company" },
  { value: "company.rates", label: "Changed exchange rates", group: "Company" },

  { value: "employee.create", label: "Added employee", group: "Employees" },
  { value: "employee.update", label: "Edited employee", group: "Employees" },
  { value: "employee.deactivate", label: "Deactivated employee", group: "Employees" },
  { value: "employee.reactivate", label: "Reactivated employee", group: "Employees" },
  { value: "employee.delete", label: "Deleted employee", group: "Employees" },
  { value: "employee.import", label: "Imported employees from a file", group: "Employees" },

  { value: "salary.add", label: "Added salary change", group: "Salaries" },
  { value: "salary.update", label: "Edited salary change", group: "Salaries" },

  { value: "deduction.add", label: "Added employee deduction", group: "Deductions" },
  { value: "deduction_type.create", label: "Added deduction type", group: "Deductions" },
  { value: "deduction_type.update", label: "Edited deduction type", group: "Deductions" },
  { value: "deduction_type.delete", label: "Deleted deduction type", group: "Deductions" },

  { value: "position.create", label: "Added position", group: "Positions" },
  { value: "position.update", label: "Edited position", group: "Positions" },
  { value: "position.delete", label: "Deleted position", group: "Positions" },

  { value: "tax_rule.create", label: "Added tax rule set", group: "Tax rules" },
  { value: "tax_rule.update", label: "Edited tax rule set", group: "Tax rules" },
  { value: "tax_rule.delete", label: "Deleted tax rule set", group: "Tax rules" },

  { value: "leave_type.create", label: "Added leave type", group: "Leave" },
  { value: "leave_type.update", label: "Edited leave type", group: "Leave" },
  { value: "leave_type.delete", label: "Deleted leave type", group: "Leave" },
  { value: "leave_request.create", label: "Added leave request", group: "Leave" },
  { value: "leave_request.update", label: "Edited leave request", group: "Leave" },
  { value: "leave_request.approve", label: "Approved leave", group: "Leave" },
  { value: "leave_request.reject", label: "Rejected leave", group: "Leave" },
  { value: "leave_request.delete", label: "Deleted leave request", group: "Leave" },
  { value: "leave_request.cancel", label: "Cancelled own leave request", group: "Leave" },

  { value: "attendance.mark", label: "Marked attendance", group: "Attendance" },

  { value: "payroll_run.create", label: "Created payroll run", group: "Payroll runs" },
  { value: "payroll_run.recalculate", label: "Recalculated payroll run", group: "Payroll runs" },
  { value: "payroll_run.lock", label: "Locked payroll run", group: "Payroll runs" },
  { value: "payroll_run.delete", label: "Deleted draft payroll run", group: "Payroll runs" },

  { value: "email.payslips_send", label: "Emailed payslips", group: "Email" },
  { value: "email.retry", label: "Retried a failed email", group: "Email" },
  { value: "email.test", label: "Sent a test email", group: "Email" },
  { value: "notification.preferences", label: "Changed own email settings", group: "Email" },

  { value: "portal_account.create", label: "Created portal login", group: "Portal logins" },
  { value: "portal_account.reset_password", label: "Reset portal password", group: "Portal logins" },
  { value: "portal_account.disable", label: "Disabled portal login", group: "Portal logins" },
  { value: "portal_account.enable", label: "Re-enabled portal login", group: "Portal logins" },
  { value: "portal_account.delete", label: "Removed portal login", group: "Portal logins" },
];

export const AUDIT_ENTITY_TYPES = [
  { value: "user", label: "Login" },
  { value: "employee", label: "Employee" },
  { value: "salary", label: "Salary" },
  { value: "deduction", label: "Employee deduction" },
  { value: "deduction_type", label: "Deduction type" },
  { value: "position", label: "Position" },
  { value: "tax_rule", label: "Tax rule set" },
  { value: "leave_type", label: "Leave type" },
  { value: "leave_request", label: "Leave request" },
  { value: "attendance", label: "Attendance" },
  { value: "payroll_run", label: "Payroll run" },
  { value: "portal_account", label: "Portal login" },
  { value: "email", label: "Email" },
  { value: "company", label: "Company" },
];

export const ACTION_VALUES = AUDIT_ACTIONS.map((a) => a.value);
export const ENTITY_TYPE_VALUES = AUDIT_ENTITY_TYPES.map((t) => t.value);
