// The API description (OpenAPI 3.0), written by hand in one place on purpose: it is the contract the docs page at
// /api/docs shows, and docs.api.test.js fails when it drifts from the real Express routes (missing or extra routes,
// wrong access level, wrong sign-in requirement) or stops being valid OpenAPI.
//
// How to add or change an endpoint:
//   1. add or edit its entry under `paths` below, using the small helpers (op, body, listQuery, ...),
//   2. run `npm test` in server/. The test names exactly what is missing or out of date.
//
// Sort and filter names for list endpoints come straight from utils/listSpecs.js, so they cannot drift.
import {
  employeeSpec, positionSpec, deductionTypeSpec, leaveTypeSpec, leaveRequestSpec, leaveBalanceSpec,
  payrollRunSpec, payrollLineSpec, employeeDeductionSpec, salaryHistorySpec,
} from "../utils/listSpecs.js";
import { can } from "../utils/permissions.js";
import { TAX_METHODS, CONTRIBUTION_TYPES } from "../utils/taxRules.js";
import { MONEY_MAX } from "../utils/validators.js";
import { BULK_MAX_IDS } from "../utils/bulk.js";
import { IMPORT_MAX_ROWS } from "../utils/employeeImport.js";
import { ASSIGNABLE_ROLES } from "../utils/permissions.js";

// ---------------------------------------------------------------- small helpers

const ref = (name) => ({ $ref: `#/components/schemas/${name}` });
const resp = (name) => ({ $ref: `#/components/responses/${name}` });
const arrayOf = (items) => ({ type: "array", items });
const str = (extra = {}) => ({ type: "string", ...extra });
const uuid = (extra = {}) => ({ type: "string", format: "uuid", ...extra });
const date = (extra = {}) => ({ type: "string", format: "date", example: "2026-03-31", ...extra });
const dateTime = (extra = {}) => ({ type: "string", format: "date-time", ...extra });
const money = (extra = {}) => ({ type: "number", minimum: 0, maximum: MONEY_MAX, multipleOf: 0.01, ...extra });
const percent = (extra = {}) => ({ type: "number", minimum: 0, maximum: 100, multipleOf: 0.01, ...extra });
const nullable = (schema) => ({ ...schema, nullable: true });
const obj = (properties, required = [], extra = {}) => ({ type: "object", properties, ...(required.length ? { required } : {}), ...extra });
const freeform = (description) => ({ type: "object", additionalProperties: true, description });

// Who may call what. The guard names are the real middleware in middleware/access.js; the roles come from
// utils/permissions.js, so a change to the permission table shows up here and in the test.
export const GUARDS = {
  canView: { permission: "view", label: "any staff login (admin, HR, viewer)", forbidden: "ForbiddenView" },
  canWrite: { permission: "write", label: "admin or HR", forbidden: "ForbiddenWrite" },
  adminOnly: { permission: "editTaxRules", label: "admin only", forbidden: "ForbiddenAdmin" },
  adminArea: { permission: "manageUsers", label: "admin only (reads too)", forbidden: "ForbiddenAdminArea" },
  canAudit: { permission: "viewAuditLog", label: "admin or the read-only demo viewer", forbidden: "ForbiddenAudit" },
};
const STAFF = ["admin", "hr", "viewer"];
export const rolesFor = (guard) => (guard === "portal" ? ["employee"] : Object.keys(GUARDS).includes(guard) ? STAFF.filter((r) => can(r, GUARDS[guard].permission)) : []);

const ROLE_TEXT = {
  portal: "Employee portal accounts only (admins, HR and the demo viewer get 403 NOT_EMPLOYEE).",
  signedIn: "Any signed-in login.",
  staffSecurity: "Staff logins (admin, HR, viewer) other than the public demo account.",
  notifications: "Any working login: admin, HR, the demo viewer and employees. Everything is about the signed-in login's own notifications.",
  notificationsWrite: "Any working login, except the demo accounts (the demo viewer and the demo employee get 403 DEMO_READ_ONLY). Everything is about the signed-in login's own notifications.",
  none: "Public.",
};

const jsonBody = (schema, description, required = true) => ({ required, description, content: { "application/json": { schema } } });
const ok = (description, schema, status = "200") => ({ [status]: { description, content: { "application/json": { schema } } } });
const message = (description) => ok(description, ref("Message"));

// One operation. `guard` is canView / canWrite / adminOnly / adminArea / canAudit / portal / portalWrite / signedIn / none / staffSecurity.
const op = ({ tag, summary, description, guard, operationId, params = [], query = [], body, responses = {}, errors = [], optionalAuth = false, rateLimited = false }) => {
  const parameters = [...params, ...query];
  const secured = guard !== "none";
  const out = {
    tags: [tag],
    summary,
    ...(description ? { description } : {}),
    operationId,
    ...(secured ? { security: optionalAuth ? [{}, { cookieAuth: [] }] : [{ cookieAuth: [] }] } : { security: [] }),
    "x-guard": guard,
    "x-roles": GUARDS[guard] ? rolesFor(guard) : guard === "portal" || guard === "portalWrite" ? ["employee"] : guard === "staffSecurity" ? STAFF : guard === "notifications" || guard === "notificationsWrite" ? [...STAFF, "employee"] : guard === "signedIn" ? ["any"] : ["public"],
    ...(parameters.length ? { parameters } : {}),
    ...(body ? { requestBody: body } : {}),
    responses: {
      ...responses,
      ...(body || errors.includes(400) ? { 400: resp("BadRequest") } : {}),
      ...(secured && !optionalAuth ? { 401: resp("Unauthorized") } : {}),
      ...(GUARDS[guard] ? { 403: resp(GUARDS[guard].forbidden) } : {}),
      ...(guard === "portal" ? { 403: resp("ForbiddenPortal") } : {}),
      ...(guard === "portalWrite" ? { 403: resp("ForbiddenPortalWrite") } : {}),
      ...(guard === "staffSecurity" ? { 403: resp("ForbiddenStaffSecurity") } : {}),
      ...(guard === "notifications" || guard === "notificationsWrite" ? { 403: resp("ForbiddenNotifications") } : {}),
      ...(errors.includes(404) || params.some((p) => p.name === "id" || p.name === "historyId" || p.name === "period") ? { 404: resp("NotFound") } : {}),
      ...(errors.includes(409) ? { 409: resp("Conflict") } : {}),
      ...(rateLimited ? { 429: resp("TooManyRequests") } : {}),
      500: resp("ServerError"),
    },
  };
  return out;
};

// The userfriendly "who may call this" sentence is appended to every description so it is visible in Swagger UI.
const withAccess = (o, guard) => {
  const who = GUARDS[guard] ? `**Access:** ${GUARDS[guard].label}.` : `**Access:** ${ROLE_TEXT[guard === "portalWrite" ? "portal" : guard] ?? ROLE_TEXT.none}`;
  const writeNote = guard === "portalWrite" ? " The demo employee account is read-only (403 DEMO_READ_ONLY)." : guard === "canWrite" || guard === "adminOnly" ? " The read-only demo viewer gets 403 DEMO_READ_ONLY." : "";
  return { ...o, description: [o.description, who + writeNote].filter(Boolean).join("\n\n") };
};

// ---------------------------------------------------------------- parameters

const idParam = (what = "Record") => ({ name: "id", in: "path", required: true, description: `${what} id`, schema: uuid() });
const empId = { name: "id", in: "path", required: true, description: "Employee id", schema: uuid() };
const periodQuery = { name: "period", in: "query", required: true, description: "Month as YYYY-MM", schema: str({ pattern: "^\\d{4}-(0[1-9]|1[0-2])$", example: "2026-03" }) };

// Query parameters of a list endpoint, built from its list spec (search, sort, filters, paging).
const listQuery = (spec, { extra = [] } = {}) => [
  { name: "q", in: "query", description: "Search text (max 100 characters)", schema: str({ maxLength: 100 }) },
  { name: "sort", in: "query", description: "Sort field", schema: str({ enum: Object.keys(spec.sorts) }) },
  { name: "dir", in: "query", description: "Sort direction", schema: str({ enum: ["asc", "desc"] }) },
  { name: "page", in: "query", description: "Page number. Send page or pageSize to get the paged answer; send neither to get every matching row as a plain array.", schema: { type: "integer", minimum: 1 } },
  { name: "pageSize", in: "query", description: "Rows per page (1 to 100, default 20 when paging)", schema: { type: "integer", minimum: 1, maximum: 100 } },
  ...Object.entries(spec.filters ?? {}).map(([name, f]) => ({
    name, in: "query", description: `Filter by ${name}`,
    schema: f.values ? str({ enum: f.values }) : f.uuid ? uuid() : f.date ? date() : f.month ? str({ pattern: "^\\d{4}-(0[1-9]|1[0-2])$", example: "2026-03" }) : str(),
  })),
  ...extra,
];

const listOf = (item, description = "Rows") =>
  ok(`${description}. A plain array when neither page nor pageSize is sent, otherwise a page object.`, { oneOf: [arrayOf(item), ref("PageMeta")] });
const listPage = (item) => ({ oneOf: [arrayOf(item), { allOf: [ref("PageMeta"), obj({ items: arrayOf(item) })] }] });

const bulkBody = (actions, description) =>
  jsonBody(
    obj(
      {
        action: str({ enum: actions }),
        ids: { ...arrayOf(uuid()), minItems: 1, maxItems: BULK_MAX_IDS, description: "The ticked rows. Send ids or matching, not both." },
        matching: { type: "object", additionalProperties: true, description: "'Select all matching': the same filters the list accepts (q and its filters; unknown names are refused)." },
      },
      ["action"]
    ),
    description
  );


// ---------------------------------------------------------------- the paths

const paths = {};
const add = (path, method, operation, guard) => {
  paths[path] = { ...(paths[path] ?? {}), [method]: withAccess(operation, guard) };
};
const route = (path, method, guard, config) => add(path, method, op({ ...config, guard }), guard);

// ---- Auth
route("/auth/register", "post", "none", {
  tag: "Auth", operationId: "register", summary: "Create a login",
  description: "Open only to create the very first account, which becomes the administrator. After that only a signed-in administrator can call it (new staff are normally invited from the Users page, `POST /users`). 400 when the email is taken.",
  body: jsonBody(ref("RegisterInput")),
  responses: ok("Created", ref("Message"), "201"), rateLimited: true, optionalAuth: true,
});
// register is the one route that is public *until* the first user exists
paths["/auth/register"].post.security = [{}, { cookieAuth: [] }];
paths["/auth/register"].post.responses[401] = resp("Unauthorized");
paths["/auth/register"].post.responses[403] = resp("ForbiddenAdmin");
paths["/auth/register"].post["x-guard"] = "bootstrapOrAdmin";
paths["/auth/register"].post["x-roles"] = ["admin"];

