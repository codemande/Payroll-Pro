// Browser tab / screen reader title for each route. Pure function so it can be unit tested.
export const APP_NAME = "PayrollPro";

// Most specific first. Patterns are matched against the URL path only.
const TITLES = [
  [/^\/login\/?$/, "Sign in"],
  [/^\/register\/?$/, "Create account"],
  [/^\/$/, "Dashboard"],
  [/^\/employees\/import\/?$/, "Import employees"],
  [/^\/employees\/[^/]+\/?$/, "Employee"],
  [/^\/employees\/?$/, "Employees"],
  [/^\/positions\/?$/, "Positions"],
  [/^\/deductions\/?$/, "Deductions"],
  [/^\/tax-rules\/?$/, "Tax rules"],
  [/^\/leave\/?$/, "Leave"],
  [/^\/attendance\/?$/, "Attendance"],
  [/^\/payroll-runs\/[^/]+\/?$/, "Payroll run"],
  [/^\/payroll-runs\/?$/, "Payroll runs"],
  [/^\/audit-log\/?$/, "Audit log"],
  [/^\/users\/?$/, "Users"],
  [/^\/notifications\/?$/, "Notifications"],
  [/^\/account\/?$/, "My account"],
  [/^\/security\/?$/, "Security"],
  [/^\/portal\/?$/, "Employee portal"],
  [/^\/portal\/payslips\/?$/, "My payslips"],
  [/^\/portal\/leave\/?$/, "My leave"],
  [/^\/portal\/attendance\/?$/, "My attendance"],
  [/^\/portal\/profile\/?$/, "My profile"],
  [/^\/portal\/notifications\/?$/, "Notifications"],
  [/^\/portal\/change-password\/?$/, "Choose a new password"],
];

export function pageTitleFor(pathname) {
  const hit = TITLES.find(([re]) => re.test(pathname));
  const name = hit ? hit[1] : "Page not found";
  return `${name} | ${APP_NAME}`;
}
