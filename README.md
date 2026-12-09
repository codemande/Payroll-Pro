<div align="center">

<img src="client/public/payrollpro-icon.svg" alt="Payroll Pro logo" width="72" height="72" />

# Payroll Pro

**Small-business payroll for Nigeria-focused teams.** Payroll runs that lock, branded payslips, leave and attendance, an employee self-service portal, dashboard charts, dark mode, and a layout that works on a phone.

[![CI](https://github.com/codemande/Payroll-Pro/actions/workflows/ci.yml/badge.svg)](https://github.com/codemande/Payroll-Pro/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE)
![Node.js](https://img.shields.io/badge/Node.js-22-339933?logo=nodedotjs&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-8-646CFF?logo=vite&logoColor=white)
![Express](https://img.shields.io/badge/Express-5-000000?logo=express&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-Postgres-3FCF8E?logo=supabase&logoColor=white)

[Live demo](https://payroll-pro-lilac.vercel.app/) · [Features](#features) · [Getting started](#getting-started) · [API](#api-overview) · [Deployment](#deployment)

</div>

<p align="center"><img src="docs/screenshots/dashboard.png" alt="Payroll Pro dashboard" width="900" /></p>

<p align="center">
  <a href="https://youtu.be/S3TgLEi91zk"><img src="https://img.youtube.com/vi/S3TgLEi91zk/maxresdefault.jpg" alt="Watch the Payroll Pro walkthrough video on YouTube" width="560" /></a><br />
  <sub>▶ <a href="https://youtu.be/S3TgLEi91zk"><b>Watch the walkthrough</b></a>: sign in, add an employee, run and lock payroll, payslips, leave, audit log, companies and the employee portal</sub>
</p>

## Table of contents

1. [Live demo](#live-demo)
2. [Features](#features)
3. [Screenshots](#screenshots)
4. [Tech stack](#tech-stack)
5. [Architecture](#architecture)
6. [Roles and permissions](#roles-and-permissions)
7. [Multiple companies and currencies](#multiple-companies-and-currencies)
8. [Run with Docker](#run-with-docker)
9. [Getting started](#getting-started)
10. [Scripts](#scripts)
11. [API overview](#api-overview)
12. [Payroll calculation rules](#payroll-calculation-rules)
13. [Security notes](#security-notes)
14. [Email and notifications](#email-and-notifications)
15. [Accessibility and performance](#accessibility-and-performance)
16. [Testing](#testing)
17. [Deployment](#deployment)
18. [Branded payslips](#branded-payslips)
19. [Project structure](#project-structure)
20. [Roadmap and known limitations](#roadmap-and-known-limitations)
21. [What I learned](#what-i-learned)
22. [License](#license)

## Live demo

**<https://payroll-pro-lilac.vercel.app/>**

The login page has two buttons, so a visitor needs no account:

- **Try the demo** signs in as a read-only admin view (the `viewer` role). Every screen can be browsed, payslips can be downloaded and CSVs exported. Every change is refused by the server with a clear message.
- **Try the employee portal** signs in as a demo employee (read-only). It shows what staff see: their own payslips, leave, attendance and profile.

The API runs on a free Render instance that sleeps when idle, so the first request after a quiet period can take up to a minute while it wakes. After that it responds normally. The data is fictional sample data.

## Features

**Companies and currencies**
- **Several companies in one installation.** Every record belongs to a company, a login can belong to several (with a different role in each), and a company switcher in the menu chooses the active one. One company can never read or change another's data. See [Multiple companies and currencies](#multiple-companies-and-currencies).
- **Each company has its own currency** (any ISO 4217 code, with the right decimals: yen has none, naira and dollars have two) used on screen, in payslip PDFs, emails and CSV files. Exchange rates are typed in by an administrator and saved with every locked run, for combined reports.

**Payroll**
- Payroll calculated on the server in whole cents: salary, income tax, statutory and other deductions, and net pay.
- **Configurable tax rules, not tied to any country.** Income tax as a flat rate, progressive bands or each employee's own rate, with a tax-free allowance. Statutory deductions (pension, social security and similar) as a percentage or a fixed amount, with an optional cap, separate employee and employer shares, and an option to reduce taxable income. Rule sets have an effective date, and locked runs keep a copy of the rules they used.
- **Payroll runs that lock.** Create a draft for a month, recalculate or delete it while it is a draft, then lock it. A locked run is a permanent snapshot, enforced by database triggers.
- Branded PDF payslips per employee, plus one bulk PDF with a payslip per page. Unlocked months are stamped "DRAFT PREVIEW".
- CSV export of employees, the payroll summary and run lines.
- **Interactive API docs.** Swagger UI at `/api/docs` and the raw OpenAPI document at `/api/docs/openapi.json`, kept in step with the real routes by a test (see [API overview](#interactive-api-docs-swagger-ui)).

**People**
- Employees: add, edit, deactivate or reactivate, delete (inactive only).
- **Import employees from CSV or Excel** (admin and HR): upload, connect columns, preview every row, then save. See [Importing employees](#importing-employees).
- Positions and deduction types, with deletes blocked while something uses them.
- Per-employee percentage deductions with start and end dates (for extras such as a loan repayment; deductions that apply to everyone are statutory deductions in the tax rules).
- Salary history, where an employee's current salary follows the latest effective record.

**Leave and attendance**
- Leave types (paid or unpaid, yearly allowance), requests with approve and reject, and yearly balances.
- Daily attendance register (present, late, absent) as a month grid or a phone-friendly day list.
- Unpaid leave and unexcused absences reduce pay, with its own line on the payslip.

**Employee self-service portal**
- Separate `/portal` area for staff: locked payslips with PDF download, leave balances and requests, attendance, profile.
- Admin creates the login. The employee must choose a new password at first sign-in.

**Audit log**
- A permanent record of who changed what and when: employees, salaries, deductions, positions, tax rules, leave decisions, payroll runs (create, recalculate, lock, delete), portal logins, bulk actions and sign-ins. Each entry has the person and their role, the time, the action, the record, a one-line summary and, for edits, the before and after values.
- **Append-only, enforced in the database.** The server's key has no update or delete privilege on the table, and triggers refuse updates, deletes and truncates even if a privilege is granted back later. There is no write endpoint either.
- Passwords, temporary passwords, tokens and hashes are never stored in the log. Sensitive-looking keys are redacted by the server before anything is written.
- Admin page with filters (person, action, record type, date range), search, pagination and CSV export. The read-only demo can look but sees e-mail addresses masked. Employee portal logins get `403`.
- A **History** tab on each employee's page shows the changes about that person, such as salary changes.

**Platform**
- Dashboard with headcount, payroll and tax totals, and charts (locked runs use their saved figures).
- Search, filters, sorting and pagination on every list, with the state kept in the URL.
- Admin bulk actions (deactivate, approve, delete) that report what was skipped and why.
- Dark mode, and tables that become stacked cards on small screens.
- **Accessible and fast:** Lighthouse accessibility, best practices and SEO all score 100 on the pages measured, with automated accessibility checks (axe) in the test suite and a one-command Lighthouse run. See [Accessibility and performance](#accessibility-and-performance).
- First-run `/register` page that creates the first admin and then closes.
- **Security hardening:** security headers, rate limiting, optional two-factor sign-in with an authenticator app, and password change and admin reset without email. See [Security notes](#security-notes).
- **Email payslips and notifications:** after a payroll run is locked, administrators and HR email each employee their payslip as a PDF through Brevo's free plan, with a send log, automatic retries and audit entries. A bell shows leave requests, decisions, locked runs and new payslips, with optional emails and a per-person opt-out. See [Email and notifications](#email-and-notifications).
- **Roles and users:** `admin`, `hr`, `viewer` (read-only) and `employee` (portal). Administrators invite staff from a Users page, change roles, deactivate and reactivate logins and reset passwords. See [Roles and permissions](#roles-and-permissions).

## Screenshots

All images use the fictional seed data (`npm run seed`).

| | |
|---|---|
| ![Dashboard](docs/screenshots/dashboard.png)<br>**Dashboard** with headcount, payroll totals, leave and charts | ![Dashboard in dark mode](docs/screenshots/dashboard-dark.png)<br>**Dark mode** |
| ![Employees](docs/screenshots/employees.png)<br>**Employees** with search, filters and bulk actions | ![Employee detail](docs/screenshots/employee-detail.png)<br>**Employee detail**: breakdown, salary history, deductions |
| ![Payroll runs](docs/screenshots/payroll-runs.png)<br>**Payroll runs**, draft and locked | ![A locked payroll run](docs/screenshots/payroll-run-detail.png)<br>**A locked run** with per-employee lines |
| ![Payslip PDF](docs/screenshots/payslip.png)<br>**Branded payslip** (PDF, first page) | ![Leave requests](docs/screenshots/leave.png)<br>**Leave** requests and approvals |
| ![Attendance register](docs/screenshots/attendance.png)<br>**Attendance** month grid | ![Employee portal](docs/screenshots/portal.png)<br>**Employee portal** |
| ![Tax rules](docs/screenshots/tax-rules.png)<br>**Tax rules** with a live "try a salary" calculator | ![Login page](docs/screenshots/login.png)<br>**Login** with the two demo buttons |
| <img src="docs/screenshots/mobile.png" alt="Mobile layout" width="240" /><br>**Mobile** layout | ![Audit log](docs/screenshots/audit-log.png)<br>**Audit log** with filters and before/after values |
| ![Users](docs/screenshots/users.png)<br>**Users** (administrators only): invite, change role, deactivate | ![API docs](docs/screenshots/api-docs.png)<br>**API docs** (Swagger UI) served by the API at `/api/docs` |
| ![Companies](docs/screenshots/companies.png)<br>**Companies**: switch, exchange rates and the all-companies overview in one currency | ![Employees in yen](docs/screenshots/company-yen.png)<br>**A yen company**: whole yen, its own people and role |

## Tech stack

| Layer | Tools |
|---|---|
| Client | React 19, Vite 8, React Router 7, TanStack Query, axios, Radix UI primitives, Recharts, jsPDF, papaparse and read-excel-file (CSV and .xlsx import), sonner, next-themes, lucide-react |
| Server | Node.js, Express 5, supabase-js, jsonwebtoken, bcryptjs, cookie-parser, cors, helmet, express-rate-limit, swagger-ui-express (API docs) |
| Database | Supabase (Postgres), Row Level Security on, SQL migrations |
| Tests | Built-in `node:test`, Playwright for the browser tests, `@apidevtools/swagger-parser` (dev only) to validate the OpenAPI document |
| Hosting | Vercel (client), Render (server), Supabase (database), all on free tiers |

## Architecture

```mermaid
flowchart LR
  B["Browser<br/>React + Vite"] -- "HTTPS + httpOnly cookie" --> A["Express API<br/>routes, middleware, controllers"]
  A -- "models (supabase-js)<br/>service-role key" --> D[("Supabase<br/>Postgres")]
  D -. "RLS on, no policies:<br/>public keys read nothing" .- A
```

- The browser never talks to Supabase. Only the API holds the service-role key, and every table has Row Level Security enabled with no policies.
- Requests go through `routes` then `controllers` then `models`. Models are small data-access modules that return camelCase JSON with `_id`, so the client sees a stable shape.
- Payroll maths lives in pure functions (`server/src/utils/payrollMath.js` and friends) that are unit tested without a database.

**Authentication and roles**

```mermaid
sequenceDiagram
  participant C as Client
  participant S as Express API
  participant DB as Supabase
  C->>S: POST /api/auth/login (email, password)
  S->>DB: find user, compare bcrypt hash
  S-->>C: Set-Cookie token (JWT, httpOnly)
  C->>S: GET /api/employees (cookie sent automatically)
  S->>S: authMiddleware verifies the JWT
  S->>DB: look up the user's role and status (admin, hr, viewer or employee)
  S-->>C: 200 data, or 403 if the role is not allowed
```

The role and the login's status (active, deactivated, still on a temporary password) are read from the database on every request, never from the token or the request body. Changing a role or deactivating a login therefore takes effect on the very next request, even for a browser that is still signed in.

**Payroll run: snapshot and lock**

```mermaid
stateDiagram-v2
  [*] --> Draft: POST /payroll/runs (one per month)
  Draft --> Draft: recalculate
  Draft --> [*]: delete
  Draft --> Locked: lock (permanent)
  Locked --> Locked: read only, DB triggers reject any change
```

Creating a run copies each active employee's figures into `payroll_run_lines` as plain values (name, number, position, tax rate, gross, each deduction, tax, net). The lines have no foreign keys to employees, so later edits or deletions cannot change a locked payslip.

## Roles and permissions

There are four roles. The server decides from the database on every request (`server/src/middleware/access.js`, with the table in `server/src/utils/permissions.js`); the browser hides what a role cannot use, but that is only a courtesy.

| Area | Admin | HR | Viewer | Employee |
|---|:-:|:-:|:-:|:-:|
| Dashboard, employees, positions, deductions, leave, attendance, payroll runs (read) | yes | yes | yes | no |
| Create, edit and delete employees, positions, deductions, leave, attendance, portal logins | yes | yes | no | no |
| Prepare payroll runs (create, recalculate, delete a draft) | yes | yes | no | no |
| **Lock** a payroll run (permanent) | yes | no | no | no |
| Tax rules: read | yes | yes | yes | no |
| Tax rules: add, edit, turn on or off, delete | yes | no | no | no |
| Audit log, and each employee's History tab | yes | no | read | no |
| Users page: invite, change role, deactivate, reset password | yes | no | no | no |
| Own payslips, leave and attendance (employee portal) | no | no | no | yes |

Decisions worth knowing:

- **HR can read tax rules** (they need to understand how pay is worked out) but cannot change them: tax rules change everyone's pay.
- **HR prepares, an administrator locks.** Locking is permanent, so it stays with administrators.
- **The audit log is for administrators** (and the read-only demo). HR does not see it, and the History tab on an employee follows the same rule because it shows audit entries.
- **Viewer** is the existing read-only role. The public demo account is a viewer; you can also invite real viewers, for example an accountant who only needs to look.
- **Employees** never reach the admin app: their portal routes read their own employee link from the database.

**Inviting users.** On the Users page an administrator enters a name, an email and a role. There is no email sending (the project stays on free tiers), so the app creates the login straight away with a random temporary password and shows it **once**. The administrator hands it over in person or by a private message. The new user can sign in but sees only a "choose a new password" screen until they have replaced it. A lost password is replaced with **Reset password**, which issues a new one-time password and forces another change.

**Safety rules.**

- The last active administrator cannot be demoted or deactivated (checked in the API and again by database triggers).
- Administrators cannot change their own role or deactivate themselves, so nobody can lock themselves out by accident.
- Deactivating a login stops it at once, even if the browser still holds a valid session; reactivating restores it. Nothing the user created is deleted.
- The public demo account cannot be changed from the Users page.
- Invites, role changes, deactivations, reactivations, password resets and password changes are written to the audit log, never with a password.

Accounts created before migration 009 (for example the first admin you registered) keep working unchanged: a login without a row in `staff_accounts` counts as active and is never forced to change its password.

## Multiple companies and currencies

One installation can run several companies, each with its own people, payroll, tax rules, users and currency. Nothing is shared between companies except logins.

**How it works**

- **Companies.** A `companies` table, and a `company_id` on every business table (employees, positions, deduction types and employee deductions, salary history, payroll runs and lines, leave, attendance, tax rules, the audit log, notifications, the email log and portal accounts). Employee numbers, position titles, deduction names and payroll periods are unique **per company**, so two companies can both have `EMP-1001` or a March 2026 run.
- **Memberships.** The `roles` table is the membership table: one row per login and company, with that company's role (`admin`, `hr`, `viewer`, `employee`) and its own active flag. The same email can be an administrator in one company and HR in another. Deactivating a login or removing the last administrator is checked **per company**.
- **Choosing the company.** The browser sends the active company in an `X-Company-Id` header and remembers the choice. The server checks it against the login's memberships in ONE place (`server/src/middleware/company.js`): a company the login does not belong to answers `403 COMPANY_FORBIDDEN` (the same answer for a company that does not exist), a login with several companies and no header answers `400 COMPANY_REQUIRED`, and a login with a single company needs no header.
- **Enforced centrally, not per query.** After that check the rest of the request runs inside that company (`server/src/config/companyContext.js`). The database client in `server/src/config/db.js` adds `company_id = <active company>` to every read, update and delete on a company table, stamps it on every insert, and refuses to run a company query outside a company. A controller cannot forget the filter. Rows that point at other rows (an employee's position, a leave request's type) are checked to be in the same company (`400 NOT_IN_COMPANY`), and database triggers repeat that check as a second line of defence.
- **Employee portal accounts** stay tied to their company: an employee login only works for the company it was created in.
- **Combined reports.** `GET /api/companies/overview` and the "All companies together" card on the Companies page show each company's payroll for a month, converted into one reporting currency.

**Currencies**

- Each company has a base currency (ISO 4217) and a number format (a locale such as `en-NG` or `ja-JP`). Money is formatted with `Intl`, so the symbol, decimals and separators are right: `¥300,000` (no decimals), `₦3,000.00`, `$3,000.00`.
- The payroll maths uses the currency's decimals everywhere (whole yen for JPY, cents for USD, three decimals for KWD), and the server refuses salaries with more decimals than the currency has.
- Salaries, payslips, the dashboard, payroll runs, CSV exports, PDF payslips and payslip emails all use the company's currency. The PDF font only covers Latin-1, so a symbol such as `₦` is printed as the code (`NGN 3,000.00`) in PDFs.
- **No live exchange rates.** An administrator types in rates on the Companies page (`1 JPY = 0.0067 USD`). When a run is locked, the rates in force are copied onto the run, so a past month always converts with the rates it was locked with. Drafts use the current rates.
- The currency of a company can only be changed while it has no payroll runs (`409 CURRENCY_LOCKED`), because past payslips stay in the currency they were made in. Tax rules stay country-neutral and simply belong to the company (and so its currency).

**Upgrading an existing installation**

1. Run `server/supabase/migrations/012_multi_company_currency.sql` in the Supabase SQL editor (safe to re-run). It creates **Company 1** (USD, so nothing changes for you), gives every existing row to it, puts every existing login into it with the role it already had, and then adds the `NOT NULL`, foreign key and index for `company_id` on every table.
2. Deploy the new server and client. No new environment variables are needed.
3. Optional demo data: `cd server && npm run seed -- --reset` creates three demo companies in three currencies (**Eko Logistics Ltd** in NGN, **Northwind Studio Inc.** in USD and **Sakura Foods KK** in JPY) with employees, locked payroll runs and exchange rates. It never touches Company 1 or your own data.

**Creating and switching**

- **Companies** in the menu lists your companies. Administrators can create a company (they become its administrator), edit it, and edit its exchange rates. The switcher at the top of the menu changes the active company and reloads the page's data.
- Inviting an email that already has a login in another of your companies simply adds that login to this one (no new password).

## Run with Docker

The quickest way to try Payroll Pro on your own machine. You only need [Docker](https://docs.docker.com/get-docker/) (Docker Desktop on Mac and Windows). No Node.js, no Supabase account, no keys, no `.env` file.

```bash
git clone https://github.com/codemande/Payroll-Pro.git
cd Payroll-Pro
docker compose up --build
```

Wait until the log says `Demo API (fake in-memory database) listening` (the first build takes a few minutes), then open **<http://localhost:8080>**.

### Demo logins

| Role | How to sign in | What it can do |
| --- | --- | --- |
| Admin | `admin@payrollpro.example` / `Demo-Pass-123` | Everything: employees, payroll runs, tax rules, leave, users, audit log |
| HR | `hr@payrollpro.example` / `Demo-Pass-123` | Employees, payroll preparation, leave and attendance. Can read tax rules; cannot lock payroll, manage users or see the audit log |
| Viewer | the **Try the demo** button on the login page | Read-only view of every admin screen |
| Employee | the **Try the employee portal** button on the login page | The employee self-service portal (own payslips, leave, attendance), read-only |

The demo has **three companies** in three currencies (Eko Logistics Ltd in naira, Northwind Studio Inc. in dollars, Sakura Foods KK in yen). The admin belongs to all three, HR to the first two, the viewer to all three and the demo employee to the first, so the company switcher appears after signing in.

These are fake local accounts that exist only inside your containers. Do not reuse the password anywhere.

### What demo mode is (and is not)

- The API runs the real Express code on the **same in-memory fake database the tests use**, filled with the same demo data as `npm run seed`: 34 employees, positions, deductions, tax rules, leave requests, attendance, three locked payroll runs and an audit trail.
- **Everything resets when you stop the containers.** Anything you add or change in demo mode is lost on the next `docker compose up`. That is intentional.
- Nothing leaves your computer. The containers read no `.env` file and know no Supabase keys.
- The page is bound to `127.0.0.1`, so only your own computer can open it. To let others on your network in, change the `ports` line in `docker-compose.yml` to `"${WEB_PORT:-8080}:8080"`.

### Everyday commands

```bash
docker compose up --build       # build (if the code changed) and start; Ctrl+C stops it
docker compose up -d            # start in the background
docker compose logs -f api      # follow the API log
docker compose down             # stop and remove the containers
WEB_PORT=3000 docker compose up # use another port: open http://localhost:3000
bash docker/smoke-test.sh       # build, start and check the whole stack (what CI runs)
```

### Real mode (your own Supabase, data is kept)

Use this to run the real server in a container against your own Supabase project. Follow steps 2 and 3 of [Getting started](#getting-started) first (create the project, run the migrations, create `server/.env`), then:

```bash
docker compose -f docker-compose.yml -f docker-compose.live.yml up --build
```

Open <http://localhost:8080/register> to create the first admin. `server/.env` is read by Docker when the container starts; it is never copied into an image. `docker-compose.live.yml` overrides `CLIENT_URL` and `NODE_ENV` for local http, so you do not need to change them in `server/.env`.

### How it fits together

```text
browser ──► web (nginx, port 8080) ──┬──► the built React app (static files)
                                      └──► /api/*  ──►  api (Express, port 8000, not published)
```

- **One address.** nginx serves the app and forwards `/api` to the API, so the browser sees a single origin and the login cookie needs no cross-site settings. The client is built with `VITE_API_URL=/api`.
- **Two images, both small and non-root.** `server/Dockerfile` installs production dependencies only and runs as the `node` user; `client/Dockerfile` builds with Vite, then serves the files from `nginx-unprivileged`. Both containers run with a read-only file system, no Linux capabilities and a health check (`/api/health` and `/healthz`).
- **Secrets stay out of images.** Both `.dockerignore` files exclude every `.env` file, so nothing local can be baked into an image or the JavaScript bundle.
- **Demo mode cannot happen by accident.** The fake-database server is its own file (`server/src/demoServer.js`). The production entry point (`server/src/server.js`, what Render runs) never imports it, and the API image starts the real server by default. The demo server refuses to start unless `DEMO_FAKE_DATABASE=true` is set, and also refuses when `NODE_ENV=production` or when a hosting platform variable such as `RENDER` is present. Tests check all of this.
- **Not for production as is.** The compose files are for trying and developing locally over plain http. For a real deployment use the steps under [Deployment](#deployment), or put the images behind HTTPS and set `NODE_ENV=production`.

If something goes wrong: `docker compose logs api` shows the API log. "port is already allocated" means 8080 is taken, so use `WEB_PORT`. After pulling new code run `docker compose up --build` so the images are rebuilt.

## Getting started

> Prefer not to install Node.js? [Run with Docker](#run-with-docker) needs nothing but Docker.

### Prerequisites

- Node.js 20.19 or newer (22 LTS recommended) and npm
- A free [Supabase](https://supabase.com) account
- Git

### 1. Clone and install

```bash
git clone https://github.com/codemande/Payroll-Pro.git
cd Payroll-Pro

cd server && npm install && cd ..
cd client && npm install && cd ..
```

### 2. Create the Supabase project and run the migrations

1. Create a new project at <https://supabase.com>.
2. Open **SQL Editor** and run these files from `server/supabase/migrations/`, **in order**. Each is safe to re-run.

| # | File | Adds |
|---|---|---|
| 1 | `001_init_schema.sql` | users, profiles, roles, employees, positions, deduction types, employee deductions, salary history. RLS on |
| 2 | `002_grants.sql` | privileges for the server's service-role key |
| 3 | `003_viewer_role.sql` | the read-only `viewer` role (demo) |
| 4 | `004_payroll_runs.sql` | payroll runs and lines, with the lock triggers |
| 5 | `005_leave_attendance.sql` | leave types (five defaults), requests, attendance register |
| 6 | `006_employee_portal.sql` | the `employee` role and the `employee_accounts` table |
| 7 | `007_tax_rules.sql` | `tax_rule_sets`, plus the columns that let a payroll run keep its own copy of the rules (`tax_rules`, employer totals) |
| 8 | `008_audit_log.sql` | `audit_log`, append-only (triggers refuse update, delete and truncate; the service role may only select and insert) |
| 9 | `009_staff_roles.sql` | the `hr` role, the `staff_accounts` table (deactivated flag, temporary-password flag, who invited), and database triggers so the last active administrator can never be demoted, deactivated or removed |
| 10 | `010_security.sql` | the `user_mfa` table for two-factor sign-in: the authenticator secret (encrypted by the server), unused backup code hashes, the last code step used and the lockout counters. Row Level Security on, no policies |
| 11 | `011_notifications_email.sql` | the `notifications`, `notification_preferences` and `email_jobs` tables (the in-app bell, opt-outs and the email send log). Row Level Security on, no policies. The app keeps working without it, but the bell and the email panel say the migration is missing |

| 12 | `012_multi_company_currency.sql` | multiple companies and currencies: the `companies` and `company_exchange_rates` tables, `company_id` (not null, foreign key, index) on every business table, memberships with a role per company, per-company uniqueness (employee number, position title, payroll period), per-company last-administrator triggers, same-company reference triggers, and the `currency` and `fx_rates` saved on each payroll run. Creates **Company 1** (USD) and gives it all existing data |

3. In **Project Settings, API**, copy the **Project URL**.
4. In **Project Settings, API Keys**, reveal the **secret / service_role** key. It is for the server only.

### 3. Configure the environment

```bash
cp server/.env.example server/.env
cp client/.env.example client/.env
```

**`server/.env`**

| Variable | Required | Meaning |
|---|---|---|
| `SUPABASE_URL` | yes | Project URL from Supabase |
| `SUPABASE_SERVICE_ROLE_KEY` | yes | Secret / service_role key. The server refuses to start with a public (anon) key |
| `JWT_SECRET` | yes | Long random string that signs login cookies. Generate one with `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
| `CLIENT_URL` | yes | Origin of the React app, used for CORS and the cross-site request check. `http://localhost:5173` locally. Several origins can be separated by commas |
| `PORT` | no | Default `8000` |
| `API_DOCS` | no | `off` switches the public API docs page (`/api/docs`) off completely. Default on |
| `NODE_ENV` | no | `development` locally, `production` when deployed (switches cookies to `SameSite=None; Secure`) |
| `MFA_ENCRYPTION_KEY` | recommended | 32 random bytes as 64 hex characters (`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`). Encrypts two-factor secrets before they are stored. If empty, a key is derived from `JWT_SECRET`, which works but ties the two together. Set it once and keep it: changing it makes existing two-factor setups unreadable |
| `RATE_LIMIT_ENABLED` | no | Default on (off only under `NODE_ENV=test`). `false` turns every rate limit off |
| `TRUST_PROXY` | no | Proxy hops in front of the server, used to find the real visitor address for rate limits. Defaults to `1` in production (Render) and none otherwise |
| `BREVO_API_KEY` | for email | Brevo (free plan, about 300 emails a day) API key. Without it nothing is sent and the Email payslips button explains what is missing |
| `MAIL_SENDER_EMAIL` | for email | The "from" address. **It must be a sender verified in Brevo** (Senders, Domains & Dedicated IPs), or Brevo rejects every email |
| `MAIL_SENDER_NAME`, `MAIL_REPLY_TO` | no | Display name (default: the company name) and an optional reply-to address |
| `MAIL_DAILY_LIMIT` | no | Stop sending after this many emails per UTC day. Default `300`, Brevo's free-plan limit (set it lower to keep some headroom) |
| `MAIL_PROVIDER` | no | `brevo` (default when a key is set), `fake` (records, never sends; used by demo mode and the tests) or `off` |
| `APP_URL`, `COMPANY_NAME` | no | Link target and company name used inside emails (`APP_URL` defaults to the first `CLIENT_URL`) |
| `PAYROLL_MONTHS_PER_YEAR` | no | Salary payments per year. Default `13` |
| `PAYROLL_ATTENDANCE_DEDUCTIONS` | no | `false` turns off pay deductions for unpaid leave and absences. Default on |
| `PAYROLL_WORKING_DAYS_DIVISOR` | no | `actual` (default) uses the month's working days. A number from 1 to 31, such as `22`, divides by that instead |
| `PAYROLL_HOLIDAYS` | no | Comma-separated `YYYY-MM-DD` public holidays, which are not working days |
| `DEMO_USER_EMAIL` | no | Email of the read-only demo account. Default `demo@payrollpro.example` |
| `DEMO_EMPLOYEE_EMAIL` | no | Email of the demo employee account. Default `demo.employee@payrollpro.example` |
| `DEMO_EMPLOYEE_NUMBER` | no | Which seeded employee the demo employee is linked to. Example `EMP-1004` |

**`client/.env`**

| Variable | Required | Meaning |
|---|---|---|
| `VITE_API_URL` | yes | URL of the API **including `/api`**, for example `http://localhost:8000/api` |
| `VITE_COMPANY_NAME` | no | Company name on payslips. Default `PayrollPro` |
| `VITE_COMPANY_LOGO` | no | Logo path or URL for payslips. Default is the bundled logo |

> Variables that start with `VITE_` are compiled into the public JavaScript bundle. Never put a secret in them. Secrets belong in `server/.env` only, and both `.env` files are git-ignored.

### 4. Run it

```bash
# terminal 1
cd server && npm run dev      # http://localhost:8000

# terminal 2
cd client && npm run dev      # http://localhost:5173
```

Open <http://localhost:5173/register> and create your account. Sign-up is open **only while no users exist**. The first account becomes the admin, and after that registration needs a logged-in admin.

### 5. Seed demo data and demo accounts

Optional, but it makes every screen worth looking at and powers the two demo buttons.

```bash
cd server
npm run seed                    # three demo companies (NGN, USD, JPY): fake employees, positions, deductions, leave, attendance, locked runs, exchange rates
npm run create-demo-user        # read-only admin view ("Try the demo")
npm run create-demo-employee    # read-only employee ("Try the employee portal"), run seed first
```

- The seed prints the Supabase project it will change and asks you to type `yes` (or pass `--yes`). It refuses to run with `NODE_ENV=production` unless you add `--allow-production`.
- The seed creates the demo companies by name (**Eko Logistics Ltd**, **Northwind Studio Inc.**, **Sakura Foods KK**) and fills each one; amounts are scaled to each currency. It never touches Company 1 or any company you made yourself. The demo logins are added to the demo companies.
- Demo employees are numbered `EMP-1001` and up in each company and use `@example.com` emails. `npm run seed -- --reset` and `-- --clean` remove only rows that match both, and never touch your admin account or your own data.
- Payroll runs for the last three full months are created and locked, so there are payslips to see. Locked runs survive `--reset`.
- When there are no tax rules yet, the seed adds an active demo rule set ("Standard rules (demo)": three tax bands with an allowance, a statutory pension and a capped social security deduction) before it creates the runs. It never overwrites rules you made yourself. This needs migration 007 first.
- The demo accounts get a random password that is never shown. The buttons sign in without a password, and only for accounts with the matching demo role.

- With migration 008 run, the seed also adds about 40 demo entries to the audit log (sign-ins, salary changes, edits, leave decisions, payroll locks). The log is append-only, so `--reset` and `--clean` cannot remove them, and they are only added once. They use the fictional actors `demo.admin@payrollpro.example` and `payroll.admin@payrollpro.example`.

If the live site and your local setup share one Supabase project, they also share this data.

## Scripts

| Where | Command | What it does |
|---|---|---|
| `server/` | `npm run dev` | Start the API with auto-reload |
| `server/` | `npm start` | Start the API |
| `server/` | `npm test` | Run all server tests (`node --test`) |
| `server/` | `npm run seed` | Add demo data. Flags: `--reset`, `--clean`, `--yes`, `--allow-production` |
| `server/` | `npm run create-demo-user` | Create the read-only demo viewer |
| `server/` | `npm run create-demo-employee` | Create the read-only demo employee |
| `server/` | `npm run disable-2fa -- email` | Emergency: turn two-factor sign-in off for one login |
| `client/` | `npm run dev` | Vite dev server |
| `client/` | `npm run build` | Production build into `client/dist` |
| `client/` | `npm run preview` | Serve the production build locally |
| `client/` | `npm run lint` | ESLint |
| `client/` | `npm test` | Client helper tests (`node --test src/lib/*.test.js`) |
| `server/`, `client/` | `npm run test:coverage` | Tests plus a coverage table (built into Node) |
| `e2e/` | `npm test` | Playwright end-to-end tests (start the fake-database API and the built client automatically) |
| `e2e/` | `npm run test:headed` / `test:ui` / `report` | Watch the browser, interactive runner, open the last HTML report |
| `e2e/` | `npm run test:a11y` | Only the accessibility checks (axe, keyboard, titles) |
| `lighthouse/` | `npm run lighthouse` | Lighthouse scores for 10 pages in light and dark mode on a production build (see [Accessibility and performance](#accessibility-and-performance)) |

## API overview

All routes are under `/api` and exchange JSON. Authentication is the httpOnly `token` cookie, so clients must send credentials.

| Role | Can do |
|---|---|
| `admin` | Everything on the admin API |
| `hr` | Day-to-day work (see [Roles and permissions](#roles-and-permissions)). Tax rule changes, locking a run, the audit log and the users routes return `403` with code `ADMIN_REQUIRED` |
| `viewer` | `GET` routes of the admin API only (not the users routes). Writes return `403` with code `DEMO_READ_ONLY` |
| `employee` | Only `/api/me/*`, and only their own data |

Every staff route also answers `403 ACCOUNT_DISABLED` for a deactivated login, and `403 PASSWORD_CHANGE_REQUIRED` until a new user has replaced their temporary password.

Every route except `/api/auth/*` and `/api/companies*` works inside one company, named in the `X-Company-Id` header (see [Multiple companies and currencies](#multiple-companies-and-currencies)).

### Interactive API docs (Swagger UI)

Every route is described in an OpenAPI 3 document and shown with Swagger UI by the API itself:

| URL | What |
|---|---|
| `/api/docs` | Swagger UI: every endpoint with its request body, answers, error codes, sign-in requirement and allowed roles (`x-roles`) |
| `/api/docs/openapi.json` | The raw OpenAPI document, for Postman, Insomnia or code generators |

Locally that is `http://localhost:8000/api/docs`; deployed, it is the same path on your API host (the Render URL, not the Vercel one).

![API docs](docs/screenshots/api-docs.png)

- **One hand-written file.** The whole description lives in `server/src/docs/openapi.js`. List endpoints take their sort and filter names straight from `utils/listSpecs.js`, and the allowed roles from `utils/permissions.js`, so those cannot drift.
- **It cannot go stale quietly.** `docs.api.test.js` reads the routes the Express app really registered and fails when a route is missing from the document (or documented but not real), when a route's sign-in requirement or role guard (`canView`, `canWrite`, ...) differs from what the document says, when a rate-limited route has no `429`, or when the document is not valid OpenAPI (checked with `@apidevtools/swagger-parser`, including every `$ref`).
- **Public, read-only, no data.** The page describes the API but exposes no records, so it is available in production too (handy for a portfolio). Set `API_DOCS=off` to remove it. "Try it out" is limited to `GET` requests: they still need the visitor's own sign-in cookie, and write requests are not sent from the docs page because the cross-site request check only accepts changes that come from the real app.
- **Its own Content-Security-Policy.** Swagger UI needs scripts and styles, so only `/api/docs` gets a policy that allows this server's own files (no CDN, no inline scripts, no framing). Every other path keeps the strict JSON-only policy, and rate limits and the `no-store` header apply to the docs path as well.

To add or change an endpoint, edit its entry in `server/src/docs/openapi.js` and run `npm test` in `server/`: the test names exactly what is missing or out of date.

### Auth

| Method | Path | Access |
|---|---|---|
| POST | `/auth/register` | Public while no user exists, admin afterwards (the Users page uses `POST /users` instead) |
| POST | `/auth/login` | Public. Returns the session, or `{ mfaRequired: true, mfaToken }` when the login has two-factor sign-in on |
| POST | `/auth/2fa/verify` | Public, second step of a two-factor sign-in `{ mfaToken, code }` (6-digit code or a backup code) |
| POST | `/auth/logout` | Public |
| POST | `/auth/demo`, `/auth/demo-employee` | Public, only for the matching demo accounts |
| GET | `/auth/me` | Any signed-in user. Returns the role, `permissions` (what the browser may show), `fullName` and `mustChangePassword` |
| POST | `/auth/password` | Admin and HR: change your own password `{ currentPassword, newPassword }`. The only route that works on a temporary password |
| GET | `/auth/2fa` | Staff: two-factor status (on or off, since when, backup codes left). Never returns a secret |
| POST | `/auth/2fa/setup` | Staff: `{ currentPassword }` returns the secret, an `otpauth://` link and a QR image (not active yet) |
| POST | `/auth/2fa/enable` | Staff: `{ code }` confirms the first code, turns it on and returns 10 one-time backup codes |
| POST | `/auth/2fa/disable`, `/auth/2fa/backup-codes` | Staff: `{ currentPassword, code }` turns it off, or makes a new set of backup codes |

### Employees, positions, deductions

| Method | Path | Access |
|---|---|---|
| GET, POST | `/employees` | view, admin |
| GET, PUT, DELETE | `/employees/:id` | view, admin, admin (inactive only) |
| POST | `/employees/bulk` | admin |
| POST | `/employees/import/preview`, `/employees/import` | admin, hr (viewer `403 DEMO_READ_ONLY`, employee `403`); rate limited per user |
| GET, POST | `/employees/:id/deductions` | view, admin |
| GET, POST | `/employees/:id/salary-history` | view, admin |
| PUT | `/employees/:id/salary-history/:historyId` | admin |
| GET, POST, PUT, DELETE | `/employees/:id/portal-account`, plus POST `/employees/:id/portal-account/reset-password` | GET view, others admin |
| GET, POST, PUT, DELETE | `/positions`, `/positions/:id`; POST `/positions/bulk` | GET view, writes admin |
| GET, POST, PUT, DELETE | `/deduction-types`, `/deduction-types/:id`; POST `/deduction-types/bulk` | GET view, writes admin |

### Companies and exchange rates

| Method | Path | Who | Notes |
|---|---|---|---|
| GET | `/api/companies` | any login | the companies this login belongs to, with its role in each |
| POST | `/api/companies` | administrators | create a company (`name`, `currency`, `locale`, ...); the creator becomes its administrator |
| GET | `/api/companies/currencies` | any login | supported ISO 4217 codes with their decimals |
| GET | `/api/companies/overview?currency=&period=` | any staff login | each company's payroll for a month, converted into one currency |
| GET, PUT | `/api/companies/:id` | members; PUT administrators | read or edit a company (the currency is locked once it has runs) |
| GET, PUT | `/api/companies/:id/exchange-rates` | members; PUT administrators | the rates typed in by an administrator |

### Tax rules

| Method | Path | Access |
|---|---|---|
| GET | `/tax-rules` | view. Every rule set, newest effective date first, and which one is `currentId` (in effect today) |
| GET | `/tax-rules/presets` | view. The starter examples |
| POST | `/tax-rules/preview` | view. `{ id or ruleSet, monthlySalary }` returns a sample payslip and saves nothing |
| POST | `/tax-rules`, `/tax-rules/from-preset` | admin. `from-preset` takes `{ key, effectiveFrom }` and saves an inactive copy |
| PUT, DELETE | `/tax-rules/:id` | admin |

### Payroll

| Method | Path | Access |
|---|---|---|
| GET | `/payroll?period=YYYY-MM` | view. Summary of all active employees |
| GET | `/payroll/:id?period=YYYY-MM` | view. One employee, `source` is `locked` or `live` |
| GET | `/payroll/payslips?period=YYYY-MM` | view. All payslips of a month |
| GET | `/payroll/overview` | view. Dashboard chart data |
| GET, POST | `/payroll/runs` | view, admin (`{ period }`, 409 if the month has a run) |
| GET | `/payroll/runs/:id`, `/payroll/runs/:id/lines` | view |
| POST | `/payroll/runs/:id/recalculate`, `/payroll/runs/:id/lock` | admin, drafts only (409 otherwise) |
| DELETE | `/payroll/runs/:id` | admin, drafts only |
| POST | `/payroll/runs/bulk` | admin |

### Email and notifications

| Method | Path | Access |
|---|---|---|
| GET | `/payroll/runs/:id/email-status` | view. Per employee: not sent, queued, sent, failed, no address, opted out |
| POST | `/payroll/runs/:id/email-payslips` | admin, HR. Locked runs only. `{ resend?, employeeIds? }`, answers `202` |
| GET | `/email/status`, `/email/jobs`, `/email/jobs/:id` | view. Send log (addresses are masked for the viewer) |
| POST | `/email/jobs/:id/retry` | admin, HR. Failed emails only |
| POST | `/email/test` | admin. Sends a test email to your own address |
| GET | `/notifications`, `/notifications/unread-count`, `/notifications/preferences` | every signed-in login, own data only |
| POST | `/notifications/:id/read`, `/notifications/read-all` | the same, refused for the demo logins |
| PUT | `/notifications/preferences` | `{ emailNotifications?, emailPayslips? }` |

### Leave and attendance

| Method | Path | Access |
|---|---|---|
| GET, POST, PUT, DELETE | `/leave/types`, `/leave/types/:id` | GET view, writes admin |
| GET, POST | `/leave/requests` | view, admin |
| PUT, DELETE | `/leave/requests/:id` | admin (edit while pending) |
| POST | `/leave/requests/:id/approve`, `/reject`, `/leave/requests/bulk` | admin |
| GET | `/leave/balances?year=YYYY`, `/leave/summary` | view |
| GET | `/attendance?month=YYYY-MM` | view |
| POST | `/attendance/mark` | admin. `{ employeeIds, dates, status: present\|late\|absent\|clear }` |

### Employee portal (`employee` role only)

| Method | Path |
|---|---|
| GET | `/me`, `/me/payslips`, `/me/payslips/:period`, `/me/leave/types`, `/me/leave/balances`, `/me/leave/requests`, `/me/attendance?month=` |
| POST | `/me/leave/requests`, `/me/password` |
| PUT | `/me/profile` (phone only) |
| DELETE | `/me/leave/requests/:id` (pending only) |

### Users (administrators only)

| Method | Path |
|---|---|
| GET | `/users` returns every staff login (`admin`, `hr`, `viewer`) with role, status and last sign-in, plus the roles that can be given |
| POST | `/users` `{ fullName, email, role }` creates the login and returns `{ user, temporaryPassword }`. The password is returned once, with `Cache-Control: no-store` |
| PUT | `/users/:id` `{ role?, isActive? }` changes the role or deactivates / reactivates the login |
| POST | `/users/:id/reset-password` returns a new one-time `temporaryPassword` and requires a change at next sign-in |
| POST | `/users/:id/disable-2fa` turns two-factor sign-in off for someone who lost their phone |

Refused with `409`: changing your own role or turning off your own 2FA here or status (`SELF_CHANGE`), touching the public demo account (`DEMO_ACCOUNT`), and demoting or deactivating the last active administrator (`LAST_ADMIN`).

### Audit log (admin and demo viewer, read only)

| Method | Path |
|---|---|
| GET | `/audit-log?q=&actor=&action=a,b&entityType=&employeeId=&from=&to=&sort=time&dir=&page=&pageSize=` returns `{ items, total, page, pageSize, pages }`, newest first. `from` and `to` are UTC days (`YYYY-MM-DD`, inclusive) |
| GET | `/audit-log/export` takes the same filters and returns up to 5000 entries (`{ items, truncated, max }`); the page turns it into a CSV |
| GET | `/audit-log/meta` returns the actions, record types and people for the filter drop-downs |
| GET | `/employees/:id/history` takes the same filters and returns the entries about one employee |

There is no `POST`, `PUT` or `DELETE` on the audit log. Entries are added only by the server, after a change has succeeded (`server/src/utils/audit.js`).

### Lists, pagination and bulk actions

List endpoints accept `q` (search, max 100 characters), list-specific filters, `sort` (`field`, or `-field` for descending), `page` and `pageSize` (default 20, max 100). If you send `page` or `pageSize` the response is `{ items, total, page, pageSize, pages }`. Without them you get a plain array of every matching row, which dropdowns and exports rely on. Each list's searchable fields, filters and sortable fields are defined in `server/src/utils/listSpecs.js`.

Bulk endpoints take `{ action, ids }` (up to 500) or `{ action, matching: { q, ...filters } }` (up to 2000) and answer `{ action, requested, succeeded, skipped, message }`. Each skipped row has `id`, `label`, `reason` and `code`.

### Importing employees

Open **Employees > Import** (admin and HR; the read-only demo and employee logins are refused by the server). A template CSV can be downloaded on the first step.

1. **Upload** a `.csv` or `.xlsx` file (up to 1,000 employees and 2 MB). It is read in the browser with [papaparse](https://www.papaparse.com/) and [read-excel-file](https://www.npmjs.com/package/read-excel-file) (loaded only when needed, no web worker, so the strict Content-Security-Policy is untouched). `npm audit` reports no vulnerabilities for either. The old `.xls` format is not supported; save it as `.xlsx` or CSV.
2. **Connect columns.** Columns are guessed from their names (Staff ID, Surname, Mobile, Date Joined, ...) and can be corrected. Pick the date order (year-month-day, day/month/year or month/day/year) when dates are written with slashes; real Excel dates and `2024-03-15` are always read correctly.
3. **Check.** Every row is validated by the server with the same rules as the Add employee form, and marked *will be added*, *will be updated*, *skipped* or *problem* with every reason listed (missing required values, bad email, bad salary, bad date, tax rate over 100, unknown position, employee number or email repeated in the file, a number and an email that belong to two different employees). Nothing is saved yet.
4. **Import.** Choose what happens to employees that already exist (matched by employee number, otherwise by email): **skip** them, or **update** them. Empty cells never clear a value, and the employee number is never changed. Choose what happens to rows with problems: **skip** them and import the rest, or **stop** and save nothing. The result shows added, updated, skipped and not imported, with a CSV of the problem rows (with reasons) and a full report.

Behaviour worth knowing:

- Salaries behave like normal ones. A new employee gets the salary as their base salary, like Add employee. When an update changes a salary, a **salary history** record (effective today, reason "Imported from file") is added and the stored salary is synced from it, exactly like a salary change made on the employee page. Missing hire dates default to today and missing salaries to 0 (the preview warns).
- Positions are matched by title and must already exist (Positions page); the import never creates positions.
- The server re-validates everything on import (the preview is advice, not trust), caps the body at 1 MB, 1,000 rows and 500 characters per cell, and rate limits both endpoints per signed-in user (30 requests per 15 minutes).
- The Audit Log gets one `employee.import` entry for the file (counts, file name, options) plus an `employee.create`, `employee.update` and `salary.add` entry for each employee affected, all sharing one batch id.
- Large inserts go in chunks of 100. If a chunk fails (for example someone else added the same employee number a moment earlier), its rows are retried one by one so one bad row does not spoil the rest.
- Template columns: Employee number (required), First name (required), Last name (required), Email, Phone, Position, Hire date, Monthly salary, Tax rate (%), Active (yes/no).

### Errors

Errors are JSON with a human-readable `message`, and sometimes a machine-readable `code`:

```json
{ "message": "Demo mode is read-only. Changes are disabled for the demo account.", "code": "DEMO_READ_ONLY" }
```

| Status | Meaning |
|---|---|
| 400 | Validation failed or bad query value |
| 401 | Not signed in or session expired |
| 403 | Wrong role, read-only demo, deactivated login, or a temporary password that must be changed first |
| 404 | Not found |
| 403 `BAD_ORIGIN` | A state-changing request came from a website that is not `CLIENT_URL` |
| 409 | Conflict, such as a locked payroll run, a duplicate month or an item still in use |
| 429 | Too many requests (`RATE_LIMITED`) or a locked two-factor step (`MFA_LOCKED`). The body has `message` and `retryAfterSeconds`, and there is a `Retry-After` header |
| 500 | Unexpected server error |

## Payroll calculation rules

All money is calculated in integer cents and rounded to the nearest cent per line, so totals add up exactly.

1. **Base pay** is the employee's salary in force for the month.
2. **Attendance deduction** (if enabled): `daily rate x (unpaid leave days + absent days)`, where the daily rate is `monthly salary / working days of that month`, rounded to the cent. The deduction never exceeds the salary. Late days, unmarked days, paid leave, and pending or rejected leave cost nothing.
3. **Gross** = base pay minus the attendance deduction.
4. **Statutory deductions** from the rule set in force (see below). A percentage deduction is taken on gross, or on the capped amount when the rule has a monthly cap. A fixed deduction is a flat monthly amount and never exceeds gross. The employee share comes off pay. The employer share is an extra cost for the business and never reduces net pay.
5. **Income tax** from the same rule set, on taxable income = gross minus the employee shares marked "reduces taxable income". With no rule set, tax = gross x the employee's own tax rate, as before rule sets existed.
6. **Other deductions** are the per-employee percentage deductions, on gross. A deduction counts for a month only if it is active and its start and end dates overlap that month.
7. **Net** = gross minus income tax, statutory deductions and other deductions.
8. **Yearly figures** = the month x `PAYROLL_MONTHS_PER_YEAR` (13 by default).

### Tax rules

A rule set is plain data an admin edits on the **Tax Rules** page. Nothing about any country is built in.

| Setting | Meaning |
|---|---|
| Method | `none`, `employee_rate` (each employee's own rate), `flat`, or `progressive` bands |
| Tax-free allowance | A yearly amount taken off taxable income before tax (flat and progressive) |
| Bands | `from`, `to`, `rate` on **yearly** taxable income. They must start at 0, join up with no gaps, and the last has no upper limit. Each slice is taxed at its own band's rate |
| Statutory deductions | Name, `percentage` or `fixed`, employee share, employer share, optional monthly cap on the pay counted (percentage only), and "reduces taxable income" |
| Effective from | The rule set in force for a month is the **active** one with the **latest effective date on or before the end of that month**. Turn a set off to stop using it |

Income tax is worked out on the year (monthly taxable income x `PAYROLL_MONTHS_PER_YEAR`, minus the allowance, through the bands) and divided back into months, rounded to the cent.

**Past payslips never change.** When a run is created or recalculated, the rule set in force for that month is copied onto the run (`payroll_runs.tax_rules`), and each line stores its own tax detail, statutory lines and employer contributions. Editing or deleting a rule set afterwards does not touch a locked run. Months without a locked run are live and use whichever rule set is in force now.

**Starter examples.** The page can add a copy of a simple flat rate, a generic progressive example, a simplified United Kingdom set or a simplified Nigeria set. They are saved **switched off** and labelled "Example". They are simplified illustrations to edit, not legal or tax advice: real rules have thresholds, exceptions and yearly changes.

Statutory lines appear with the other deductions on payslips (PDF), payroll runs, CSV exports, the employee detail page and the dashboard. Employer contributions are shown separately as cost on top of pay. Only admins can edit rules. The demo viewer can read them and try the calculator, and employees only ever see their own locked payslip.

Working days are Monday to Friday minus the dates in `PAYROLL_HOLIDAYS`. Settings that change these rules:

| Variable | Effect |
|---|---|
| `PAYROLL_ATTENDANCE_DEDUCTIONS=false` | No pay deduction for unpaid leave and absences |
| `PAYROLL_WORKING_DAYS_DIVISOR=22` | Always divide by 22 instead of the month's actual working days |
| `PAYROLL_HOLIDAYS=2026-10-01,2026-12-25` | These dates are not working days |
| `PAYROLL_MONTHS_PER_YEAR=12` | Yearly figures use 12 months |

**Locked runs are immutable.** Triggers in `004_payroll_runs.sql` reject any update or delete of a locked run or its lines, so this holds even if the API had a bug. The API also answers `409` before reaching the database. For a locked month, payslips, the payroll summary and the dashboard read the saved snapshot. Months without a locked run are live and labelled "Draft preview".

A run uses the salary in force at the **end** of the month, so run payroll once the month's data is final. Inactive employees and people hired after the month are left out and counted on the run.

## Security notes

- **Roles are checked on the server.** The role is looked up in the database for each request. Hiding a button in the UI is never the only protection.
- **Employees are scoped server-side.** Every `/api/me/*` route reads the employee id from the signed-in account's link in the database. No route takes an employee id, so changing ids in the URL, query or body cannot reach someone else's data. Employees get `403` on admin routes. Disabling a login stops an existing session on the next request.
- **Audit log.** The actor always comes from the signed-in user, never from the request. Failed requests record nothing. A write to the log that fails is logged on the server and never blocks the change itself. Repeated demo sign-ins and failed sign-ins are throttled so they cannot flood the table, and failed attempts are only recorded for real accounts (the text typed for an unknown e-mail or any password is never kept). The demo viewer sees e-mail addresses masked.
- **Passwords** are hashed with bcrypt. Temporary passwords (employee logins and invited staff) are random, shown once and only the hash is stored. They are never written to the audit log or any server log, and the new user is held on a change-password screen until they choose their own.
- **Locking yourself out is not possible.** Admins cannot change their own role or deactivate themselves, and database triggers (migration 009, serialised with an advisory lock) refuse to demote, deactivate or delete the last active administrator, even if two admins try at the same moment.
- **Cookies.** The login token is an httpOnly JWT cookie (one day, two hours for demo sessions). In production it is `Secure` and `SameSite=None` (needed because client and API are on different sites), locally it is `Lax`.
- **Input validation** runs on every create and update route (`server/src/utils/schemas.js`): types, required fields, lengths, email format, money with at most 2 decimals, percentages from 0 to 100, real calendar dates.
- **Database.** Row Level Security is on for every table with no policies, so the public Supabase keys read nothing. The service-role key is only in `server/.env` and the server refuses to start if given a public key.
- **No secrets in the client.** Only `VITE_API_URL` and the optional branding values are exposed to the browser.
- **Demo accounts** can only be signed in through their buttons, only when the account has the matching demo role, and they can never reach an admin account.
- **Security headers.** The API sends [helmet](https://helmetjs.github.io/)'s defaults plus a Content-Security-Policy that allows nothing (it only answers JSON), `frame-ancestors 'none'`, `Referrer-Policy: no-referrer`, HSTS, and `Cache-Control: no-store` on every `/api` response so payroll data is never cached. The cross-origin resource policy is `cross-origin` so the Vercel app can read answers. The client ships `client/vercel.json` with its own headers (CSP, `X-Frame-Options`, `Permissions-Policy` and more) and the single-page-app rewrite. Its CSP allows only the app's own files (the fonts are bundled, so no Google Fonts host is allowed) and API calls to `https://*.onrender.com`: if your API is on another domain, edit `connect-src` there.
- **Rate limiting** (`express-rate-limit`, counters in memory, per visitor address with `trust proxy` set for Render). Limits are strict where guessing is possible and gentle elsewhere. Every refusal is a JSON `429` with a plain message ("Too many failed sign-in attempts. Please wait 9 minutes and try again.") that the sign-in form and toasts show as written.

  | What | Limit |
  |---|---|
  | Sign-in | 10 failed attempts per 15 minutes per address, and 20 failed per hour per account (successful sign-ins are not counted) |
  | Demo sign-ins | 30 per hour per address |
  | Sign-up (first admin) | 10 per hour per address |
  | Password change (own, staff or employee) | 10 failed per 15 minutes per user |
  | Two-factor code at sign-in | 10 failed per 15 minutes per address, and 5 wrong codes in a row lock that account's 2FA for 15 minutes (stored in the database) |
  | Two-factor settings, admin invites and resets | 20 or 30 per 15 minutes per user |
  | Everything else under `/api` | 300 per minute per address |

  The numbers live in `server/src/utils/rateLimit.js`. Tests switch limits off unless a test turns them on, so the suite is not flaky.
- **Cross-site request check.** Because the production cookie is `SameSite=None`, a browser would attach it to a form posted from any website. Any `POST`, `PUT` or `DELETE` that carries an `Origin` other than `CLIENT_URL` is refused with `403 BAD_ORIGIN`. Requests without an `Origin` (curl, server to server) cannot ride on a browser's cookie and pass. Request bodies are capped at 200 KB.
- **Sign-in timing.** An unknown email takes as long as a wrong password, so response times do not reveal which emails have accounts.
- **Passwords without email.** Staff and employees change their own password with the current one. An administrator can issue a one-time temporary password for a staff login (Users page) or an employee's portal login: it is shown once, only its hash is stored, and the person must choose their own at next sign-in. Changes and resets go in the audit log, never the passwords.
- **Two-factor sign-in (optional, TOTP).** Admin and HR logins can turn it on from the **Security** page (sidebar): confirm the password, scan a QR code (or type the key) into any authenticator app, confirm a 6-digit code, and save 10 one-time backup codes. Afterwards sign-in asks for a code after the password. The password step hands out a five-minute "step one done" token that cannot be used as a session (different key and purpose); only the code step opens the session. A code can be used once (the last accepted time step is stored), backup codes work once each, and turning it off or making new backup codes needs the password and a current code. Demo logins skip it by design, and the employee portal does not offer it yet.
  - **Secrets are protected.** The authenticator secret is encrypted with AES-256-GCM (key from `MFA_ENCRYPTION_KEY`) before it is stored and is shown only while setting up. Backup codes are stored as keyed hashes and shown only once. No API returns a secret or code, and nothing secret is written to the audit log or console.
  - **Lost phone.** An administrator can turn 2FA off for a user from the Users page (audited); that person then signs in with the password and sets it up again. If the only administrator loses their device and codes, run `npm run disable-2fa -- their@email` in `server/` with `server/.env` set up.
  - The code is plain RFC 6238 (SHA-1, 6 digits, 30 seconds, one step of clock drift allowed) written with `node:crypto`, and is tested against the RFC's published vectors.
- **API docs page.** `/api/docs` is public but contains no data. Its looser Content-Security-Policy (own scripts and styles only) applies to that path alone, "Try it out" is `GET` only, and `API_DOCS=off` removes it. A test checks that the strict policy stays on the rest of the API and that data routes still answer `401` without a sign-in.
- **Limits of this setup.** Rate-limit counters reset when the server restarts and are not shared between several server instances (fine for one Render instance). Existing sessions are not cut when a password is reset or 2FA is turned off: they end when the cookie expires (one day).

## Email and notifications

Payslips can be emailed after a payroll run is locked, and everyone gets an in-app bell. Email uses [Brevo](https://www.brevo.com)'s free plan (about 300 emails a day) through its HTTP API, so there is nothing to install.

**Set it up (once)**

1. Run `011_notifications_email.sql` in Supabase.
2. In Brevo, add and verify your sender address (**Senders, Domains & Dedicated IPs**), then create an API key (**SMTP & API**). A free account can only send from an address it has verified.
3. On the server (Render, or `server/.env` locally) set `BREVO_API_KEY` and `MAIL_SENDER_EMAIL` (optional: `MAIL_SENDER_NAME`, `MAIL_REPLY_TO`, `MAIL_DAILY_LIMIT`, `APP_URL`, `COMPANY_NAME`; see the table in [Configure the environment](#3-configure-the-environment)). Keys stay on the server and are never sent to the browser or written to a log.
4. Open a locked run: the **Email payslips** panel lists every employee and what will happen. **Send me a test** (administrators) checks the key and the sender first.

**How it works**

- **A queue with a log.** Clicking *Email payslips* writes one row per employee to `email_jobs` and answers at once; a background worker in the server sends them (the PDF is generated on the server, with no money figures in the email body). Each row records its status (queued, sending, sent, failed), attempts, the error text and the provider's message id. The panel refreshes by itself while anything is going out.
- **Retries.** A temporary problem (timeout, 429, 5xx) is retried after 1 minute and again after 5, three attempts in all. A permanent one (invalid address, unverified sender) fails at once and shows the reason, and **Retry** or a second *Email payslips* click sends it again. Rows left half-way by a restart are picked up on the next start.
- **No double sends.** Employees already sent are skipped unless you tick *Also resend*, and a unique index stops two clicks queuing the same payslip twice.
- **Free-tier limit.** The server counts what it sent today (UTC) and stops at `MAIL_DAILY_LIMIT` (default 300); the rest wait and go out the next day.
- **Who may do what.** Admin and HR send and retry; the viewer sees the log with masked addresses; employees see only their own bell. Every send is in the audit log (`email.payslips_send`), never the email text.
- **Notifications.** The bell (sidebar and phone top bar, with the unread count) shows new leave requests (admin, HR), leave decisions (the employee), locked runs (admin, HR) and "your payslip is ready" (employees). Staff and employees can switch off notification emails, and employees can opt out of payslip emails, on the Notifications page. An opt-out only applies to logins that exist, so an employee without a portal login cannot opt out.
- **Demo, tests and Docker never send.** `MAIL_PROVIDER=fake` is forced in demo mode and the tests. The fake sender keeps each email so the panel can show a preview, and an address ending in `@fail.example` always fails and `@flaky.example` fails once, to show retries.

**Limits.** Brevo's free plan adds its own footer and only sends from verified senders. The worker runs inside the API process, so on Render's free tier emails are sent while the server is awake (it wakes for the click that queues them, and the retry timer runs again on every start). Employees see the bell inside the app only; there are no push or SMS notifications.

## Accessibility and performance

The app was audited with [Lighthouse](https://developer.chrome.com/docs/lighthouse) and [axe](https://github.com/dequelabs/axe-core), the engine Lighthouse's accessibility checks are built on. Both are free, and the results below are real measurements from 9 December 2026.

### Lighthouse scores

Each cell is the score before → after (0 to 100, higher is better), the median of three runs, taken on 10 pages in light and dark mode. Accessibility, best practices and SEO scored the same in both themes.

| Page | Performance (light) | Performance (dark) | Accessibility | Best practices | SEO | LCP in seconds (light) | Transfer in KB (light) |
|---|---:|---:|---:|---:|---:|---:|---:|
| Sign in | 93 → **98** | 93 → **98** | 98 → **100** | 96 → **100** | 92 → **100** | 3.1 → **2.1** | 333 → **252** |
| Dashboard | 76 → **81** | 74 → **83** | 95 → **100** | 100 → **100** | 92 → **100** | 4.0 → **3.0** | 464 → **397** |
| Employees | 81 → **83** | 80 → **82** | 100 → **100** | 100 → **100** | 92 → **100** | 3.9 → **3.9** | 338 → **317** |
| Employee detail | 82 → **79** | 81 → **80** | 98 → **100** | 100 → **100** | 92 → **100** | 4.0 → **3.9** | 343 → **327** |
| Payroll runs | 80 → **85** | 79 → **83** | 100 → **100** | 100 → **100** | 92 → **100** | 3.9 → **3.6** | 336 → **313** |
| Payroll run detail | 84 → **83** | 85 → **86** | 100 → **100** | 100 → **100** | 92 → **100** | 3.7 → **3.7** | 341 → **324** |
| Leave | 79 → **81** | 82 → **84** | 98 → **100** | 100 → **100** | 92 → **100** | 4.0 → **3.7** | 339 → **315** |
| Tax rules | 89 → **91** | 90 → **93** | 98 → **100** | 100 → **100** | 92 → **100** | 3.6 → **3.2** | 334 → **299** |
| Audit log | 80 → **86** | 81 → **86** | 100 → **100** | 100 → **100** | 92 → **100** | 3.9 → **3.4** | 342 → **301** |
| Portal: payslips | 89 → **94** | 89 → **94** | 100 → **100** | 100 → **100** | 92 → **100** | 3.6 → **3.0** | 335 → **269** |
| **Average of all 20 runs** | 83 → **86** | | 99 → **100** | 100 → **100** | 92 → **100** | | |

How to read this honestly:

- **These are local lab numbers.** They come from a production build served on a laptop-class machine, talking to the real Express API on the in-memory fake database, with Lighthouse's default simulated "mobile on slow 4G" throttling. They are good for comparing one version of the app with another on the same machine. They are not what visitors of the live site see: there, speed also depends on Vercel, the free Render server (which sleeps when idle, so the first request after a quiet period can take up to a minute) and Supabase. Scores also move by a few points from run to run, which is why each row is a median of three. A change of one to three points in one row is noise. Employee detail (light) went from 82 to 79 and is within that noise.
- **What improved clearly:** the sign-in page (performance 93 to 98, largest contentful paint 3.1 s to 2.1 s, 81 KB less to download), the dashboard, the audit log and the portal. Every page now scores 100 for accessibility, best practices and SEO.
- **What did not:** pages that load data after signing in still take about 3.5 to 4 seconds to show their main content under this throttling, because the browser has to download and run about 150 KB (compressed) of React code before it can draw anything. The dashboard is held back by its chart library (about 120 KB compressed, loaded after the page). Going further would mean moving to server-side rendering or a lighter UI stack, which is out of scope for this project.
- **The "before" run** used the same method on the previous version of the code, so it can only be reproduced by checking out the commit before this change and running the script below on it.
- Not measured: the live Vercel and Render site, real phones on real networks, and Lighthouse's experimental audits. Lighthouse cannot tell whether a page makes sense to a screen reader user; see the limits below.

Reproduce the numbers (about 25 minutes for the full set; `LH_RUNS=1` is quicker):

```bash
cd server && npm install && cd ../client && npm install && cd ../e2e && npm install
cd ../lighthouse && npm install
npm run lighthouse
```

The script builds the client, starts the real API on the fake database, serves the build with gzip and long-lived caching for hashed files (as nginx and Vercel do), signs in, and prints a table of medians. It needs Google Chrome installed; set `CHROME_PATH` to use another browser. Options (environment variables): `LH_RUNS=3`, `LH_THEMES=light,dark`, `LH_PAGES=login,dashboard`, `LH_SKIP_BUILD=1`, `LH_LABEL=name`. Results are written to `lighthouse/results/` (git-ignored).

### What was changed

Accessibility:

- A **skip to main content** link on every page, a single `<main>` landmark on every page (the sign-in, register and not-found pages had none), and one `<h1>` per page with headings that do not skip levels.
- **Page titles** per route ("Employees | PayrollPro"), and keyboard focus moves to the page content after navigating, so a screen reader announces the new page instead of staying on the menu link that was clicked.
- Buttons and links whose visible text did not match their accessible name were fixed (the attendance register's day and employee buttons, the payslip PDF buttons), links inside text are underlined, and the small weekday labels in the register no longer fade below the contrast limit.
- Already in place and now locked in by tests: labelled form fields, focus trapping and focus return in dialogs (Radix), a visible focus ring in both themes, text alternatives for every chart (a data table next to it), the stacked-card tables on phones, and reduced-motion support.

Performance and SEO:

- **Pages are loaded on demand.** Every screen is its own small download, started in parallel with the "who is signed in?" request. The first download shrank from 796 KB (235 KB compressed) to 196 KB (64 KB) plus a 258 KB (82 KB) React file that rarely changes, so returning visitors keep it cached across releases. The PDF and chart libraries were already loaded on demand.
- **Fonts are bundled** (Inter and Playfair Display, variable fonts, via the `@fontsource-variable` packages) instead of loaded from Google Fonts: no render-blocking request to another site, no third-party cache warning, and a tighter Content-Security-Policy (the Google hosts were removed from `vercel.json` and the Docker nginx headers). The two Latin font files are preloaded.
- A new browser no longer asks the server "who am I?" when it has never signed in. That removes a pointless `401` (and the console error), and the sign-in page now appears at once even while the free Render server is waking up. A small marker in the browser's local storage (not the session, not a secret) remembers that someone signed in before. One side effect: people who were already signed in when this was released see the sign-in page once.
- Logo images have their size set (no layout shift), the sign-in logo is loaded with high priority, `robots.txt` was added (the SPA fallback used to answer with the app's HTML, which Lighthouse flags as an invalid robots file), the theme colour follows light and dark mode, and a `<noscript>` message was added.
- Caching: `client/vercel.json` now marks `/assets/*` (content-hashed files) as cacheable for a year and `immutable`, and the Docker nginx config already did. The existing security headers were kept, and only tightened.

### Automated checks that keep it fixed

`e2e/tests/a11y.spec.js` runs axe (WCAG 2.0, 2.1 and 2.2 level A and AA rules plus axe's best practices) in light and dark mode on the sign-in, register and not-found pages, every administrator page with data on screen (including a locked run and each leave tab), all five portal pages, an open dialog and an open drop-down list. It also checks the skip link, page titles, focus after navigating, focus trapping and return in dialogs, the visible focus ring, one `h1` and one `main` per page, and reduced motion. It runs with the rest of the end-to-end suite (`cd e2e && npm test`, or only these with `npm run test:a11y`) and in CI.

### Limits

Automated tools cannot find every accessibility problem (commonly quoted figures are between a third and a half), so a perfect score is not proof that the app is easy to use with assistive technology. What was **not** done: a manual test with a screen reader (VoiceOver, NVDA), a keyboard-only pass on every dialog, text-zoom and high-contrast checks, and the PDF payslips (they are generated with jsPDF and are not tagged PDFs, so a screen reader cannot read them in a meaningful order). The Swagger page (`/api/docs`) is third-party UI and was not audited. The drop-down list scan skips one rule ("content must sit in a landmark") because pop-up lists are drawn outside the page landmarks by design.

## Testing

There are three layers. Each one runs without Supabase, secrets or the internet.

| Layer | Where | Command | Tests |
|---|---|---|---|
| Server unit and API tests | `server/` | `npm test` | 683 |
| Client helper tests | `client/` | `npm test` | 124 |
| End-to-end browser tests (Playwright), including 17 accessibility checks | `e2e/` | `npm test` | 78 |

Counts are from the last run on 9 December 2026; the numbers will grow as tests are added.

```bash
cd server && npm test     # payroll maths, tax rules, security helpers, role table, every API route, API docs vs real routes
cd client && npm test     # helper tests (validation, CSV, charts, lists, payroll runs, portal, sign-in security, page titles)
cd e2e && npm test        # a real browser against the real app (see below)
```

### Unit and API tests

API tests use the real Express app against an in-memory fake of Supabase (`server/src/testSupport/fakeSupabase.js`), so no database or network is needed. The fake mimics the payroll lock triggers and the audit log's append-only rule. The SQL migrations themselves are not run by the test suite.

Covered areas: multi-company isolation across every resource (`company.api.test.js`: lists, by-id reads, edits and deletes, cross-company references, roles and last administrator per company, currency decimals, exchange rates saved on locked runs, the overview), payroll maths and rounding, tax edge cases (band boundaries, allowances, caps, rounding), validators, salary history, attendance and leave rules, list parsing and bulk actions, payroll run locking, dashboard overview, the role table (checked against the copy the browser uses), rate limits, TOTP against the RFC 6238 test vectors, secret encryption and backup codes, employee portal access control, the audit log, and the employee import.

### Coverage report

Free and built into Node, no extra tools:

```bash
cd server && npm run test:coverage         # table in the terminal
cd server && npm run test:coverage:lcov    # also writes coverage/lcov.info (git-ignored) for editors and viewers
cd client && npm run test:coverage         # same for the client helpers
```

Server line coverage is about 95 percent. The client figure only counts the helper files in `client/src/lib`, which is where the tests are. The React screens are covered by the end-to-end tests instead of by a coverage number.

### End-to-end tests (Playwright)

The tests in `e2e/` drive Chrome through the real React app (a production build), which talks to the real Express server. Only the database is replaced: the server runs on the same in-memory fake Supabase the API tests use, started by `e2e/harness/api.mjs`. Every test starts from the same small company (4 employees, an admin, an HR user, the demo viewer, an employee with a portal login), put back before each test, so tests do not affect each other and the results do not depend on today's date. Rate limits are switched off for these runs (they have their own unit tests).

First time only:

```bash
cd server && npm install
cd ../client && npm install
cd ../e2e && npm install && npx playwright install chromium
```

Then:

```bash
cd e2e
npm test               # builds the client, starts both servers, runs every journey
npm run test:headed    # watch the browser
npm run test:ui        # Playwright's interactive runner
npm run report         # open the HTML report of the last run
```

Journeys covered (plus the accessibility checks described in [Accessibility and performance](#accessibility-and-performance)): switching between two companies (one in dollars, one in yen), the role changing per company, another company's records being unreachable by address or by a made-up `X-Company-Id`, creating a company, exchange rates and the all-companies overview; sign in and out, wrong password, protected pages; HR restrictions (no audit log, users page or tax rule edits, cannot lock a run, and the server refuses it too); the read-only demo; adding, searching, editing and deactivating employees; running payroll for a month, deleting a draft, locking a run and checking it can never change, downloading a payslip PDF; a leave request made by an employee, approved or rejected by staff and seen again by the employee; the employee portal (only own payslips, only locked months, no admin pages); inviting a user with a temporary password and forcing a new one; and two-factor sign-in with an authenticator code and a one-time backup code.

What this does not prove: the tests never touch a real Supabase project, so the SQL migrations, row-level security and the Render and Vercel setup are not exercised. Use the live site (or a staging Supabase project) for that.

### Continuous integration

Every push and pull request runs [GitHub Actions](.github/workflows/ci.yml) on Node 22 with four jobs: the server job runs `npm ci` and `npm test`; the client job runs `npm ci`, `npm run lint`, `npm test` and `npm run build`; the end-to-end job installs all three folders, restores the cached Playwright browser, and runs `npm test` in `e2e/`. When an end-to-end test fails, the HTML report, screenshots and traces are uploaded as the `playwright-report` artifact on the run's page. No secrets are needed, because the tests use the fake Supabase and the build needs no `.env`. The fourth job builds both Docker images, starts the demo with `docker compose up --wait` and runs `docker/smoke-test.sh`, which checks health, the page, sign-in, demo data, the origin check and the read-only demo through nginx. Older runs of the same branch are cancelled when you push again. To run the same checks locally:

```bash
(cd server && npm ci && npm test)
(cd client && npm ci && npm run lint && npm test && npm run build)
(cd e2e && npm ci && npx playwright install chromium && npm test)
bash docker/smoke-test.sh
```

Dependabot opens one grouped npm update pull request per folder (server, client, e2e) each week, and a monthly pull request when the Docker base images (`node`, `nginx-unprivileged`) have updates (`.github/dependabot.yml`).

## Deployment

Everything below fits in the free tiers. Plans and limits change, so check each provider's current terms.

### 1. Supabase

Use a Supabase project and run migrations 001 to 010 as in [Getting started](#2-create-the-supabase-project-and-run-the-migrations). Using a separate project for production avoids sharing data with local development.

### 2. API on Render

Create a **Web Service** from the repository with these settings.

| Setting | Value |
|---|---|
| Root directory | `server` |
| Build command | `npm install` |
| Start command | `npm start` |

Environment variables:

| Variable | Value |
|---|---|
| `NODE_ENV` | `production` |
| `SUPABASE_URL` | Project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | secret / service_role key |
| `JWT_SECRET` | a long random string |
| `MFA_ENCRYPTION_KEY` | 64 hex characters, only needed if people will use two-factor sign-in (see the variable table above) |
| `TRUST_PROXY` | optional, defaults to `1` in production, which is right for Render |
| `CLIENT_URL` | the exact origin of the Vercel app, for example `https://payroll-pro-lilac.vercel.app`, with no trailing slash |
| `API_DOCS` | optional, `off` hides the public API docs at `/api/docs` |
| `PAYROLL_*`, `DEMO_*` | optional, as described above |

Render supplies `PORT` itself.

### 3. Client on Vercel

Import the repository, set the **root directory** to `client`, framework preset **Vite**, and add:

| Variable | Value |
|---|---|
| `VITE_API_URL` | the Render service URL plus `/api`, for example `https://your-service.onrender.com/api` |
| `VITE_COMPANY_NAME` | optional, shown on payslips |
| `VITE_COMPANY_LOGO` | optional, see [Branded payslips](#branded-payslips) |

`VITE_` variables are read at **build** time, so redeploy after changing them. The app is a single-page app with client-side routes (`/employees`, `/portal`, and so on), so the host must send unknown paths to `index.html`. `client/vercel.json` already contains that rewrite and the security headers. Its Content-Security-Policy allows API calls to `https://*.onrender.com`; if your API is on a custom domain, add that origin to `connect-src` there.

### 4. Cross-site cookies and CORS

- `CLIENT_URL` on the server must equal the client origin exactly, because it is the only origin CORS allows and credentials are enabled.
- With `NODE_ENV=production` the cookie is `SameSite=None; Secure`, so both sites must use HTTPS.
- Some browsers block third-party cookies. If login does not stick, put the client and API on subdomains of one domain.
- After the first deploy, open `/register` on the deployed client to create the admin, then run the seed and demo scripts against the production project if you want the demo buttons to work. The seed refuses production unless you pass `--allow-production`.

## Branded payslips

Payslip PDFs have a header with the company logo and name, the pay period, an employee details box, earnings and deductions tables (income tax and each statutory deduction on their own lines), a highlighted net pay, the employer contributions paid on top of pay, and a footer with the generated date. Bulk files add "Page x of y". Colours match the app (navy and gold), and anything that is not from a locked run carries a "DRAFT PREVIEW" banner and watermark.

Bulk PDFs are available from a run's page, from Payroll Runs (month picker), and from Employees.

To use your own logo and name:

1. Put the logo in `client/public/`, for example `company-logo.png` (SVG, PNG or JPG, a transparent or white background works best).
2. In `client/.env` set `VITE_COMPANY_LOGO=/company-logo.png` and `VITE_COMPANY_NAME=Your Company Ltd`, then restart `npm run dev`. On Vercel add the same variables and redeploy.
3. Without the variables the PayrollPro logo and name are used. Branding code and PDF colours live in `client/src/lib/brand.js`.

## Project structure

```text
Payroll-Pro/
├── client/                      React + Vite app
│   ├── Dockerfile, docker/      image build and nginx config (serves the app, forwards /api)
│   ├── public/                  logos, robots.txt and static files
│   └── src/
│       ├── pages/               admin pages incl. Companies (+ pages/portal for employees)
│       ├── components/          layout, charts, leave, audit, import steps, list toolkit, portal, ui primitives
│       ├── contexts/ hooks/     auth state, list query and bulk hooks
│       ├── lib/                 payslip PDF, currency formatting, brand, CSV, validation, tax rule helpers, list state (+ tests)
│       ├── services/            axios instance and auth calls
│       └── styles/              CSS files and design tokens
├── docs/screenshots/            README images
├── docker/                      smoke-test.sh (builds and checks the Docker demo)
├── docker-compose.yml           demo mode: web (nginx) + api (fake in-memory database)
├── docker-compose.live.yml      real mode override: uses server/.env and your Supabase
├── e2e/                         Playwright tests: tests/ (incl. a11y.spec.js), harness/ (fake-database API and seed data), support/
├── lighthouse/                  `npm run lighthouse`: builds the client, serves it and scores 10 pages (results/ is git-ignored)
├── server/                      Express API (Dockerfile builds its image)
│   ├── scripts/                 seed.js (+ demoCompanies.js), create-demo-user.js, create-demo-employee.js, disable-2fa.js
│   ├── supabase/migrations/     001 to 012 SQL files
│   └── src/
│       ├── docs/                openapi.js (the API description) and swagger.js (serves /api/docs)
│       ├── routes/              URL to controller wiring and role guards
│       ├── controllers/         request handling
│       ├── models/              data access (supabase-js)
│       ├── middleware/          auth, company (the ONE place that picks and checks the active company), access (role guards), portal, security (origin check, no-store)
│       ├── utils/               payroll maths, tax rules and presets, validators, list query, bulk, rate limits, TOTP and secret encryption (+ tests)
│       ├── config/              database client (company-scoped), the active-company context (companyContext.js), payroll settings
│       ├── testSupport/         in-memory fake Supabase for tests
│       ├── demoServer.js        fake-database demo server for Docker (never imported by server.js)
│       ├── health.js            GET /api/health for Docker and uptime checks
│       └── *.api.test.js        API tests
├── LICENSE
└── README.md
```

## Roadmap and known limitations

**Known limitations**

- Companies share one database and are separated by the server (a `company_id` on every row, enforced in one place, with database triggers as a second line of defence); the data is not encrypted per company and there is no per-company backup. The company currency cannot change once a company has payroll runs. Exchange rates are typed in by hand (no live service), a combined report needs a rate for every currency it converts, and an employee works for exactly one company.

- Tax rules cover the common shapes (flat or banded income tax, an allowance, percentage or fixed statutory deductions with a cap), but not everything real tax systems do: contribution bands with thresholds, per-person reliefs, filing status, regional rates or tax on bonuses. The starter examples are simplified.
- Per-employee deductions are percentages of gross only. Fixed amounts are available for statutory deductions.
- Tax is worked out on the month's pay times the number of pay periods, not on cumulative year-to-date earnings.
- Deactivation dates are not stored, so an inactive employee is simply left out of new runs.
- Leave is whole days only, with one yearly allowance per type (no per-employee overrides or carry-over).
- Lists filter, sort and page in memory on the server, which suits a small business but not very large datasets.
- Email covers payslips and notifications only. Invited users still get a one-time temporary password that an administrator hands over; there is no invite link and no password-reset email.
- Rate-limit counters are per server process (they reset on restart and are not shared between instances). Two-factor sign-in covers staff logins only, not the employee portal, and there are no hardware keys or passkeys.
- Creating a salary record and syncing the employee's salary are two database calls, not one transaction.
- The audit log starts when migration 008 is run: earlier changes are not in it. Attendance marked for several employees at once is one entry (with the dates and a count), not one per employee. Sign-in entries for failed attempts and demo visits are throttled. The log never shrinks, so on the free Supabase tier it is worth checking its size now and then. Someone with owner access to the database could still drop the triggers, which is outside what the app can prevent.
- The employee import reads one sheet at a time (the first with data; others can be picked), holds at most 1,000 rows per file and does not create positions. Updates are applied one employee at a time, so a very large update takes a few seconds.
- The migrations are run by hand in the SQL editor. There is no migration runner.

**Ideas**

- Year-to-date (cumulative) tax calculation
- Import positions, deductions and leave balances from a file (employees are covered)
- Email delivery of payslips
- Moving list queries into SQL
- Custom roles with per-permission switches (today the three staff roles are fixed)

## What I learned

- Designing money handling around integer cents from the start, so totals always add up.
- Using database triggers, not only API checks, to make locked payroll runs truly immutable.
- Keeping authorisation on the server: reading the role and the employee link from the database on every request.
- Migrating from MongoDB to Supabase and keeping the API response shape stable so the client did not change.
- Testing an API without a database by building a stateful in-memory fake.
- Deploying across two hosts, and the cookie and CORS details that come with it.

## License

Released under the [MIT License](LICENSE). Copyright (c) 2026 Jason Ugoh.