route("/auth/login", "post", "none", {
  tag: "Auth", operationId: "login", summary: "Sign in",
  description: "Sets the `token` cookie (HTTP-only, 1 day) on success. When the account has two-factor sign-in on, no cookie is set yet: the answer is `{ mfaRequired: true, mfaToken }` and the sign-in is finished with `POST /auth/2fa/verify`. Failed attempts are rate limited per IP and per account.",
  body: jsonBody(ref("LoginInput")),
  responses: { 200: { description: "Signed in (cookie set), or a second step is needed", content: { "application/json": { schema: { oneOf: [ref("LoginSuccess"), ref("MfaRequired")] } } } } },
  rateLimited: true,
});
route("/auth/2fa/verify", "post", "none", {
  tag: "Auth", operationId: "verifyTwoFactorLogin", summary: "Finish a two-factor sign-in",
  description: "Send the `mfaToken` from the login answer (valid 5 minutes) with a 6-digit authenticator code or a backup code. Sets the `token` cookie. Five wrong codes lock the account's second step for 15 minutes (429).",
  body: jsonBody(obj({ mfaToken: str(), code: str({ example: "123456" }) }, ["mfaToken", "code"])),
  responses: ok("Signed in (cookie set)", ref("LoginSuccess")), rateLimited: true,
  errors: [401],
});
route("/auth/demo", "post", "none", {
  tag: "Auth", operationId: "demoLogin", summary: "Sign in to the read-only demo",
  description: "Passwordless sign-in as the demo viewer: it can read everything but every change is refused with 403 `DEMO_READ_ONLY`. 404 when the demo account has not been created on this server.",
  responses: ok("Signed in (cookie set)", ref("LoginSuccess")), rateLimited: true, errors: [404],
});
route("/auth/demo-employee", "post", "none", {
  tag: "Auth", operationId: "demoEmployeeLogin", summary: "Sign in to the employee portal demo",
  description: "Passwordless sign-in as the demo employee (read-only portal). 404 when it has not been created on this server.",
  responses: ok("Signed in (cookie set)", ref("LoginSuccess")), rateLimited: true, errors: [404],
});
route("/auth/me", "get", "signedIn", {
  tag: "Auth", operationId: "getCurrentUser", summary: "Who am I",
  description: "The signed-in login with its role and `permissions` (what the app uses to show or hide buttons). Employee portal logins also get a `employee` summary. 403 ACCOUNT_DISABLED when the login was deactivated.",
  responses: ok("The current user", obj({ user: ref("CurrentUser") }, ["user"])), errors: [403],
});
route("/auth/logout", "post", "none", {
  tag: "Auth", operationId: "logout", summary: "Sign out",
  description: "Clears the `token` cookie. Safe to call when not signed in.",
  responses: message("Signed out"),
});
route("/auth/password", "post", "signedIn", {
  tag: "Auth", operationId: "changeOwnPassword", summary: "Change my password (staff)",
  description: "Staff logins change their own password here; this is also the way out of a temporary password (`PASSWORD_CHANGE_REQUIRED`). Employee portal logins use `POST /me/password`. The demo viewer gets 403 DEMO_READ_ONLY.",
  body: jsonBody(ref("ChangePasswordInput")), responses: message("Password changed"), rateLimited: true, errors: [403],
});
route("/auth/2fa", "get", "staffSecurity", {
  tag: "Two-factor", operationId: "twoFactorStatus", summary: "Two-factor status",
  responses: ok("Whether two-factor is on and how many backup codes are left", obj({ enabled: { type: "boolean" }, backupCodesRemaining: { type: "integer" } })),
});
route("/auth/2fa/setup", "post", "staffSecurity", {
  tag: "Two-factor", operationId: "twoFactorSetup", summary: "Start two-factor setup",
  description: "Needs the current password. Returns the secret and a QR code (data URL) to scan; nothing is turned on until `/auth/2fa/enable` succeeds. 409 ALREADY_ENABLED if it is already on.",
  body: jsonBody(ref("CurrentPasswordInput")),
  responses: ok("Secret and QR code", obj({ secret: str(), manualKey: str(), otpauthUrl: str(), qrDataUrl: str() })), rateLimited: true, errors: [409],
});
route("/auth/2fa/enable", "post", "staffSecurity", {
  tag: "Two-factor", operationId: "twoFactorEnable", summary: "Turn two-factor on",
  description: "Confirms setup with a code from the authenticator app and returns the one-time backup codes (shown only once).",
  body: jsonBody(obj({ code: str({ example: "123456" }) }, ["code"])),
  responses: ok("Enabled", obj({ enabled: { type: "boolean" }, backupCodes: arrayOf(str()) })), rateLimited: true, errors: [409],
});
route("/auth/2fa/disable", "post", "staffSecurity", {
  tag: "Two-factor", operationId: "twoFactorDisable", summary: "Turn two-factor off",
  description: "Needs the current password and a current code (or a backup code).",
  body: jsonBody(obj({ currentPassword: str(), code: str() }, ["currentPassword", "code"])),
  responses: ok("Disabled", obj({ enabled: { type: "boolean", example: false } })), rateLimited: true, errors: [409],
});
route("/auth/2fa/backup-codes", "post", "staffSecurity", {
  tag: "Two-factor", operationId: "twoFactorBackupCodes", summary: "Make new backup codes",
  description: "Replaces the old codes. Needs the current password and a current code.",
  body: jsonBody(obj({ currentPassword: str(), code: str() }, ["currentPassword", "code"])),
  responses: ok("New codes (shown only once)", obj({ backupCodes: arrayOf(str()) })), rateLimited: true, errors: [409],
});

// ---- Employees
route("/employees", "get", "canView", {
  tag: "Employees", operationId: "listEmployees", summary: "List employees",
  description: "Search with `q` (name, number, email, phone, position, department).",
  query: listQuery(employeeSpec), responses: listOf(ref("Employee"), "Employees"), errors: [400],
});
route("/employees", "post", "canWrite", {
  tag: "Employees", operationId: "createEmployee", summary: "Create an employee",
  description: "An initial salary history entry is created from `baseSalary`. 409 when the employee number is taken.",
  body: jsonBody(ref("EmployeeInput")), responses: ok("Created", ref("Employee"), "201"), errors: [409],
});
route("/employees/bulk", "post", "canWrite", {
  tag: "Employees", operationId: "bulkEmployees", summary: "Deactivate, reactivate or delete many employees",
  description: "Rows that cannot take the action are skipped with a reason; the rest are done. Deleting needs the employee to be inactive first.",
  body: bulkBody(["deactivate", "reactivate", "delete"], "Which rows (ids, or matching filters) and what to do"),
  responses: ok("What was done and what was skipped", ref("BulkResult")),
});
route("/employees/import/preview", "post", "canWrite", {
  tag: "Employees", operationId: "previewEmployeeImport", summary: "Check an employee import file",
  description: `The browser reads the CSV / Excel file and sends the rows as JSON (up to ${IMPORT_MAX_ROWS} rows, larger body limit than the rest of the API). Nothing is saved.`,
  body: jsonBody(ref("ImportRequest")), responses: ok("Per-row result", ref("ImportPreview")), rateLimited: true, errors: [413],
});
route("/employees/import", "post", "canWrite", {
  tag: "Employees", operationId: "importEmployees", summary: "Import employees from a file",
  description: "`onError: stop` saves nothing when any row has a problem; `skip` saves the good rows and reports the rest. Every import is written to the audit log with a batch id.",
  body: jsonBody(ref("ImportRequest")), responses: ok("What was created, updated and skipped", ref("ImportResult")), rateLimited: true, errors: [413],
});
route("/employees/{id}", "get", "canView", {
  tag: "Employees", operationId: "getEmployee", summary: "Get one employee",
  params: [empId], responses: ok("The employee", ref("Employee")),
});
route("/employees/{id}", "put", "canWrite", {
  tag: "Employees", operationId: "updateEmployee", summary: "Update an employee",
  description: "Send only the fields to change. A changed `baseSalary` is not accepted here: add a salary history entry instead (`POST /employees/{id}/salary-history`).",
  params: [empId], body: jsonBody(ref("EmployeeInput")), responses: ok("The updated employee", ref("Employee")), errors: [409],
});
route("/employees/{id}", "delete", "canWrite", {
  tag: "Employees", operationId: "deleteEmployee", summary: "Delete an employee",
  description: "The employee must be inactive first (409 otherwise). Removes their deductions and salary history.",
  params: [empId], responses: message("Deleted"), errors: [409],
});
route("/employees/{id}/history", "get", "canAudit", {
  tag: "Employees", operationId: "employeeHistory", summary: "An employee's change history",
  description: "Entries from the audit log that concern this employee (edits, salary changes, leave decisions, ...). Same access as the audit log. Sensitive details are masked for the demo viewer.",
  params: [empId], query: auditQueryParams(), responses: ok("History entries", ref("AuditPage")),
});
route("/employees/{id}/deductions", "get", "canView", {
  tag: "Deductions", operationId: "listEmployeeDeductions", summary: "An employee's deductions",
  params: [empId], query: listQuery(employeeDeductionSpec), responses: listOf(ref("EmployeeDeduction"), "Deductions"),
});
route("/employees/{id}/deductions", "post", "canWrite", {
  tag: "Deductions", operationId: "addEmployeeDeduction", summary: "Add a deduction to an employee",
  description: "400 when the deduction type does not exist or is inactive, or when the end date is before the start date.",
  params: [empId], body: jsonBody(ref("EmployeeDeductionInput")), responses: ok("Created", ref("EmployeeDeduction"), "201"),
});
route("/employees/{id}/salary-history", "get", "canView", {
  tag: "Salary history", operationId: "listSalaryHistory", summary: "An employee's salary history",
  params: [empId], query: listQuery(salaryHistorySpec), responses: listOf(ref("SalaryHistory"), "Salary changes"),
});
route("/employees/{id}/salary-history", "post", "canWrite", {
  tag: "Salary history", operationId: "addSalaryHistory", summary: "Record a salary change",
  description: "Updates the employee's current salary when the effective date is today or earlier.",
  params: [empId], body: jsonBody(ref("SalaryHistoryInput")), responses: ok("Created", ref("SalaryHistory"), "201"),
});
route("/employees/{id}/salary-history/{historyId}", "put", "canWrite", {
  tag: "Salary history", operationId: "updateSalaryHistory", summary: "Edit a salary change",
  params: [empId, { name: "historyId", in: "path", required: true, schema: uuid() }],
  body: jsonBody(ref("SalaryHistoryInput")), responses: ok("The updated entry", ref("SalaryHistory")),
});
route("/employees/{id}/portal-account", "get", "canView", {
  tag: "Employee portal accounts", operationId: "getPortalAccount", summary: "An employee's portal login",
  params: [empId], responses: ok("The login (or null) and the email to suggest", obj({ account: nullable(ref("PortalAccount")), suggestedEmail: nullable(str()) })),
});
route("/employees/{id}/portal-account", "post", "canWrite", {
  tag: "Employee portal accounts", operationId: "createPortalAccount", summary: "Create an employee's portal login",
  description: "Without `password` a temporary one is generated and returned once; the employee must change it at first sign-in. 409 when the employee already has a login or the email is used by another login.",
  params: [empId], body: jsonBody(ref("PortalAccountInput"), "Both fields are optional", false),
  responses: ok("Created. `temporaryPassword` is present only when generated.", obj({ account: ref("PortalAccount"), temporaryPassword: str() }), "201"), errors: [409],
});
route("/employees/{id}/portal-account", "put", "canWrite", {
  tag: "Employee portal accounts", operationId: "updatePortalAccount", summary: "Turn an employee's portal login on or off",
  params: [empId], body: jsonBody(obj({ isActive: { type: "boolean" } }, ["isActive"])), responses: ok("Updated", obj({ account: ref("PortalAccount") })),
});
route("/employees/{id}/portal-account", "delete", "canWrite", {
  tag: "Employee portal accounts", operationId: "deletePortalAccount", summary: "Delete an employee's portal login",
  params: [empId], responses: message("Deleted"),
});
route("/employees/{id}/portal-account/reset-password", "post", "canWrite", {
  tag: "Employee portal accounts", operationId: "resetPortalPassword", summary: "Reset an employee's portal password",
  description: "Without `password` a temporary one is generated and returned once.",
  params: [empId], body: jsonBody(obj({ password: str({ minLength: 8, maxLength: 72 }) }), "Optional", false),
  responses: ok("Reset", obj({ account: ref("PortalAccount"), temporaryPassword: str() })), errors: [409],
});

