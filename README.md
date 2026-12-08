# Payroll Pro

A small admin payroll system: manage employees, positions and deduction types, track salary history, and see monthly and yearly (13-month) payroll with tax and deductions. Download a PDF payslip per employee and export CSVs.

Built as a free-to-run portfolio project (Supabase free tier + open-source libraries only).

## Features

- Admin login with a JWT in an httpOnly cookie
- First-run sign-up page that creates the first admin account
- Employees: add, edit, deactivate / reactivate, delete (inactive only), search
- Positions and deduction types: add, edit, delete (blocked while in use)
- Per-employee percentage deductions with start and end dates
- Salary history: the employee's current salary always follows the latest effective record
- Payroll calculated on the server in whole cents (tax, deductions in effect for the month, 13-month year)
- PDF payslip per employee and month, CSV export of employees and of the payroll summary
- Payroll runs: run payroll for a month, review the draft, then lock it. A locked run keeps every payslip figure forever (see Payroll runs below)
- Leave and attendance: leave types, requests with approve / reject, yearly balances, a daily attendance register, and a pay deduction for unpaid leave and unexcused absences (see Leave and attendance below)
- Search, filters, sorting and pagination on every list, with URL-based state, plus admin-only bulk actions (see Lists and bulk actions below)
- Dashboard with headcount, payroll and tax totals, and charts that use locked run figures for locked months

## Tech stack

| Layer | Tools |
|---|---|
| Client | React 19, Vite, React Router, TanStack Query, axios, sonner toasts, jsPDF |
| Server | Node.js, Express 5, supabase-js, jsonwebtoken, bcryptjs |
| Database | Supabase (Postgres) with Row Level Security enabled |
| Tests | `node:test` (built in, no extra packages) |

## Architecture

```
client/  React app  ->  axios (cookie)  ->  server/  Express API  ->  Supabase (service-role key)
```

- `server/src/routes` -> `controllers` -> `models` (data access through supabase-js) -> Supabase.
- Models return JSON in camelCase with `_id`, so the client sees a stable shape.
- `server/src/utils/payrollMath.js` and `salaryHistoryMath.js` are pure functions with unit tests.
- Row Level Security is on for every table with no policies, so the public Supabase keys cannot read payroll data. Only the server, with the secret service-role key, can.

## Setup

### 1. Supabase

1. Create a free project at <https://supabase.com>.
2. Open **SQL Editor** and run, in order:
   1. `server/supabase/migrations/001_init_schema.sql`
   2. `server/supabase/migrations/002_grants.sql` (safe to run even though 001 already includes the grants)
   3. `server/supabase/migrations/003_viewer_role.sql` (read-only demo role)
   4. `server/supabase/migrations/004_payroll_runs.sql` (payroll runs; **required** for the Payroll Runs page)
   5. `server/supabase/migrations/006_employee_portal.sql` (employee portal; needed to create employee logins)
3. In **Project Settings -> API** copy the **Project URL**.
4. In **Project Settings -> API Keys** reveal the **secret / service_role** key. It is for the server only; never put it in `client/` or commit it.

### 2. Server

```bash
cd server
cp .env.example .env     # then fill in the values
npm install
npm run dev              # http://localhost:8000
```

`server/.env`:

| Variable | Meaning |
|---|---|
| `SUPABASE_URL` | Project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | secret / service_role key (the server refuses to start with a public key) |
| `JWT_SECRET` | long random string, e.g. `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
| `CLIENT_URL` | origin of the React app, `http://localhost:5173` locally (used for CORS) |
| `PORT` | optional, default 8000 |
| `PAYROLL_MONTHS_PER_YEAR` | optional, default 13 |

### 3. Client

```bash
cd client
cp .env.example .env     # VITE_API_URL=http://localhost:8000/api
npm install
npm run dev              # http://localhost:5173
```

### 4. First admin

Open `http://localhost:5173/register` (also linked from the login page) and create your account. Sign-up is open **only while no users exist**; the first account becomes the admin. After that, `POST /api/auth/register` requires a logged-in admin.

## Scripts

