-- Payroll Pro: leave and attendance tracking.
-- Run in Supabase Dashboard -> SQL Editor. Safe to re-run. Changes no existing payroll figures.
--
-- Adds: leave types (with a paid/unpaid flag and a yearly allowance), leave requests (pending / approved /
-- rejected), a daily attendance register, and a few "attendance" columns on payroll runs so a locked
-- month keeps the exact unpaid-leave / absence figures it was paid with.
-- Needs migrations 001 to 004 to have been run first.

-- ---------- leave types ----------
create table if not exists public.leave_types (
  id           uuid primary key default gen_random_uuid(),
  name         text not null check (length(btrim(name)) > 0),
  is_paid      boolean not null default true,        -- false = unpaid leave: the days reduce that month's pay
  default_days integer check (default_days is null or (default_days >= 0 and default_days <= 366)),  -- working days per year; null = no limit
  is_active    boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create unique index if not exists leave_types_name_lower_key on public.leave_types (lower(name));

-- Starter leave types, only when the table is empty (edit or add your own on the Leave page).
insert into public.leave_types (name, is_paid, default_days)
select v.name, v.is_paid, v.default_days
from (values
  ('Annual Leave',    true,  20),
  ('Sick Leave',      true,  12),
  ('Unpaid Leave',    false, null::integer),
  ('Maternity Leave', true,  60),
  ('Paternity Leave', true,  10)
) as v(name, is_paid, default_days)
where not exists (select 1 from public.leave_types);

-- ---------- leave requests ----------
create table if not exists public.leave_requests (
  id            uuid primary key default gen_random_uuid(),
  employee_id   uuid not null references public.employees(id) on delete cascade,
  leave_type_id uuid not null references public.leave_types(id) on delete restrict,
  start_date    date not null,
  end_date      date not null,
  days          integer not null check (days >= 1),    -- working days (Mon-Fri, minus holidays) between the dates
  reason        text,
  status        text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  decided_at    timestamptz,
  decided_by_email text,
  decision_note text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  check (end_date >= start_date)
);
create index if not exists leave_requests_employee_idx on public.leave_requests (employee_id, start_date);
create index if not exists leave_requests_status_idx   on public.leave_requests (status);

-- ---------- attendance register ----------
-- One mark per employee per day. Days covered by approved leave are not stored here; the app shows them as "leave".
create table if not exists public.attendance_records (
  id          uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete cascade,
  work_date   date not null,
  status      text not null check (status in ('present', 'absent', 'late')),
  note        text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (employee_id, work_date)
);
create index if not exists attendance_records_date_idx on public.attendance_records (work_date);

-- ---------- updated_at triggers (function from 001) ----------
do $$
declare t text;
begin
  foreach t in array array['leave_types','leave_requests','attendance_records']
  loop
    execute format('drop trigger if exists %I_set_updated_at on public.%I', t, t);
    execute format('create trigger %I_set_updated_at before update on public.%I for each row execute function public.set_updated_at()', t, t);
  end loop;
end $$;

-- ---------- payroll runs: store the attendance figures with each payslip ----------
-- ADD COLUMN with a default does not fire the lock triggers from 004 and does not change any stored row:
-- existing (locked) runs simply read as "no attendance deduction", exactly the figures they were locked with.
alter table public.payroll_run_lines add column if not exists working_days      integer      not null default 0;
alter table public.payroll_run_lines add column if not exists unpaid_leave_days integer      not null default 0;
alter table public.payroll_run_lines add column if not exists absent_days       integer      not null default 0;
alter table public.payroll_run_lines add column if not exists daily_rate        numeric(14,2) not null default 0;
alter table public.payroll_run_lines add column if not exists attendance_deduction numeric(14,2) not null default 0;
alter table public.payroll_runs      add column if not exists total_attendance_deduction numeric(16,2) not null default 0;

-- ---------- Row Level Security: on, no policies (only the server's service-role key can read) ----------
alter table public.leave_types         enable row level security;
alter table public.leave_requests      enable row level security;
alter table public.attendance_records  enable row level security;

-- ---------- Privileges for the server's service_role key (same as 002_grants.sql) ----------
grant usage on schema public to service_role;
grant all on all tables    in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant all on all functions in schema public to service_role;