// ---- Positions
route("/positions", "get", "canView", {
  tag: "Positions", operationId: "listPositions", summary: "List positions",
  query: listQuery(positionSpec), responses: listOf(ref("Position"), "Positions (with `employeeCount`)"),
});
route("/positions", "post", "canWrite", {
  tag: "Positions", operationId: "createPosition", summary: "Create a position",
  body: jsonBody(ref("PositionInput")), responses: ok("Created", ref("Position"), "201"),
});
route("/positions/bulk", "post", "canWrite", {
  tag: "Positions", operationId: "bulkPositions", summary: "Delete many positions",
  description: "Positions that still have employees are skipped (`code: IN_USE`).",
  body: bulkBody(["delete"], "Which rows and what to do"), responses: ok("Result", ref("BulkResult")),
});
route("/positions/{id}", "put", "canWrite", {
  tag: "Positions", operationId: "updatePosition", summary: "Update a position",
  params: [idParam("Position")], body: jsonBody(ref("PositionInput")), responses: ok("Updated", ref("Position")),
});
route("/positions/{id}", "delete", "canWrite", {
  tag: "Positions", operationId: "deletePosition", summary: "Delete a position",
  description: "409 when employees still have this position.",
  params: [idParam("Position")], responses: message("Deleted"), errors: [409],
});

// ---- Deduction types
route("/deduction-types", "get", "canView", {
  tag: "Deductions", operationId: "listDeductionTypes", summary: "List deduction types",
  query: listQuery(deductionTypeSpec), responses: listOf(ref("DeductionType"), "Deduction types (with `usageCount`)"),
});
route("/deduction-types", "post", "canWrite", {
  tag: "Deductions", operationId: "createDeductionType", summary: "Create a deduction type",
  body: jsonBody(ref("DeductionTypeInput")), responses: ok("Created", ref("DeductionType"), "201"),
});
route("/deduction-types/bulk", "post", "canWrite", {
  tag: "Deductions", operationId: "bulkDeductionTypes", summary: "Delete many deduction types",
  description: "Types that are used by an employee are skipped (`code: IN_USE`).",
  body: bulkBody(["delete"], "Which rows and what to do"), responses: ok("Result", ref("BulkResult")),
});
route("/deduction-types/{id}", "put", "canWrite", {
  tag: "Deductions", operationId: "updateDeductionType", summary: "Update a deduction type",
  params: [idParam("Deduction type")], body: jsonBody(ref("DeductionTypeInput")), responses: ok("Updated", ref("DeductionType")),
});
route("/deduction-types/{id}", "delete", "canWrite", {
  tag: "Deductions", operationId: "deleteDeductionType", summary: "Delete a deduction type",
  description: "409 when it is used by an employee.",
  params: [idParam("Deduction type")], responses: message("Deleted"), errors: [409],
});

// ---- Payroll
route("/payroll", "get", "canView", {
  tag: "Payroll", operationId: "payrollSummary", summary: "Payroll for a month",
  description: "One row per employee plus exact totals (summed in cents). When the month has a **locked** payroll run, that run's frozen numbers are returned instead of a live calculation.",
  query: [periodQuery, { name: "includeInactive", in: "query", schema: str({ enum: ["true", "false"] }) }],
  responses: ok("Rows and totals", ref("PayrollSummary")), errors: [400],
});
route("/payroll/runs", "get", "canView", {
  tag: "Payroll runs", operationId: "listPayrollRuns", summary: "List payroll runs",
  query: listQuery(payrollRunSpec), responses: listOf(ref("PayrollRun"), "Runs"),
});
route("/payroll/runs", "post", "canWrite", {
  tag: "Payroll runs", operationId: "createPayrollRun", summary: "Create a draft payroll run",
  description: "Takes a snapshot of the month's payroll. One run per month: 409 `RUN_EXISTS` when the month already has one.",
  body: jsonBody(obj({ period: str({ pattern: "^\\d{4}-(0[1-9]|1[0-2])$", example: "2026-03" }) }, ["period"])),
  responses: ok("Created", ref("PayrollRun"), "201"), errors: [409],
});
route("/payroll/runs/bulk", "post", "canWrite", {
  tag: "Payroll runs", operationId: "bulkPayrollRuns", summary: "Delete many draft runs",
  description: "Locked runs are skipped: they can never be deleted.",
  body: bulkBody(["delete"], "Which rows and what to do"), responses: ok("Result", ref("BulkResult")),
});
route("/payroll/runs/{id}", "get", "canView", {
  tag: "Payroll runs", operationId: "getPayrollRun", summary: "Get a payroll run",
  params: [idParam("Payroll run")], responses: ok("The run", ref("PayrollRun")),
});
route("/payroll/runs/{id}/lines", "get", "canView", {
  tag: "Payroll runs", operationId: "getPayrollRunLines", summary: "Payslip lines of a run",
  params: [idParam("Payroll run")], query: listQuery(payrollLineSpec), responses: listOf(ref("PayrollLine"), "One line per employee"),
});
route("/payroll/runs/{id}/recalculate", "post", "canWrite", {
  tag: "Payroll runs", operationId: "recalculatePayrollRun", summary: "Recalculate a draft run",
  description: "Takes a fresh snapshot. 409 when the run is locked.",
  params: [idParam("Payroll run")], responses: ok("The refreshed run", ref("PayrollRun")), errors: [409],
});
route("/payroll/runs/{id}/lock", "post", "adminOnly", {
  tag: "Payroll runs", operationId: "lockPayrollRun", summary: "Lock a payroll run",
  description: "**Permanent.** A locked run's numbers never change, and its attendance, leave and salary inputs for that month are frozen. HR prepares drafts; only an administrator can lock.",
  params: [idParam("Payroll run")], responses: ok("The locked run", ref("PayrollRun")), errors: [409],
});
route("/payroll/runs/{id}", "delete", "canWrite", {
  tag: "Payroll runs", operationId: "deletePayrollRun", summary: "Delete a draft run",
  description: "409 when the run is locked.",
  params: [idParam("Payroll run")], responses: message("Deleted"), errors: [409],
});
route("/payroll/payslips", "get", "canView", {
  tag: "Payroll", operationId: "monthPayslips", summary: "All payslips of a month",
  query: [periodQuery], responses: ok("Payslips (frozen numbers when the month is locked)", obj({ period: str(), locked: { type: "boolean" }, payslips: arrayOf(freeform("A payslip: earnings, tax, statutory and other deductions, employer cost, net pay")) })), errors: [400],
});
route("/payroll/overview", "get", "canView", {
  tag: "Payroll", operationId: "payrollOverview", summary: "Dashboard chart numbers",
  description: "Payroll cost per month, headcount by position and deductions by type.",
  query: [{ name: "months", in: "query", description: "How many months back (1 to 24, default 12)", schema: { type: "integer", minimum: 1, maximum: 24 } }],
  responses: ok("Chart data", freeform("`months`, `positions`, `deductions` series for the dashboard")), errors: [400],
});
route("/payroll/{id}", "get", "canView", {
  tag: "Payroll", operationId: "employeePayroll", summary: "One employee's payroll for a month",
  params: [empId], query: [periodQuery], responses: ok("The breakdown", freeform("Gross, income tax, statutory and other deductions, attendance deduction, employer contributions and net pay")), errors: [400],
});