| Where | Command | What it does |
|---|---|---|
| `server/` | `npm run dev` | start with auto-reload |
| `server/` | `npm start` | start |
| `server/` | `npm run seed` | add demo data (see Demo data above) |
| `server/` | `npm run create-demo-user` | create the read-only demo account (see Read-only demo login) |
| `server/` | `npm run create-demo-employee` | create the read-only employee portal demo account (see Employee portal) |
| `server/` | `npm test` | run the unit and API tests, including payroll runs against an in-memory fake Supabase (no database needed) |
| `client/` | `npm run dev` | Vite dev server |
| `client/` | `npm test` | run the form-validation, CSV, chart and payroll-run helper tests |
| `client/` | `npm run build` | production build |
| `client/` | `npm run lint` | ESLint |

## Demo data (seed script)

Fills the database with fake but realistic data so every screen has something to show: 34 Nigerian-named employees (28 active, 6 inactive), 10 positions, 7 deduction types, deductions with varied start and end dates, and salary history with raises over time (one raise is dated in the future).

```bash
cd server
npm run seed                 # add the demo data (safe to run again, never duplicates)
npm run seed -- --reset      # delete the demo data, then create it again
npm run seed -- --clean      # delete the demo data only
```

- It uses the service-role key from `server/.env`, prints which Supabase project it will touch, and asks you to type `yes` (or pass `--yes`). If your deployed site uses the same project, it will show the demo data too.
- It refuses to run when `NODE_ENV=production` unless you add `--allow-production`.
- Demo employees are numbered `EMP-1001` to `EMP-1034` and have `@example.com` emails. `--reset` and `--clean` remove only employees that match both (with their deductions and salary history), plus the demo positions and deduction types if nothing else uses them. If a real employee already has one of those numbers, the seed stops instead of overwriting them. Your admin account and your own data are never touched.
- If you ran the first version of the script (employees numbered `SEED-0001` and up), just run `npm run seed -- --reset` (or `--clean`). Every run also removes those old `SEED-` employees, so nothing is duplicated.
- The data goes through the same validation rules as the API (`utils/schemas.js`). Deductions are percentages only, because that is what the app supports.

## Read-only demo login

The login page has a **Try the demo** button. It signs a visitor in as a read-only `viewer` account, with no password, so people can explore the app without being able to change anything.

- **Enforced on the server.** Every create, update and delete route returns `403` with the message "Demo mode is read-only..." for the viewer role (the client shows it as a toast). Reads, payslip downloads and CSV export still work. The client also hides the add, edit and delete controls and shows a "Demo mode: read-only" banner.
- The button only ever signs in the account named by `DEMO_USER_EMAIL` (default `demo@payrollpro.example`), and only if it has the `viewer` role, so it can never open an admin account. Demo sessions last 2 hours. The real admin login and the closed `/register` behaviour are unchanged.

One-time setup:

1. Run `server/supabase/migrations/003_viewer_role.sql` in the Supabase SQL editor (it only widens the allowed role values; no data changes).
2. `cd server && npm run create-demo-user`. It uses the keys in `server/.env`, creates the account with a random password that is never shown, and is safe to run again. It refuses to touch an admin account.
3. Make sure the deployed server has the updated code. No new environment variables are needed (`DEMO_USER_EMAIL` is optional).

## API summary

All routes are under `/api`. Everything except login, logout, demo login and first-run register needs a logged-in user. **GET** routes accept an admin or the read-only demo viewer; every other method needs an **admin**.

