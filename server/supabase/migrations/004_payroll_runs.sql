-- Payroll Pro: payroll runs (a month's payslip figures saved as a snapshot, then locked forever).
-- Run in Supabase Dashboard -> SQL Editor. Safe to re-run. Changes no existing data.
--
-- A run is "draft" (can be recalculated or deleted) or "locked" (immutable).
-- Immutability is enforced HERE, in the database, by triggers, so it holds even if the app has a bug.
-- Run and line rows hold plain copies of the figures (and of the employee's name, number and position)
-- with no foreign keys to employees, positions or users, so editing or deleting those later never
-- touches a past payslip.

create table if not exists public.payroll_runs (
  id               uuid primary key default gen_random_uuid(),
  period           text not null check (period ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  status           text not null default 'draft' check (status in ('draft', 'locked')),
  months_per_year  integer not null check (months_per_year between 1 and 24),
  employee_count   integer not null default 0,
  total_gross      numeric(16,2) not null default 0,
  total_tax        numeric(16,2) not null default 0,
  total_deductions numeric(16,2) not null default 0,
  total_net        numeric(16,2) not null default 0,
  skipped_inactive integer not null default 0,   -- inactive employees left out of the run
  skipped_not_hired integer not null default 0,  -- employees whose hire date is after the month
  created_by       uuid,
  created_by_email text,
  locked_at        timestamptz,
  locked_by        uuid,
  locked_by_email  text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check ((status = 'locked') = (locked_at is not null))
);
-- One run per month: a second run for the same month is rejected by the database.
create unique index if not exists payroll_runs_period_key on public.payroll_runs (period);

create table if not exists public.payroll_run_lines (
  id               uuid primary key default gen_random_uuid(),
  run_id           uuid not null references public.payroll_runs(id) on delete cascade,
  employee_id      uuid,            -- plain copy (no foreign key) so a deleted employee keeps their payslip
  employee_number  text not null,
  employee_name    text not null,
  position_title   text,
  department       text,
  hire_date        timestamptz,
  tax_rate         numeric(5,2) not null default 0,
  gross            numeric(14,2) not null,
  tax              numeric(14,2) not null,
  deductions       jsonb not null default '[]'::jsonb,  -- [{ name, percentage, amount }]
  total_deductions numeric(14,2) not null,
  net              numeric(14,2) not null,
  created_at       timestamptz not null default now()
);
create index if not exists payroll_run_lines_run_idx on public.payroll_run_lines (run_id);
create index if not exists payroll_run_lines_employee_idx on public.payroll_run_lines (employee_id);

-- ---------- Immutability once locked ----------
create or replace function public.payroll_runs_guard()
returns trigger language plpgsql as $$
begin
  if old.status = 'locked' then
    raise exception 'Payroll run % is locked and cannot be changed or deleted', old.period
      using errcode = 'P0001';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end $$;

drop trigger if exists payroll_runs_guard_trg on public.payroll_runs;
create trigger payroll_runs_guard_trg
  before update or delete on public.payroll_runs
  for each row execute function public.payroll_runs_guard();

create or replace function public.payroll_run_lines_guard()
returns trigger language plpgsql as $$
declare rid uuid := coalesce(new.run_id, old.run_id);
begin
  if exists (select 1 from public.payroll_runs r where r.id = rid and r.status = 'locked') then
    raise exception 'Payroll run is locked: its payslip lines cannot be changed' using errcode = 'P0001';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end $$;

drop trigger if exists payroll_run_lines_guard_trg on public.payroll_run_lines;
create trigger payroll_run_lines_guard_trg
  before insert or update or delete on public.payroll_run_lines
  for each row execute function public.payroll_run_lines_guard();

-- updated_at on the run (reuses the function from 001)
drop trigger if exists payroll_runs_set_updated_at on public.payroll_runs;
create trigger payroll_runs_set_updated_at before update on public.payroll_runs
  for each row execute function public.set_updated_at();

-- ---------- Row Level Security: on, no policies (only the server's service-role key can read) ----------
alter table public.payroll_runs      enable row level security;
alter table public.payroll_run_lines enable row level security;

-- ---------- Privileges for the server's service_role key (same as 002_grants.sql) ----------
grant usage on schema public to service_role;
grant all on all tables    in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant all on all functions in schema public to service_role;