// ---- Tax rules
route("/tax-rules", "get", "canView", {
  tag: "Tax rules", operationId: "listTaxRules", summary: "List tax rule sets",
  responses: ok("Rule sets", arrayOf(ref("TaxRuleSet"))),
});
route("/tax-rules/presets", "get", "canView", {
  tag: "Tax rules", operationId: "listTaxPresets", summary: "Example presets",
  description: "Country-neutral starter examples an administrator can copy.",
  responses: ok("Presets", arrayOf(obj({ key: str(), label: str(), summary: str(), ruleSet: freeform("A rule set without id and dates") }))),
});
route("/tax-rules/preview", "post", "canView", {
  tag: "Tax rules", operationId: "previewTaxRules", summary: "Try a rule set on a sample salary",
  description: "Calculates a sample payslip with a saved rule set (`id`) or an unsaved one (`ruleSet`). Saves nothing.",
  body: jsonBody(obj({ monthlySalary: money(), taxRate: percent({ description: "Used by the employee_rate method" }), id: uuid(), ruleSet: ref("TaxRuleSetInput") }, ["monthlySalary"])),
  responses: ok("The sample calculation", freeform("Income tax, statutory contributions, net pay and employer cost")),
});
route("/tax-rules", "post", "adminOnly", {
  tag: "Tax rules", operationId: "createTaxRule", summary: "Create a tax rule set",
  body: jsonBody(ref("TaxRuleSetInput")), responses: ok("Created", ref("TaxRuleSet"), "201"),
});
route("/tax-rules/from-preset", "post", "adminOnly", {
  tag: "Tax rules", operationId: "createTaxRuleFromPreset", summary: "Copy a preset",
  description: "Saved as inactive so nothing changes until an administrator turns it on.",
  body: jsonBody(obj({ key: str(), effectiveFrom: date() }, ["key"])), responses: ok("Created", ref("TaxRuleSet"), "201"),
});
route("/tax-rules/{id}", "put", "adminOnly", {
  tag: "Tax rules", operationId: "updateTaxRule", summary: "Update a tax rule set",
  description: "Send only the fields to change; the merged rule set is validated. Locked payroll runs keep the rules they were made under.",
  params: [idParam("Tax rule set")], body: jsonBody(ref("TaxRuleSetInput")), responses: ok("Updated", ref("TaxRuleSet")),
});
route("/tax-rules/{id}", "delete", "adminOnly", {
  tag: "Tax rules", operationId: "deleteTaxRule", summary: "Delete a tax rule set",
  params: [idParam("Tax rule set")], responses: message("Deleted"),
});

// ---- Leave
route("/leave/types", "get", "canView", {
  tag: "Leave", operationId: "listLeaveTypes", summary: "List leave types",
  query: listQuery(leaveTypeSpec), responses: listOf(ref("LeaveType"), "Leave types"),
});
route("/leave/types", "post", "canWrite", {
  tag: "Leave", operationId: "createLeaveType", summary: "Create a leave type",
  body: jsonBody(ref("LeaveTypeInput")), responses: ok("Created", ref("LeaveType"), "201"),
});
route("/leave/types/{id}", "put", "canWrite", {
  tag: "Leave", operationId: "updateLeaveType", summary: "Update a leave type",
  params: [idParam("Leave type")], body: jsonBody(ref("LeaveTypeInput")), responses: ok("Updated", ref("LeaveType")),
});
route("/leave/types/{id}", "delete", "canWrite", {
  tag: "Leave", operationId: "deleteLeaveType", summary: "Delete a leave type",
  description: "409 when requests use it.",
  params: [idParam("Leave type")], responses: message("Deleted"), errors: [409],
});
route("/leave/requests", "get", "canView", {
  tag: "Leave", operationId: "listLeaveRequests", summary: "List leave requests",
  query: listQuery(leaveRequestSpec), responses: listOf(ref("LeaveRequest"), "Leave requests"),
});
route("/leave/requests", "post", "canWrite", {
  tag: "Leave", operationId: "createLeaveRequest", summary: "Record a leave request",
  description: "Staff record leave for an employee. Overlapping requests, dates in a locked payroll month and over-allowance requests are refused (409 with a `code`).",
  body: jsonBody(ref("LeaveRequestInput")), responses: ok("Created", ref("LeaveRequest"), "201"), errors: [409],
});
route("/leave/requests/bulk", "post", "canWrite", {
  tag: "Leave", operationId: "bulkLeaveRequests", summary: "Approve or reject many requests",
  body: jsonBody(
    obj({ action: str({ enum: ["approve", "reject"] }), ids: { ...arrayOf(uuid()), maxItems: BULK_MAX_IDS }, matching: { type: "object", additionalProperties: true }, note: str({ maxLength: 500 }) }, ["action"]),
    "Which rows, what to do and an optional note"
  ),
  responses: ok("Result", ref("BulkResult")),
});
route("/leave/requests/{id}", "put", "canWrite", {
  tag: "Leave", operationId: "updateLeaveRequest", summary: "Edit a leave request",
  params: [idParam("Leave request")], body: jsonBody(ref("LeaveRequestInput")), responses: ok("Updated", ref("LeaveRequest")), errors: [409],
});
route("/leave/requests/{id}/approve", "post", "canWrite", {
  tag: "Leave", operationId: "approveLeaveRequest", summary: "Approve a leave request",
  params: [idParam("Leave request")], body: jsonBody(ref("LeaveDecisionInput"), "Optional note", false), responses: ok("Approved", ref("LeaveRequest")), errors: [409],
});
route("/leave/requests/{id}/reject", "post", "canWrite", {
  tag: "Leave", operationId: "rejectLeaveRequest", summary: "Reject a leave request",
  params: [idParam("Leave request")], body: jsonBody(ref("LeaveDecisionInput"), "Optional note", false), responses: ok("Rejected", ref("LeaveRequest")), errors: [409],
});
route("/leave/requests/{id}", "delete", "canWrite", {
  tag: "Leave", operationId: "deleteLeaveRequest", summary: "Delete a leave request",
  params: [idParam("Leave request")], responses: message("Deleted"), errors: [409],
});
route("/leave/balances", "get", "canView", {
  tag: "Leave", operationId: "leaveBalances", summary: "Leave balances per employee",
  query: listQuery(leaveBalanceSpec, { extra: [
    { name: "year", in: "query", schema: { type: "integer", example: 2026 } },
    { name: "employeeId", in: "query", schema: uuid() },
  ] }),
  responses: ok("Allowance, used and remaining days per leave type", freeform("`year`, `types` and `rows` (one per employee)")),
});
route("/leave/summary", "get", "canView", {
  tag: "Leave", operationId: "leaveSummary", summary: "Leave summary for the dashboard",
  query: [{ name: "today", in: "query", description: "Override today's date (YYYY-MM-DD)", schema: date() }],
  responses: ok("Pending requests, who is away today and upcoming leave", freeform("Counts and short lists")),
});

// ---- Attendance
route("/attendance", "get", "canView", {
  tag: "Attendance", operationId: "monthAttendance", summary: "A month's attendance",
  description: "Marks per employee per day, with weekends, public holidays and approved leave worked out.",
  query: [{ name: "month", in: "query", description: "YYYY-MM, default this month", schema: str({ pattern: "^\\d{4}-(0[1-9]|1[0-2])$" }) }],
  responses: ok("The month grid", freeform("`month`, `days`, `employees` and their marks")), errors: [400],
});
route("/attendance/mark", "post", "canWrite", {
  tag: "Attendance", operationId: "markAttendance", summary: "Mark attendance",
  description: "Weekends, public holidays, approved-leave days, days before hire and future days are skipped and counted. 409 `PERIOD_LOCKED` when a date falls in a locked payroll month.",
  body: jsonBody(ref("AttendanceMarkInput")), responses: ok("How many marks were set and skipped", freeform("`marked`, `skipped` and reasons")), errors: [409],
});

// ---- Audit log
route("/audit-log", "get", "canAudit", {
  tag: "Audit log", operationId: "listAuditLog", summary: "Search the audit log",
  description: "Append-only: there is no way to write, edit or delete entries through the API. Email addresses are masked for the demo viewer.",
  query: auditQueryParams(), responses: ok("A page of entries, newest first", ref("AuditPage")),
});
route("/audit-log/export", "get", "canAudit", {
  tag: "Audit log", operationId: "exportAuditLog", summary: "Export matching entries",
  description: "Up to 5,000 entries that match the same filters, for download.",
  query: auditQueryParams(false), responses: ok("Entries", obj({ items: arrayOf(ref("AuditEntry")), total: { type: "integer" }, truncated: { type: "boolean" } })),
});
route("/audit-log/meta", "get", "canAudit", {
  tag: "Audit log", operationId: "auditLogMeta", summary: "Filter choices",
  responses: ok("Known actions, entity types and actors", obj({ actions: arrayOf(freeform("An action with its label")), entityTypes: arrayOf(freeform("An entity type with its label")), actors: arrayOf(freeform("A person who made changes")) })),
});

// ---- Users
route("/users", "get", "adminArea", {
  tag: "Users", operationId: "listUsers", summary: "List staff logins",
  responses: ok("Every staff login and the roles that can be given", obj({ users: arrayOf(ref("StaffUser")), roles: arrayOf(obj({ value: str({ enum: ASSIGNABLE_ROLES }), label: str(), summary: str() })) })),
});
route("/users", "post", "adminArea", {
  tag: "Users", operationId: "inviteUser", summary: "Invite a staff login",
  description: "Creates the login with a one-time temporary password (returned once, never stored in clear). The person must choose a new password at first sign-in.",
  body: jsonBody(ref("InviteInput")), responses: ok("Created", obj({ user: ref("StaffUser"), temporaryPassword: str() }), "201"), errors: [409], rateLimited: true,
});
route("/users/{id}", "put", "adminArea", {
  tag: "Users", operationId: "updateUser", summary: "Change a role or turn a login on or off",
  description: "Refused for the public demo account (`DEMO_ACCOUNT`), for your own login (`SELF_CHANGE`) and when it would remove the last active administrator (`LAST_ADMIN`).",
  params: [idParam("Staff login")], body: jsonBody(obj({ role: str({ enum: ASSIGNABLE_ROLES }), isActive: { type: "boolean" } })), responses: ok("Updated", obj({ user: ref("StaffUser") })), errors: [409],
});
route("/users/{id}/reset-password", "post", "adminArea", {
  tag: "Users", operationId: "resetUserPassword", summary: "Reset a staff password",
  description: "Returns a new one-time temporary password.",
  params: [idParam("Staff login")], responses: ok("Reset", obj({ user: ref("StaffUser"), temporaryPassword: str() })), errors: [409], rateLimited: true,
});
route("/users/{id}/disable-2fa", "post", "adminArea", {
  tag: "Users", operationId: "disableUserTwoFactor", summary: "Turn off someone's two-factor sign-in",
  description: "For a lost phone. Recorded in the audit log.",
  params: [idParam("Staff login")], responses: ok("Done", obj({ user: ref("StaffUser") })), errors: [409], rateLimited: true,
});