| Method | Path | Notes |
|---|---|---|
| POST | `/auth/register` | open only while no users exist |
| POST | `/auth/login`, `/auth/logout` | public |
| POST | `/auth/demo` | public; signs in the read-only demo viewer, 404 if not set up |
| GET | `/auth/me` | any logged-in user |
| GET, POST | `/employees` | |
| GET, PUT, DELETE | `/employees/:id` | DELETE only for inactive employees; PUT ignores salary |
| GET, POST | `/employees/:id/deductions` | |
| GET, POST | `/employees/:id/salary-history` | server computes previous salary |
| PUT | `/employees/:id/salary-history/:historyId` | |
| GET, POST | `/positions`; PUT, DELETE `/positions/:id` | DELETE blocked while employees use it |
| GET, POST | `/deduction-types`; PUT, DELETE `/deduction-types/:id` | DELETE blocked while in use |
| GET, POST | `/leave/types`; PUT, DELETE `/leave/types/:id` | DELETE blocked while requests use it |
| GET, POST | `/leave/requests` | GET filters: `status`, `employeeId`, `leaveTypeId`, `from`, `to`. POST may send `status: "approved"` to record agreed leave |
| PUT, DELETE | `/leave/requests/:id` | PUT only while pending |
| POST | `/leave/requests/:id/approve`, `/reject` | pending only (409 otherwise); optional `{ note }` |
| GET | `/leave/balances?year=YYYY`, `/leave/summary` | per employee and type; dashboard numbers (pending, on leave today) |
| GET | `/attendance?month=YYYY-MM` | the month's register: a cell per employee and working day, plus summaries |
| POST | `/attendance/mark` | `{ employeeIds, dates, status: present\|late\|absent\|clear, onlyEmpty? }` |
| GET | `/payroll?period=YYYY-MM` | summary for all active employees; for a locked month it is the run's saved figures (`source: "locked"`) |
| GET | `/payroll/:id?period=YYYY-MM` | one employee, defaults to the current month; `source` is `"locked"` (stored snapshot) or `"live"` (preview) |
| GET | `/payroll/payslips?period=YYYY-MM` | every payslip of a month for the bulk PDF: locked run snapshot, or live draft preview (nothing saved) |
| GET | `/payroll/runs`; GET `/payroll/runs/:id` | list of runs; one run with every payslip line (viewer allowed) |
| POST | `/payroll/runs` | `{ period: "YYYY-MM" }` creates a draft; 409 if that month already has a run; 400 for a future month |
| POST | `/payroll/runs/:id/recalculate` | draft only (409 if locked) |
| POST | `/payroll/runs/:id/lock` | draft -> locked, permanent (409 if already locked) |
| DELETE | `/payroll/runs/:id` | draft only (409 if locked) |

## Payroll runs

**Payroll Runs** in the sidebar. An admin picks a month and clicks **Run payroll**:

1. **Draft.** The server calculates every active employee's payslip with the same maths as the live payslip (whole cents, deductions in effect that month, salary in force at the end of the month) and saves it as a snapshot: employee name, number, position, department, tax rate, gross, each deduction, tax and net. Inactive employees, and people hired after the month, are left out and counted on the run. A draft can be **recalculated** (refreshed with today's data) or **deleted**.
2. **Lock.** After a confirm dialog that says it is permanent, the run becomes read-only. Nothing can recalculate, edit or delete it.
3. **Payslips never change.** For a locked month, payslips (employee page and the run page), the payroll summary and the dashboard chart read the saved snapshot, so later edits to salaries, deductions, tax rates, positions or even deleting the employee do not touch them. Months without a locked run stay live and are labelled **Draft preview** (the PDF says "DRAFT PREVIEW - NOT FINAL").
4. **History and exports.** The list shows every month with status and totals. A run page has per-employee lines, CSV export, one PDF with all payslips, and a PDF per employee.

How it is enforced:

- One run per month: a unique index on `period` plus a check in the API (409).
- **Locked means immutable in the database itself**: triggers in `004_payroll_runs.sql` reject any update or delete of a locked run or its lines, so it holds even if the API had a bug. The API also answers 409 up front.
- Run lines are plain copies with no foreign keys to employees, positions or users, so deleting those later cannot alter or remove a payslip.
- Only admins can create, recalculate, lock or delete (the read-only demo viewer gets 403 and the buttons are hidden); the viewer can look at runs and download payslips and CSV.
- RLS is on with no policies, like every other table.

Good to know: the run uses the salary in force at the **end** of the month from salary history, so a raise dated later in the same month is in the run but not in the "today" figure of a live preview. Run payroll when the month's data is final.

## Leave and attendance

The admin or HR person can record everything on the employees' behalf; employees can also send their own requests through the [Employee portal](#employee-portal). Run `server/supabase/migrations/005_leave_attendance.sql` in the Supabase SQL editor first. It adds leave types, leave requests, the attendance register and a few columns on payroll runs. It is safe to re-run and does not change any stored payroll figure.

