-- Payroll Pro: configurable tax and statutory deductions (not tied to any country).
-- Run in Supabase Dashboard -> SQL Editor. Safe to re-run. Changes no existing data.
-- Needs migrations 001 to 006 to have been run first.
--
-- A rule set is one small document: income tax method (flat, progressive bands or each employee's own rate),
-- a tax-free allowance, the bands, and the statutory deductions (pension, social security, ...) with an
-- employee share and an employer share. Rule sets have an effective date: the one in force for a month is the
-- active set with the latest effective date on or before that month.
-- Payroll runs keep a COPY of the rules they were made under (payroll_runs.tax_rules), and run lines keep their
-- own tax detail and employer contributions, so changing the rules later never changes a locked payslip.

create table if not exists public.tax_rule_sets (
  id               uuid primary key default gen_random_uuid(),
  name             text not null check (char_length(name) between 1 and 100),
  description      text,
  effective_from   date not null,
  is_active        boolean not null default true,
  is_example       boolean not null default false,   -- loaded from a starter preset
  preset_key       text,
  tax_method       text not null default 'none' check (tax_method in ('none', 'employee_rate', 'flat', 'progressive')),
  flat_rate        numeric(5,2) not null default 0 check (flat_rate between 0 and 100),
  annual_allowance numeric(14,2) not null default 0 check (annual_allowance >= 0),
  brackets         jsonb not null default '[]'::jsonb,   -- [{ from, to, rate }] on annual taxable income, last "to" is null
  contributions    jsonb not null default '[]'::jsonb,   -- [{ name, type, employeeValue, employerValue, baseCap, reducesTaxableIncome }]
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index if not exists tax_rule_sets_effective_idx on public.tax_rule_sets (effective_from desc);

drop trigger if exists tax_rule_sets_set_updated_at on public.tax_rule_sets;
create trigger tax_rule_sets_set_updated_at before update on public.tax_rule_sets
  for each row execute function public.set_updated_at();

-- ---------- what a payroll run keeps ----------
alter table public.payroll_runs
  add column if not exists tax_rules      jsonb,                              -- copy of the rule set used (null = employees' own tax rates)
  add column if not exists total_employer numeric(16,2) not null default 0;  -- employer share of statutory deductions

alter table public.payroll_run_lines
  add column if not exists tax_detail             jsonb,                              -- { method, rate, taxableIncome, bands }
  add column if not exists employer_contributions jsonb not null default '[]'::jsonb, -- [{ name, percentage, amount }]
  add column if not exists employer_total         numeric(14,2) not null default 0;
-- Statutory lines sit in the existing "deductions" column with kind = 'statutory'; fixed amounts have a null percentage.

-- ---------- Row Level Security: on, no policies (only the server's service-role key can read) ----------
alter table public.tax_rule_sets enable row level security;

-- ---------- Privileges for the server's service_role key (same as 002_grants.sql) ----------
grant usage on schema public to service_role;
grant all on all tables    in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant all on all functions in schema public to service_role;