// ---- Employee portal (self-service: nothing here takes an employee id)
route("/me/password", "post", "portalWrite", {
  tag: "Employee portal", operationId: "portalChangePassword", summary: "Change my portal password",
  description: "The only portal route that works before the forced first-login password change.",
  body: jsonBody(ref("ChangePasswordInput")), responses: message("Password changed"), rateLimited: true,
});
route("/me", "get", "portal", {
  tag: "Employee portal", operationId: "portalProfile", summary: "My profile",
  responses: ok("The signed-in employee's own record", freeform("Name, number, position, hire date, email, phone, salary")),
});
route("/me/profile", "put", "portalWrite", {
  tag: "Employee portal", operationId: "portalUpdateProfile", summary: "Update my phone number",
  body: jsonBody(obj({ phone: nullable(str({ maxLength: 30 })) })), responses: ok("Updated", freeform("The updated profile")),
});
route("/me/payslips", "get", "portal", {
  tag: "Employee portal", operationId: "portalPayslips", summary: "My payslips",
  description: "Only months with a **locked** payroll run are listed.",
  responses: ok("Payslip list", arrayOf(freeform("Period, gross, deductions and net"))),
});
route("/me/payslips/{period}", "get", "portal", {
  tag: "Employee portal", operationId: "portalPayslip", summary: "My payslip for a month",
  params: [{ name: "period", in: "path", required: true, schema: str({ pattern: "^\\d{4}-(0[1-9]|1[0-2])$" }) }],
  responses: ok("The payslip", freeform("Full breakdown")),
});
route("/me/leave/types", "get", "portal", {
  tag: "Employee portal", operationId: "portalLeaveTypes", summary: "Leave types I can ask for",
  responses: ok("Active leave types", arrayOf(ref("LeaveType"))),
});
route("/me/leave/balances", "get", "portal", {
  tag: "Employee portal", operationId: "portalLeaveBalances", summary: "My leave balances",
  query: [{ name: "year", in: "query", schema: { type: "integer" } }], responses: ok("Allowance, used and remaining", freeform("Per leave type")),
});
route("/me/leave/requests", "get", "portal", {
  tag: "Employee portal", operationId: "portalLeaveRequests", summary: "My leave requests",
  responses: ok("My requests", arrayOf(ref("LeaveRequest"))),
});
route("/me/leave/requests", "post", "portalWrite", {
  tag: "Employee portal", operationId: "portalCreateLeaveRequest", summary: "Ask for leave",
  description: "Always created as pending for the signed-in employee (never from the body).",
  body: jsonBody(obj({ leaveTypeId: uuid(), startDate: date(), endDate: date(), reason: nullable(str({ maxLength: 500 })) }, ["leaveTypeId", "startDate", "endDate"])),
  responses: ok("Created", ref("LeaveRequest"), "201"), errors: [409],
});
route("/me/leave/requests/{id}", "delete", "portalWrite", {
  tag: "Employee portal", operationId: "portalCancelLeaveRequest", summary: "Cancel my pending request",
  params: [idParam("Leave request")], responses: message("Cancelled"), errors: [409],
});
route("/me/attendance", "get", "portal", {
  tag: "Employee portal", operationId: "portalAttendance", summary: "My attendance",
  query: [{ name: "month", in: "query", schema: str({ pattern: "^\\d{4}-(0[1-9]|1[0-2])$" }) }], responses: ok("My month", freeform("Days and marks")),
});

// ---- Email (payslip emails, send log)
const jobIdParam = idParam("Email job");
route("/payroll/runs/{id}/email-status", "get", "canView", {
  tag: "Email", operationId: "payslipEmailStatus", summary: "Who has been emailed their payslip",
  description: "For a locked run: one row per payslip line with its state (`sent`, `queued`, `sending`, `failed`, `not_sent`, `no_email` or `opted_out`), plus counts and how email is set up on this server. A draft run returns no rows. The demo viewer sees masked addresses. 503 `EMAIL_MIGRATION_MISSING` until migration 011 has been run.",
  params: [idParam("Payroll run")], responses: ok("Status", ref("PayslipEmailStatus")),
});
route("/payroll/runs/{id}/email-payslips", "post", "canWrite", {
  tag: "Email", operationId: "emailPayslips", summary: "Email the payslips of a locked run",
  description: "Queues one email per employee who has an address and has not opted out of payslip emails. Each email carries the payslip as a PDF and no money figures in the text. Employees already sent are skipped (`resend: true` sends them again); failed ones are queued again. Sending happens in the background (retried after 1 and 5 minutes on temporary errors, never more than `MAIL_DAILY_LIMIT` a day), so the answer is `202` and the result shows in `email-status`. 409 `RUN_NOT_LOCKED` for a draft run, 503 `EMAIL_NOT_CONFIGURED` when Brevo is not set up. The demo viewer gets 403 `DEMO_READ_ONLY`.",
  params: [idParam("Payroll run")],
  body: jsonBody(obj({ employeeIds: { ...arrayOf(uuid()), minItems: 1, maxItems: 2000, description: "Only these employees (default: everyone in the run)" }, resend: { type: "boolean", description: "Also email the ones already sent" } }), "What to send", false),
  responses: ok("Queued", ref("PayslipEmailResult"), "202"), errors: [400, 404, 409], rateLimited: true,
});
route("/email/status", "get", "canView", {
  tag: "Email", operationId: "emailStatus", summary: "How email is set up",
  description: "`provider` is `brevo` (real sending), `fake` (demo and test mode: nothing is ever delivered, the emails can be read in the log) or `off` (not set up). Also the daily limit, how many were sent today, and counts by status.",
  responses: ok("Email status", ref("EmailStatus")),
});
route("/email/jobs", "get", "canView", {
  tag: "Email", operationId: "listEmailJobs", summary: "The email send log",
  description: "Every email the app tried to send, newest first: status, attempts (more than 1 = retried), the reason it failed, the time sent.",
  query: [
    { name: "kind", in: "query", schema: str({ enum: ["payslip", "notification", "test"] }) },
    { name: "status", in: "query", schema: str({ enum: ["queued", "sending", "sent", "failed"] }) },
    { name: "runId", in: "query", description: "Only the payslip emails of this payroll run", schema: uuid() },
    { name: "page", in: "query", schema: { type: "integer", minimum: 1 } },
    { name: "pageSize", in: "query", schema: { type: "integer", minimum: 1, maximum: 100 } },
  ],
  responses: ok("A page of the log", obj({ items: arrayOf(ref("EmailJob")), total: { type: "integer" }, page: { type: "integer" }, pageSize: { type: "integer" } }, ["items", "total", "page", "pageSize"])), errors: [400],
});
route("/email/jobs/{id}", "get", "canView", {
  tag: "Email", operationId: "getEmailJob", summary: "One email from the log",
  description: "With `preview` (subject, text and attachment names) when the demo/test sender sent it. The real sender never stores the email body.",
  params: [jobIdParam], responses: ok("The email", ref("EmailJob")),
});
route("/email/jobs/{id}/retry", "post", "canWrite", {
  tag: "Email", operationId: "retryEmailJob", summary: "Try a failed email again",
  params: [jobIdParam], responses: ok("Queued again", ref("EmailJob")), errors: [409], rateLimited: true,
});
route("/email/test", "post", "adminOnly", {
  tag: "Email", operationId: "sendTestEmail", summary: "Send a test email to myself",
  description: "Sends one email to the signed-in administrator's own address, right now, to check the Brevo key and verified sender. `502` with Brevo's reason when it fails, `503` `EMAIL_NOT_CONFIGURED` when email is not set up.",
  responses: ok("Sent", ref("TestEmailResult")), rateLimited: true,
});

// ---- Notifications (every login's own bell)
route("/notifications", "get", "notifications", {
  tag: "Notifications", operationId: "listNotifications", summary: "My notifications",
  description: "Newest first. `available: false` (with an empty list) until migration 011 has been run.",
  query: [
    { name: "unread", in: "query", schema: str({ enum: ["true", "false"] }) },
    { name: "page", in: "query", schema: { type: "integer", minimum: 1 } },
    { name: "pageSize", in: "query", description: "1 to 50, default 20", schema: { type: "integer", minimum: 1, maximum: 50 } },
  ],
  responses: ok("A page of notifications", ref("NotificationList")), errors: [400],
});
route("/notifications/unread-count", "get", "notifications", {
  tag: "Notifications", operationId: "notificationsUnreadCount", summary: "How many unread (the bell's badge)",
  responses: ok("Count", obj({ count: { type: "integer" }, available: { type: "boolean" } }, ["count", "available"])),
});
route("/notifications/preferences", "get", "notifications", {
  tag: "Notifications", operationId: "getNotificationPreferences", summary: "My email settings",
  responses: ok("Settings", ref("NotificationPreferences")),
});
route("/notifications/preferences", "put", "notificationsWrite", {
  tag: "Notifications", operationId: "updateNotificationPreferences", summary: "Change my email settings",
  description: "`emailNotifications`: also get leave and payroll notifications by email. `emailPayslips`: accept payslip emails (an employee who turns this off is skipped when payslips are emailed). Both default to on.",
  body: jsonBody(obj({ emailNotifications: { type: "boolean" }, emailPayslips: { type: "boolean" } })),
  responses: ok("Saved", ref("NotificationPreferences")),
});
route("/notifications/read-all", "post", "notificationsWrite", {
  tag: "Notifications", operationId: "markAllNotificationsRead", summary: "Mark all my notifications as read",
  responses: ok("Done", obj({ marked: { type: "integer" }, unread: { type: "integer" } }, ["marked", "unread"])),
});
route("/notifications/{id}/read", "post", "notificationsWrite", {
  tag: "Notifications", operationId: "markNotificationRead", summary: "Mark one notification as read",
  description: "Somebody else's notification looks like a missing one (404).",
  params: [idParam("Notification")], responses: ok("The notification, with the new unread count", { allOf: [ref("Notification"), obj({ unread: { type: "integer" } })] }),
});