**Leave** (sidebar): *Requests* (filter by status, employee and type; add, edit while pending, approve, reject with a note, delete), *Balances* (per employee and type for a year: used, pending, left) and *Leave types* (name, paid or unpaid, yearly allowance in working days or no limit). The migration creates Annual (20), Sick (12), Unpaid, Maternity (60) and Paternity (10) when the table is empty.

- A request counts **working days** only: Monday to Friday, minus any dates in `PAYROLL_HOLIDAYS`.
- Overlap check: a person cannot have two pending or approved requests on the same day (409). A rejected request frees its dates.
- Balance check: a request that would exceed the type's yearly allowance is refused (400), counting approved and pending days, per calendar year. Approval re-checks it.
- Only pending requests can be decided or edited. Approving or rejecting twice returns 409.

**Attendance** (sidebar): a month grid (a cell per employee and working day: present, late, absent) or a day-by-day list that works well on a phone. Tap cells, or a name (whole row) or date (whole column), then pick a status; **Fill blank days as present** fills every unmarked past day without overwriting anything. Days of **approved leave appear as leave automatically** and cannot be marked by hand. Weekends, holidays, days before hire and future days cannot be marked. A month with a locked payroll run cannot be changed (409).

**Pay impact.** For a month, `unpaid leave days + absent days` reduce pay:

- daily rate = monthly salary / working days of that month, rounded to the cent (so the payslip arithmetic is exact), deduction = daily rate x days, never more than the salary.
- Late counts as attended. Days not recorded cost nothing. Paid leave costs nothing. Pending and rejected requests cost nothing.
- Gross pay = salary minus that deduction, and tax and percentage deductions apply to the reduced gross.
- It appears as its own line, "Unpaid leave / absence deduction", on the payslip PDF, the employee page, the run page and in the CSV exports (with base pay and the day counts), and in the dashboard totals and the "Leave & Attendance" card.
- It flows into payroll runs: the snapshot stores the days, daily rate and deduction on every line. **Locked runs never change**: later leave, attendance or setting changes do not touch them, and runs locked before migration 005 simply read as "no deduction".

Settings in `server/.env` (all optional): `PAYROLL_ATTENDANCE_DEDUCTIONS=false` turns the deduction off; `PAYROLL_WORKING_DAYS_DIVISOR=22` divides by a fixed number instead of the month's actual working days; `PAYROLL_HOLIDAYS=2026-10-01,2026-12-25,2026-12-26` lists public holidays (not working days).

Limitations: whole days only (no half days), one yearly allowance per type (no per-employee overrides or carry-over), leave can also be approved for a locked month (the response says so and the locked payslips stay as they are), and yearly figures are the month x 13 as before, so a month with a deduction also annualises it.

The demo (read-only viewer) account can browse all of it; every write returns 403 and the controls are hidden. `npm run seed` also creates leave types, about 37 requests (approved, pending, rejected, two people away today, some unpaid leave last month) and three months of attendance.

## Lists and bulk actions

**List query parameters.** Every list endpoint accepts `q` (search, max 100 characters), the filters listed for that list, `sort` (`field` or `-field` for descending), `page` and `pageSize` (default 20, max 100). Unknown sort fields and bad values return 400. Send `page` or `pageSize` and you get `{ items, total, page, pageSize, pages }`; a page past the end returns the last page. Send neither and you get the plain array of all matching rows (the default sort is only applied in paged mode). That is how dropdowns, CSV exports and "select all matching" keep working. Filters, `q` and `sort` apply in both modes.

| List | Endpoint | Filters |
| --- | --- | --- |
| Employees | `GET /api/employees` | `status`, `positionId`, `department`, `hiredFrom`, `hiredTo` |
| Positions | `GET /api/positions` | `department`, `inUse` |
| Deduction types | `GET /api/deduction-types` | `status`, `inUse` |
| Leave requests, balances, types | `GET /api/leave/requests`, `/balances`, `/types` | requests: `status`, `employeeId`, `leaveTypeId`, `from`, `to`; balances: `low`; types: `status`, `paid` |
| Payroll runs | `GET /api/payroll/runs` | `status`, `from`, `to` |
| Run lines | `GET /api/payroll/runs/:id/lines` | `position`, `absence` |
| Employee deductions, salary history | per-employee endpoints | deductions: `status`; salary history: `from`, `to` |

