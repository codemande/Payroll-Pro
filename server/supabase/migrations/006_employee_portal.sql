-- Payroll Pro: employee self-service portal.
-- Run in Supabase Dashboard -> SQL Editor. Safe to re-run. Changes no existing data.
--
-- Adds: an "employee" role, and a table that links one login (users row) to exactly one employee record.
-- Employees sign in with the same form as admins and then only ever reach /api/me/* on the server,
-- which reads the employee id from this table (never from the request).
-- Needs migrations 001 to 005 to have been run first.

-- ---------- allow the "employee" role (003 added "viewer") ----------
alter table public.roles drop constraint if exists roles_role_check;
alter table public.roles add constraint roles_role_check check (role in ('admin', 'viewer', 'employee'));

-- ---------- one portal login per employee ----------
create table if not exists public.employee_accounts (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null unique references public.users(id) on delete cascade,
  employee_id         uuid not null unique references public.employees(id) on delete cascade,
  is_active           boolean not null default true,   -- false = login disabled by an admin
  must_change_password boolean not null default true,  -- true until the employee sets their own password
  is_demo             boolean not null default false,  -- read-only account used by the "Try the employee portal" button
  password_changed_at timestamptz,
  last_login_at       timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

-- updated_at trigger (function from 001)
drop trigger if exists employee_accounts_set_updated_at on public.employee_accounts;
create trigger employee_accounts_set_updated_at before update on public.employee_accounts
  for each row execute function public.set_updated_at();

-- ---------- Row Level Security: on, no policies (only the server's service-role key can read) ----------
alter table public.employee_accounts enable row level security;

-- ---------- Privileges for the server's service_role key (same as 002_grants.sql) ----------
grant usage on schema public to service_role;
grant all on all tables    in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant all on all functions in schema public to service_role;