// ---- Companies
route("/companies", "get", "signedIn", {
  tag: "Companies", operationId: "listCompanies", summary: "My companies",
  description: "Every company this login belongs to, with its role there. Does not need `X-Company-Id`.",
  responses: ok("The companies", obj({ companies: arrayOf(ref("Company")) }, ["companies"])),
});
route("/companies", "post", "signedIn", {
  tag: "Companies", operationId: "createCompany", summary: "Create a company",
  description: "Only an administrator (of any company) can start another one; the creator becomes its administrator. The company gets the starter leave types. 403 ADMIN_REQUIRED, or DEMO_READ_ONLY for the demo viewer.",
  body: jsonBody(ref("CompanyInput")), responses: ok("Created", obj({ company: ref("Company") }, ["company"]), "201"), rateLimited: true, errors: [403],
});
route("/companies/currencies", "get", "signedIn", {
  tag: "Companies", operationId: "listCurrencies", summary: "Supported currencies",
  description: "Every ISO 4217 code the server accepts, with its number of decimals (JPY 0, USD 2, ...).",
  responses: ok("The currencies", obj({ currencies: arrayOf(obj({ code: str({ example: "NGN" }), decimals: { type: "integer", example: 2 } }, ["code", "decimals"])) }, ["currencies"])),
});
route("/companies/overview", "get", "signedIn", {
  tag: "Companies", operationId: "companiesOverview", summary: "All-companies overview",
  description: "One line per company the login can see, and totals in ONE reporting currency. Converted with the exchange rates typed in by administrators (no live service). A locked run converts with the rates saved on that run, so past months never change; drafts use the current rates. Does not need `X-Company-Id`.",
  query: [
    { name: "currency", in: "query", description: "Reporting currency (default: the first company's)", schema: str({ example: "USD" }) },
    { name: "period", in: "query", description: "Month as YYYY-MM (default: the latest run)", schema: str({ pattern: "^\\d{4}-(0[1-9]|1[0-2])$" }) },
  ],
  responses: ok("The overview", ref("CompaniesOverview")), errors: [400, 403],
});
route("/companies/{id}", "get", "signedIn", {
  tag: "Companies", operationId: "getCompany", summary: "Get one company",
  description: "403 COMPANY_FORBIDDEN when the login is not a member.",
  params: [idParam("Company")], responses: ok("The company", obj({ company: ref("Company") }, ["company"])), errors: [403],
});
route("/companies/{id}", "put", "adminOnly", {
  tag: "Companies", operationId: "updateCompany", summary: "Edit a company",
  description: "The currency can only change while the company has no payroll runs (409 CURRENCY_LOCKED), and the new decimals must fit the existing salaries (409 SALARY_DECIMALS).",
  params: [idParam("Company")], body: jsonBody(ref("CompanyInput")), responses: ok("Saved", obj({ company: ref("Company") }, ["company"])), errors: [409],
});
route("/companies/{id}/exchange-rates", "get", "canView", {
  tag: "Companies", operationId: "getExchangeRates", summary: "Exchange rates",
  description: "Rates typed in by an administrator: 1 unit of the company currency = `rate` units of the other currency.",
  params: [idParam("Company")], responses: ok("The rates", ref("ExchangeRates")),
});
route("/companies/{id}/exchange-rates", "put", "adminOnly", {
  tag: "Companies", operationId: "updateExchangeRates", summary: "Replace the exchange rates",
  description: "Locking a payroll run copies the current rates onto that run for combined reports.",
  params: [idParam("Company")], body: jsonBody(obj({ rates: { ...arrayOf(obj({ currency: str({ example: "USD" }), rate: { type: "number", exclusiveMinimum: true, minimum: 0 } }, ["currency", "rate"])), maxItems: 50 } }, ["rates"])),
  responses: ok("Saved", ref("ExchangeRates")),
});

// The active company is chosen per request with this header on every company-scoped route
const COMPANY_HEADER_PARAM = { $ref: "#/components/parameters/CompanyId" };
const NOT_COMPANY_SCOPED = (path) => path.startsWith("/auth/") || path.startsWith("/companies");
for (const [path, item] of Object.entries(paths)) {
  if (NOT_COMPANY_SCOPED(path)) continue;
  for (const operation of Object.values(item)) {
    operation.parameters = [COMPANY_HEADER_PARAM, ...(operation.parameters ?? [])];
    operation.responses[403] = operation.responses[403] ?? resp("ForbiddenView");
  }
}

// Shared by the three audit endpoints
function auditQueryParams(paged = true) {
  return [
    { name: "q", in: "query", description: "Search the summary and label", schema: str({ maxLength: 100 }) },
    { name: "actor", in: "query", description: "Who made the change (email)", schema: str({ maxLength: 100 }) },
    { name: "action", in: "query", description: "One or more actions, comma separated (max 20)", schema: str({ example: "employee.update,employee.delete" }) },
    { name: "entityType", in: "query", schema: str() },
    { name: "employeeId", in: "query", schema: uuid() },
    { name: "from", in: "query", schema: date() },
    { name: "to", in: "query", schema: date() },
    ...(paged ? [{ name: "page", in: "query", schema: { type: "integer", minimum: 1 } }, { name: "pageSize", in: "query", schema: { type: "integer", minimum: 1, maximum: 100 } }] : []),
  ];
}

// ---------------------------------------------------------------- reusable pieces

const errorResponse = (description, example) => ({ description, content: { "application/json": { schema: ref("Error"), ...(example ? { example } : {}) } } });

const responses = {
  BadRequest: errorResponse("The request is not valid (validation message in `message`)", { message: "Email is required" }),
  Unauthorized: errorResponse("Not signed in: no cookie, or the token is invalid or expired", { message: "No Token" }),
  NotFound: errorResponse("The record does not exist", { message: "Employee not found" }),
  Conflict: errorResponse("The request conflicts with the current state. `code` says why (for example RUN_EXISTS, IN_USE, PERIOD_LOCKED, EMAIL_TAKEN, LAST_ADMIN).", { message: "A payroll run for 2026-03 already exists (draft).", code: "RUN_EXISTS" }),
  TooManyRequests: {
    description: "Rate limit reached. Wait for `Retry-After` seconds.",
    headers: { "Retry-After": { description: "Seconds to wait", schema: { type: "integer" } } },
    content: { "application/json": { schema: ref("Error"), example: { message: "You are sending requests too quickly. Please wait a moment and try again." } } },
  },
  ServerError: errorResponse("Unexpected server or database error", { message: "Server error" }),
  ForbiddenView: errorResponse("Not allowed. `code` is ACCOUNT_DISABLED (deactivated login) or PASSWORD_CHANGE_REQUIRED (temporary password still in use). Employee portal logins and logins without a role get a plain 403.", { message: "This login has been deactivated. Please contact your administrator.", code: "ACCOUNT_DISABLED" }),
  ForbiddenWrite: errorResponse("Not allowed. `code` is DEMO_READ_ONLY (the demo viewer cannot change anything), ADMIN_REQUIRED, ACCOUNT_DISABLED or PASSWORD_CHANGE_REQUIRED.", { message: "Demo mode is read-only. Changes are disabled for the demo account.", code: "DEMO_READ_ONLY" }),
  ForbiddenAdmin: errorResponse("Administrators only. `code` is ADMIN_REQUIRED (HR), DEMO_READ_ONLY (viewer), ACCOUNT_DISABLED or PASSWORD_CHANGE_REQUIRED.", { message: "Only administrators can do this.", code: "ADMIN_REQUIRED" }),
  ForbiddenAdminArea: errorResponse("Administrators only, reads included. `code` is ADMIN_REQUIRED (HR and viewer), ACCOUNT_DISABLED or PASSWORD_CHANGE_REQUIRED.", { message: "Only administrators can do this.", code: "ADMIN_REQUIRED" }),
  ForbiddenAudit: errorResponse("Administrators and the demo viewer only. HR gets `code: ADMIN_REQUIRED`; also ACCOUNT_DISABLED and PASSWORD_CHANGE_REQUIRED.", { message: "The audit log is only available to administrators.", code: "ADMIN_REQUIRED" }),
  ForbiddenPortal: errorResponse("Employee portal accounts only. `code` is NOT_EMPLOYEE, ACCOUNT_DISABLED or PASSWORD_CHANGE_REQUIRED.", { message: "This area is for employee portal accounts.", code: "NOT_EMPLOYEE" }),
  ForbiddenPortalWrite: errorResponse("Employee portal accounts only. As ForbiddenPortal, plus `code: DEMO_READ_ONLY` for the demo employee.", { message: "Demo mode is read-only. Changes are disabled for the demo account.", code: "DEMO_READ_ONLY" }),
  ForbiddenNotifications: errorResponse("Not allowed. `code` is ACCOUNT_DISABLED, PASSWORD_CHANGE_REQUIRED or (on changes) DEMO_READ_ONLY for the demo viewer and the demo employee. A login without a role gets a plain 403.", { message: "Demo mode is read-only. Changes are disabled for the demo account.", code: "DEMO_READ_ONLY" }),
  ForbiddenStaffSecurity: errorResponse("Staff logins only. `code` is NOT_STAFF, ACCOUNT_DISABLED, PASSWORD_CHANGE_REQUIRED or DEMO_READ_ONLY (the public demo account).", { message: "Two-factor sign-in is available for staff logins.", code: "NOT_STAFF" }),
};