The specs for each list (searchable fields, filters, sortable fields, default sort) live in `server/src/utils/listSpecs.js`, and the parser in `server/src/utils/listQuery.js`.

**Bulk actions (admin only).** `POST /api/employees/bulk`, `/positions/bulk`, `/deduction-types/bulk`, `/leave/requests/bulk` and `/payroll/runs/bulk` take `{ action, ids }` (up to 500 ids) or `{ action, matching: { q, ...filters } }` (up to 2000 rows; unknown keys are rejected). Rows that cannot take the action are skipped with a reason and are reported, for example a position that still has employees, or a locked payroll run. The response is `{ action, requested, succeeded, skipped, message }`, where `succeeded` lists the rows that changed and each `skipped` entry has `id`, `label`, `reason` and `code`. The demo viewer gets 403 and unauthenticated requests get 401.

| Area | Actions |
| --- | --- |
| Employees | `deactivate`, `activate`, `delete` (inactive only) |
| Leave requests | `approve`, `reject` (each row gets the same checks as a single decision) |
| Positions, deduction types | `delete` (blocked while in use) |
| Payroll runs | `delete` (drafts only; locked runs are always skipped) |

Export selected, selected payslips and run-line export are done in the browser from the selected rows, or from all matching rows when "select all matching" is used.

**Client toolkit.** `useListQuery` keeps the state in the URL (defaults are not written, other params such as `tab` are preserved, and a prefix such as `ded.` keeps two lists on one page apart). Typing in search is debounced 300 ms; other changes add history entries so back and forward work. `useListSelection` keeps selected rows across pages and has an "all matching" mode that resets when search or filters change. The pieces are in `client/src/components/list/` (toolbar, sortable headers, pagination, checkboxes, bulk bar, result dialog) and the pure logic is in `client/src/lib/listState.js`. Tables become stacked cards under 768px and the toolbar collapses behind a Filters button.

**Trade-off.** Filtering, sorting and paging run in memory on the server after the rows are loaded. This is fine for the thousands of rows a small business has, and keeps the Supabase queries simple, but it would need to move into SQL for a much larger dataset.

## Employee portal

Staff sign in with the same login form as admins and land in a separate, small portal: **Overview, My payslips, My leave, My attendance, My profile**. They never see admin pages.

**Setup.** Run `server/supabase/migrations/006_employee_portal.sql` in the Supabase SQL editor (it adds the `employee` role and an `employee_accounts` table linking one login to one employee; safe to re-run, changes no data). Needs migrations 001 to 005 first.

**Giving someone a login.** Open the employee in the admin app, then the *Employee portal login* card: *Create login*. Leave the password blank to generate a random temporary one. It is shown **once** in a dialog (only its bcrypt hash is stored; it is never logged). The employee must choose their own password at first sign-in. The same card lets an admin reset the password, disable or re-enable the login, or remove it. Deleting an employee removes their login too.

**What employees can do.** See their own payslips and download the branded PDF (only months with a **locked** payroll run; drafts and previews are never exposed), see leave balances and requests, send a leave request (pending until an admin approves; cancel while pending; same date, overlap and allowance rules as the admin side), see their own attendance for any month, see their profile and change their phone number and password.

**Security model.** All of it is enforced on the server. Every `/api/me/*` route runs `authMiddleware` then `portalAccess`, which checks in the database that the login has the `employee` role and an active account, and reads the employee id from that account. No route takes an employee id, and ids in the URL, query or body are ignored, so changing them cannot reach another person's data. Employees get `403` on every admin route (they have no admin or viewer role), logged-out requests get `401`, and disabling a login stops an already-issued session on the next request. The tests in `server/src/portal.api.test.js` cover this, including a check that the list of admin routes it tries stays complete.

**Endpoints** (employee role only): `GET /api/me`, `PUT /api/me/profile` (phone only), `POST /api/me/password`, `GET /api/me/payslips`, `GET /api/me/payslips/:period`, `GET /api/me/leave/types|balances|requests`, `POST /api/me/leave/requests`, `DELETE /api/me/leave/requests/:id` (pending only), `GET /api/me/attendance?month=`. Admin: `GET|POST|PUT|DELETE /api/employees/:id/portal-account` and `POST .../reset-password`.

