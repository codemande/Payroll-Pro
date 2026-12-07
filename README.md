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
- Dashboard with headcount, payroll and tax totals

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
| `server/` | `npm test` | run the unit and API guard tests (no database needed) |
| `client/` | `npm run dev` | Vite dev server |
| `client/` | `npm test` | run the form-validation and CSV tests |
| `client/` | `npm run build` | production build |
| `client/` | `npm run lint` | ESLint |

## API summary

All routes are under `/api`. Everything except login, logout and first-run register needs a logged-in **admin**.

| Method | Path | Notes |
|---|---|---|
| POST | `/auth/register` | open only while no users exist |
| POST | `/auth/login`, `/auth/logout` | public |
| GET | `/auth/me` | any logged-in user |
| GET, POST | `/employees` | |
| GET, PUT, DELETE | `/employees/:id` | DELETE only for inactive employees; PUT ignores salary |
| GET, POST | `/employees/:id/deductions` | |
| GET, POST | `/employees/:id/salary-history` | server computes previous salary |
| PUT | `/employees/:id/salary-history/:historyId` | |
| GET, POST | `/positions`; PUT, DELETE `/positions/:id` | DELETE blocked while employees use it |
| GET, POST | `/deduction-types`; PUT, DELETE `/deduction-types/:id` | DELETE blocked while in use |
| GET | `/payroll?period=YYYY-MM` | summary for all active employees |
| GET | `/payroll/:id?period=YYYY-MM` | one employee, defaults to the current month |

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