const schemas = {
  Error: obj({ message: str({ description: "Human-readable explanation" }), code: str({ description: "Stable machine-readable reason, when there is one" }) }, ["message"]),
  Message: obj({ message: str() }, ["message"]),
  Notification: obj({
    id: uuid(), kind: str({ enum: ["leave_requested", "leave_decided", "run_locked", "payslip_ready"] }), title: str(), body: nullable(str()),
    link: nullable(str({ description: "App path to open, e.g. /leave", example: "/leave" })), entityType: nullable(str()), entityId: nullable(str()), readAt: nullable(dateTime()), createdAt: dateTime(),
  }, ["id", "kind", "title", "createdAt"]),
  NotificationList: obj({ items: arrayOf(ref("Notification")), total: { type: "integer" }, unread: { type: "integer" }, page: { type: "integer" }, pageSize: { type: "integer" }, available: { type: "boolean" } }, ["items", "total", "unread", "page", "pageSize", "available"]),
  NotificationPreferences: obj({ emailNotifications: { type: "boolean" }, emailPayslips: { type: "boolean" } }, ["emailNotifications", "emailPayslips"]),
  EmailStatus: obj({
    provider: str({ enum: ["brevo", "fake", "off"] }), isFake: { type: "boolean", description: "true = nothing is ever delivered (demo / test mode)" }, configured: { type: "boolean" },
    senderName: str(), senderEmail: nullable(str()), dailyLimit: { type: "integer" }, sentToday: { type: "integer" },
    counts: obj({ queued: { type: "integer" }, sending: { type: "integer" }, sent: { type: "integer" }, failed: { type: "integer" } }),
    available: { type: "boolean", description: "false until migration 011 has been run" },
  }, ["provider", "isFake", "configured", "dailyLimit", "sentToday", "counts", "available"]),
  EmailJob: obj({
    id: uuid(), kind: str({ enum: ["payslip", "notification", "test"] }), status: str({ enum: ["queued", "sending", "sent", "failed"] }),
    runId: nullable(uuid()), period: nullable(str()), employeeId: nullable(uuid()), toEmail: nullable(str()), toName: nullable(str()), subject: str(),
    attempts: { type: "integer", description: "More than 1 means it was retried" }, maxAttempts: { type: "integer" }, nextAttemptAt: nullable(dateTime()), lastError: nullable(str()),
    provider: nullable(str({ enum: ["brevo", "fake"] })), sentAt: nullable(dateTime()), createdAt: dateTime(), queuedBy: nullable(str()),
    hasPreview: { type: "boolean", description: "Lists only" }, preview: nullable(obj({ subject: str(), text: str(), attachments: arrayOf(obj({ name: str(), bytes: { type: "integer" } })) })),
  }, ["id", "kind", "status", "subject", "attempts"]),
  PayslipEmailStatus: obj({
    run: obj({ id: uuid(), period: str(), status: str({ enum: ["draft", "locked"] }) }),
    mail: ref("EmailStatus"),
    summary: nullable(obj({ total: { type: "integer" }, sent: { type: "integer" }, queued: { type: "integer" }, sending: { type: "integer" }, failed: { type: "integer" }, notSent: { type: "integer" }, noEmail: { type: "integer" }, optedOut: { type: "integer" } })),
    employees: arrayOf(obj({
      employeeId: nullable(uuid()), employeeNumber: str(), employeeName: str(), email: nullable(str()), state: str({ enum: ["sent", "queued", "sending", "failed", "not_sent", "no_email", "opted_out"] }),
      jobId: nullable(uuid()), attempts: { type: "integer" }, lastError: nullable(str()), sentAt: nullable(dateTime()), provider: nullable(str()),
    })),
  }, ["run", "mail", "summary", "employees"]),
  PayslipEmailResult: obj({
    queued: { type: "integer" }, alreadySent: { type: "integer" }, alreadyQueued: { type: "integer" }, noEmail: { type: "integer" }, optedOut: { type: "integer" },
    batchId: nullable(uuid()), message: str(),
  }, ["queued", "alreadySent", "alreadyQueued", "noEmail", "optedOut"]),
  TestEmailResult: obj({ ok: { type: "boolean" }, provider: str(), isFake: { type: "boolean" }, to: str(), messageId: nullable(str()), preview: obj({ subject: str(), text: str() }) }, ["ok", "provider", "isFake", "to"]),
  PageMeta: obj({ total: { type: "integer" }, page: { type: "integer" }, pageSize: { type: "integer" }, pages: { type: "integer" } }, ["total", "page", "pageSize", "pages"], { description: "Paging fields (the rows are in `items`)" }),
  BulkResult: obj({
    action: str(), requested: { type: "integer" }, message: str(),
    succeeded: arrayOf(obj({ id: uuid(), label: str() })),
    skipped: arrayOf(obj({ id: uuid(), label: str(), reason: str(), code: str({ description: "For example NO_CHANGE, IN_USE, ACTIVE, FAILED" }) })),
  }),

  RegisterInput: obj({ email: str({ format: "email", maxLength: 254 }), password: str({ minLength: 8, maxLength: 72 }), fullName: str({ maxLength: 100 }), role: str({ maxLength: 20 }) }, ["email", "password", "fullName"]),
  LoginInput: obj({ email: str({ maxLength: 254 }), password: str({ maxLength: 72 }) }, ["email", "password"]),
  LoginSuccess: obj({ message: str({ example: "Login successful" }), user: obj({ id: uuid(), email: str() }) }),
  MfaRequired: obj({ mfaRequired: { type: "boolean", enum: [true] }, mfaToken: str({ description: "Valid for 5 minutes" }), message: str() }, ["mfaRequired", "mfaToken"]),
  ChangePasswordInput: obj({ currentPassword: str({ maxLength: 72 }), newPassword: str({ minLength: 8, maxLength: 72 }) }, ["currentPassword", "newPassword"]),
  CurrentPasswordInput: obj({ currentPassword: str({ maxLength: 72 }) }, ["currentPassword"]),
  Permissions: obj(
    Object.fromEntries(["view", "write", "editTaxRules", "lockPayroll", "viewAuditLog", "manageUsers"].map((k) => [k, { type: "boolean" }])),
    [], { description: "What this login may do. The server enforces it on every request; the app uses it only to hide or disable controls." }
  ),
  Company: obj({
    id: uuid(), name: str(), legalName: nullable(str()), country: nullable(str()), address: nullable(str()),
    currency: str({ description: "ISO 4217 base currency", example: "NGN" }), locale: str({ example: "en-NG" }),
    decimals: { type: "integer", description: "Decimals of the currency (JPY 0, USD 2)" }, isActive: { type: "boolean" },
    role: nullable(str({ enum: ["admin", "hr", "viewer", "employee"] })), membershipActive: nullable({ type: "boolean" }), permissions: nullable(ref("Permissions")),
  }, ["id", "name", "currency", "locale"]),
  CompanyInput: obj({
    name: str({ maxLength: 100 }), legalName: nullable(str({ maxLength: 150 })), country: nullable(str({ maxLength: 100 })), address: nullable(str({ maxLength: 300 })),
    currency: str({ minLength: 3, maxLength: 3, example: "USD", description: "Required when creating" }), locale: str({ example: "en-US" }),
  }, ["name"]),
  ExchangeRates: obj({
    currency: str(), note: str(),
    rates: arrayOf(obj({ currency: str(), rate: { type: "number" }, updatedAt: nullable(dateTime()), updatedBy: nullable(str()) }, ["currency", "rate"])),
  }, ["currency", "rates"]),
  CompaniesOverview: obj({
    currency: str(), period: str(), totals: freeform("gross, tax, totalDeductions, net, employer in the reporting currency"),
    activeEmployees: { type: "integer" }, missingRates: arrayOf(uuid()), note: str(),
    companies: arrayOf(obj({
      id: uuid(), name: str(), currency: str(), locale: str(), role: str(), activeEmployees: { type: "integer" },
      run: nullable(freeform("The run of that period in the company's own currency")), rate: nullable({ type: "number" }),
      rateSource: str({ enum: ["same", "locked", "current", "missing"] }), converted: nullable(freeform("Totals in the reporting currency")),
    })),
  }, ["currency", "period", "companies", "totals"]),
  CurrentUser: obj({
    id: uuid(), email: str(), role: str({ enum: [...STAFF, "employee", "user"] }), permissions: ref("Permissions"),
    fullName: nullable(str()), twoFactorEnabled: { type: "boolean" }, mustChangePassword: { type: "boolean" },
    isDemo: { type: "boolean" }, employee: freeform("Employee portal logins only: id, number and name"),
    company: nullable(ref("Company")), companies: arrayOf(ref("Company")),
  }),

  Position: obj({ id: uuid(), title: str(), department: nullable(str()), employeeCount: { type: "integer" }, createdAt: dateTime(), updatedAt: dateTime() }),
  PositionInput: obj({ title: str({ maxLength: 100 }), department: nullable(str({ maxLength: 100 })) }, ["title"]),
  Employee: obj({
    id: uuid(), employeeNumber: str(), firstName: str(), lastName: str(), email: nullable(str()), phone: nullable(str()),
    position: nullable(ref("Position")), hireDate: date(), isActive: { type: "boolean" }, baseSalary: money(), taxRate: percent(),
    createdAt: dateTime(), updatedAt: dateTime(),
  }),
  EmployeeInput: obj({
    employeeNumber: str({ maxLength: 50 }), firstName: str({ maxLength: 100 }), lastName: str({ maxLength: 100 }),
    email: nullable(str({ format: "email", maxLength: 254 })), phone: nullable(str({ maxLength: 30 })),
    position: nullable(uuid({ description: "Position id" })), hireDate: date(), isActive: { type: "boolean" },
    baseSalary: money(), taxRate: percent({ description: "Used by the employee_rate tax method" }),
  }, ["employeeNumber", "firstName", "lastName"]),
  DeductionType: obj({ id: uuid(), name: str(), description: nullable(str()), defaultPercentage: percent(), isActive: { type: "boolean" }, usageCount: { type: "integer" }, createdAt: dateTime(), updatedAt: dateTime() }),
  DeductionTypeInput: obj({ name: str({ maxLength: 100 }), description: nullable(str({ maxLength: 500 })), defaultPercentage: percent(), isActive: { type: "boolean" } }, ["name"]),
  EmployeeDeduction: obj({ id: uuid(), employee: uuid(), deductionType: ref("DeductionType"), percentage: percent(), startDate: date(), endDate: nullable(date()), isActive: { type: "boolean" } }),
  EmployeeDeductionInput: obj({ deductionType: uuid({ description: "Deduction type id" }), percentage: percent(), startDate: date(), endDate: nullable(date()) }, ["deductionType", "percentage"]),
  SalaryHistory: obj({ id: uuid(), employee: uuid(), previousSalary: nullable(money()), newSalary: money(), effectiveDate: date(), reason: nullable(str()), createdAt: dateTime() }),
  SalaryHistoryInput: obj({ newSalary: money(), effectiveDate: date(), reason: nullable(str({ maxLength: 500 })) }, ["newSalary"]),

  ImportRequest: obj({
    fileName: str({ maxLength: 200 }),
    rows: { ...arrayOf({ type: "object", additionalProperties: true, description: "One spreadsheet row, as read by the browser" }), minItems: 1, maxItems: IMPORT_MAX_ROWS },
    options: obj({ onExisting: str({ enum: ["skip", "update"], default: "skip" }), onError: str({ enum: ["skip", "stop"], default: "skip" }) }),
  }, ["rows"]),
  ImportPreview: obj({ counts: freeform("How many rows would be created, updated, skipped or fail"), rows: arrayOf(freeform("Row number, status and message")) }),
  ImportResult: obj({ created: { type: "integer" }, updated: { type: "integer" }, skipped: { type: "integer" }, errors: { type: "integer" }, stopped: { type: "boolean" }, message: str(), rows: arrayOf(freeform("Row number, result and message")) }),

  PortalAccount: obj({ id: uuid(), email: str(), employeeId: uuid(), isActive: { type: "boolean" }, mustChangePassword: { type: "boolean" }, isDemo: { type: "boolean" }, lastLoginAt: nullable(dateTime()), createdAt: dateTime() }),
  PortalAccountInput: obj({ email: str({ format: "email", maxLength: 254, description: "Defaults to the employee's email" }), password: str({ minLength: 8, maxLength: 72, description: "Generated when omitted" }) }),

  LeaveType: obj({ id: uuid(), name: str(), isPaid: { type: "boolean" }, defaultDays: nullable({ type: "integer", description: "Yearly allowance; null means no limit" }), isActive: { type: "boolean" } }),
  LeaveTypeInput: obj({ name: str({ maxLength: 100 }), isPaid: { type: "boolean" }, defaultDays: nullable({ type: "integer", minimum: 0, maximum: 366 }), isActive: { type: "boolean" } }, ["name"]),
  LeaveRequest: obj({
    id: uuid(), employeeId: uuid(), leaveTypeId: uuid(), startDate: date(), endDate: date(), days: { type: "number" }, reason: nullable(str()),
    status: str({ enum: ["pending", "approved", "rejected"] }), decidedAt: nullable(dateTime()), decidedBy: nullable(str()), decisionNote: nullable(str()),
  }),
  LeaveRequestInput: obj({
    employeeId: uuid(), leaveTypeId: uuid(), startDate: date(), endDate: date(), reason: nullable(str({ maxLength: 500 })),
    status: str({ enum: ["pending", "approved"], description: "Staff may record a request as already approved" }),
  }, ["employeeId", "leaveTypeId", "startDate", "endDate"]),
  LeaveDecisionInput: obj({ note: nullable(str({ maxLength: 500 })) }),
  AttendanceMarkInput: obj({
    employeeIds: { ...arrayOf(uuid()), minItems: 1 }, dates: { ...arrayOf(date()), minItems: 1 },
    status: str({ enum: ["present", "absent", "late", "clear"] }), onlyEmpty: { type: "boolean", description: "Fill blanks only; never overwrite a mark" },
  }, ["employeeIds", "dates", "status"]),

  PayrollRun: obj({
    id: uuid(), period: str({ example: "2026-03" }), status: str({ enum: ["draft", "locked"] }), employeeCount: { type: "integer" },
    totals: obj({ gross: { type: "number" }, tax: { type: "number" }, totalDeductions: { type: "number" }, net: { type: "number" }, attendanceDeduction: { type: "number" }, employer: { type: "number" } }),
    rules: nullable(freeform("A copy of the tax rule set the run was made under")),
    createdBy: nullable(str()), lockedAt: nullable(dateTime()), lockedBy: nullable(str()), createdAt: dateTime(),
  }),
  PayrollLine: obj({
    id: uuid(), employeeId: uuid(), employeeNumber: str(), employeeName: str(), positionTitle: nullable(str()), department: nullable(str()),
    gross: { type: "number" }, tax: { type: "number" }, attendanceDeduction: { type: "number" }, totalDeductions: { type: "number" },
    employerTotal: { type: "number" }, net: { type: "number" },
    deductions: arrayOf(obj({ name: str(), kind: str(), percentage: nullable({ type: "number" }), amount: { type: "number" } })),
  }),
  PayrollSummary: obj({ period: str(), locked: { type: "boolean" }, rows: arrayOf(freeform("One row per employee")), totals: freeform("Exact totals summed in cents") }),

  TaxBracket: obj({ from: { type: "number", minimum: 0 }, to: nullable({ type: "number" }), rate: percent() }, ["from", "rate"], { description: "A band of annual taxable income. `to` is null for the last band." }),
  TaxContribution: obj({
    name: str({ maxLength: 100 }), type: str({ enum: CONTRIBUTION_TYPES }), employeeValue: { type: "number", minimum: 0 }, employerValue: { type: "number", minimum: 0 },
    baseCap: nullable({ type: "number", minimum: 0.01, description: "Monthly cap (percentage type only)" }), reducesTaxableIncome: { type: "boolean" },
  }, ["name"]),
  TaxRuleSetInput: obj({
    name: str({ maxLength: 100 }), description: nullable(str({ maxLength: 500 })), effectiveFrom: date(), isActive: { type: "boolean" },
    taxMethod: str({ enum: TAX_METHODS }), flatRate: percent(), annualAllowance: { type: "number", minimum: 0 },
    brackets: arrayOf(ref("TaxBracket")), contributions: arrayOf(ref("TaxContribution")),
  }, ["name", "effectiveFrom"], { description: "Country-neutral: nothing about any one country is built in." }),
  TaxRuleSet: { allOf: [ref("TaxRuleSetInput"), obj({ id: uuid(), isExample: { type: "boolean" }, presetKey: nullable(str()), createdAt: dateTime(), updatedAt: dateTime() })] },

  AuditEntry: obj({
    id: uuid(), createdAt: dateTime(), actorId: nullable(uuid()), actorEmail: nullable(str()), actorRole: nullable(str()), action: str({ example: "employee.update" }),
    entityType: str(), entityId: nullable(str()), entityLabel: nullable(str()), employeeId: nullable(uuid()), summary: str(),
    changes: nullable(freeform("Field by field: from and to")), metadata: nullable(freeform("Extra details")),
  }),
  AuditPage: obj({ items: arrayOf(ref("AuditEntry")), total: { type: "integer" }, page: { type: "integer" }, pageSize: { type: "integer" }, pages: { type: "integer" } }),

  StaffUser: obj({
    id: uuid(), email: str(), fullName: nullable(str()), role: str({ enum: ASSIGNABLE_ROLES }), isActive: { type: "boolean" },
    mustChangePassword: { type: "boolean" }, twoFactorEnabled: { type: "boolean" }, lastLoginAt: nullable(dateTime()), isSelf: { type: "boolean" }, isDemo: { type: "boolean" },
  }),
  InviteInput: obj({ fullName: str({ maxLength: 100 }), email: str({ format: "email", maxLength: 254 }), role: str({ enum: ASSIGNABLE_ROLES }) }, ["fullName", "email", "role"]),
};