**"Try the employee portal" demo button.** 1) Run `npm run seed` in `server/` (it also locks payroll runs for the last three full months, so there are payslips). 2) Run `npm run create-demo-employee`. It links a read-only demo login (`DEMO_EMPLOYEE_EMAIL`, default `demo.employee@payrollpro.example`) to a demo-data employee (email ending `@example.com`, so a real employee can never be exposed); optionally pick one with `DEMO_EMPLOYEE_NUMBER`. The password is random and never shown; the button signs in without one. The server refuses every change for this account (`403`, code `DEMO_READ_ONLY`).

Locked payroll runs cannot be deleted, so `npm run seed -- --reset` leaves them. Demo employees get stable ids, so the payslips still belong to them after a reset.

## Branded payslips

Payslip PDFs have a header with the company logo and name, the pay period, an employee details box, earnings and deductions tables, a highlighted net pay, and a footer with the generated date (and "Page x of y" in bulk files). Colours match the app (navy and gold). Payslips that are not from a locked run carry a "DRAFT PREVIEW - NOT FINAL" banner and watermark.

**Bulk download, one PDF with a payslip per page.** Available from:
- a run's page ("All payslips (PDF)", locked or draft run),
- **Payroll Runs** (month picker, "All payslips for this month"),
- **Employees** (next to the payroll CSV export, uses the same month picker).

For a locked month the pages come from the saved snapshot. For any other month (with or without a draft run) they are calculated live and marked as a draft preview, without saving anything. The read-only demo viewer can download too. A ZIP of separate PDFs is not offered, to avoid another dependency.

**Use your own company logo and name.** Everything lives in `client/src/lib/brand.js`:
1. Put your logo in `client/public/`, for example `company-logo.png` (SVG, PNG or JPG; a transparent or white background looks best because the header is light).
2. In `client/.env` set `VITE_COMPANY_LOGO=/company-logo.png` and `VITE_COMPANY_NAME=Your Company Ltd`, then restart `npm run dev` (on Vercel, add the same two variables and redeploy).
3. Without those variables it uses the PayrollPro logo and name. The original logo file is never modified.

The PDF colours (`navy`, `gold`) are also in `brand.js`.

## Validation

Every create and update route validates its body on the server (`server/src/utils/schemas.js`): types, required fields, lengths, email format, non-negative money with at most 2 decimals, percentages from 0 to 100, and real calendar dates. Failures return HTTP 400 with a readable `message` that the client shows in a toast. The forms check the same rules first (`client/src/lib/validation.js`).

## Payroll rules

- Money is computed in integer cents and rounded per line to the nearest cent.
- Tax = salary x tax rate. A deduction applies to a month only if it is active and its start/end dates overlap that month.
- Yearly figures = monthly x `PAYROLL_MONTHS_PER_YEAR` (13), using that month's deductions.
- Payslips and summaries use the employee's **current** salary and tax rate, even for past months.

## Known limitations

- No rate limit on login or security-header middleware; add `express-rate-limit` and `helmet` (and set Express `trust proxy` correctly) before exposing it widely.
- Creating a salary record and syncing the employee's salary are two database calls, not one transaction.
- A salary change dated "today" in a timezone ahead of UTC can count as future-dated for a few hours.

## Deployment (free tiers)

Free plans and limits change, so check each provider's current terms.

- **Database:** the same Supabase project (free plan).
- **API:** any free Node host (for example Render or a similar service). Set the same variables as `server/.env`, plus `NODE_ENV=production` and `CLIENT_URL` to the exact URL of the deployed client.
- **Client:** any free static host (for example Netlify, Vercel or Cloudflare Pages). Set `VITE_API_URL` to the deployed API URL ending in `/api` at build time.
- Cookies: in production the login cookie is `SameSite=None; Secure` (HTTPS required). Some browsers block third-party cookies; if login does not stick, put the client and API on subdomains of one domain.

## Project layout

```
client/src/{pages,components,contexts,lib,services,styles}
server/src/{routes,controllers,models,middleware,utils,config}
server/supabase/migrations/   SQL for the Supabase SQL editor
```