// ---------------------------------------------------------------- the document

const spec = {
  openapi: "3.0.3",
  info: {
    title: "Payroll Pro API",
    version: "1.0.0",
    description: [
      "REST API behind Payroll Pro, a small-business payroll app (employees, deductions, tax rules, leave, attendance, locked payroll runs, an audit log and an employee self-service portal).",
      "",
      "## Signing in",
      "Sign in with `POST /auth/login` (or the passwordless read-only `POST /auth/demo`). The server answers with an HTTP-only cookie named `token`; every other call needs that cookie. In production the cookie is `SameSite=None; Secure` because the app and the API live on different sites.",
      "",
      "## Who can do what",
      "Every operation lists its allowed roles (`x-roles`): **admin**, **hr**, **viewer** (the read-only demo) and **employee** (portal). The server decides from the database on every request, never from the cookie, so a role change takes effect immediately.",
      "",
      "## Errors",
      "Errors are JSON: `{ \"message\": \"...\", \"code\": \"...\" }`. `code` is present when the app needs to tell cases apart, for example `ADMIN_REQUIRED`, `DEMO_READ_ONLY`, `ACCOUNT_DISABLED`, `PASSWORD_CHANGE_REQUIRED`, `RUN_EXISTS`, `PERIOD_LOCKED`.",
      "",
      "## Rate limits",
      "Everything under `/api` is rate limited (300 requests a minute per address), sign-in and other sensitive routes much tighter. Over the limit the answer is `429` with a `Retry-After` header.",
      "",
      "## Trying it here",
      "This page can run **GET** requests. Write requests are intentionally not sent from the docs page: the server's cross-site request guard only accepts changing requests that come from the real app. The sign-in cookie has to exist in this browser for GET requests to succeed (sign in to the app, or call the demo sign-in from a REST client).",
    ].join("\n"),
    license: { name: "MIT", url: "https://opensource.org/licenses/MIT" },
  },
  servers: [{ url: "/api", description: "This server" }],
  tags: [
    { name: "Auth", description: "Sign in, sign out, current user, password" },
    { name: "Two-factor", description: "Optional authenticator-app (TOTP) sign-in for staff" },
    { name: "Employees", description: "Employee records, bulk actions and file import" },
    { name: "Positions", description: "Job positions" },
    { name: "Deductions", description: "Deduction types and what each employee pays" },
    { name: "Salary history", description: "Salary changes over time" },
    { name: "Payroll", description: "Live payroll numbers for a month" },
    { name: "Payroll runs", description: "Draft and locked monthly payroll runs" },
    { name: "Tax rules", description: "Country-neutral tax brackets and statutory deductions" },
    { name: "Leave", description: "Leave types, requests, balances" },
    { name: "Attendance", description: "Daily attendance marks" },
    { name: "Audit log", description: "Append-only record of every change" },
    { name: "Users", description: "Staff logins and roles (administrators)" },
    { name: "Employee portal accounts", description: "Managing an employee's own login (staff side)" },
    { name: "Employee portal", description: "Self-service for signed-in employees" },
    { name: "Email", description: "Emailing payslips (Brevo, or the fake demo sender) and the send log" },
    { name: "Companies", description: "Companies, base currency and exchange rates. The active company is sent as the X-Company-Id header." },
    { name: "Notifications", description: "Each login's own bell: leave requests, approvals, locked runs, new payslips, and email settings" },
  ],
  paths,
  components: {
    securitySchemes: { cookieAuth: { type: "apiKey", in: "cookie", name: "token", description: "HTTP-only cookie set by the sign-in routes" } },
    parameters: {
      CompanyId: {
        name: "X-Company-Id", in: "header", required: false, schema: uuid(),
        description: "The active company. Needed when the login belongs to several companies (400 COMPANY_REQUIRED without it); 403 COMPANY_FORBIDDEN when the login is not a member. With a single company it can be left out.",
      },
    },
    responses,
    schemas,
  },
};

export default spec;
