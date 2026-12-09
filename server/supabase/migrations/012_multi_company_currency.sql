-- Payroll Pro: multiple companies and a currency per company.
-- Run in Supabase Dashboard -> SQL Editor. Safe to re-run (every step checks first). Needs migrations 001 to 011.
--
-- What it does to a database that already holds data:
--   1. creates the "companies" table and ONE company, "Company 1", with the currency the app has always used (USD);
--   2. stamps every existing row of every business table with that company (company_id), without firing the
--      payroll-lock or audit-log triggers (a column added with a default does not touch the rows);
--   3. turns "roles" into the membership table: one row = one login's role IN one company. Every existing login
--      stays in Company 1 with the role it already had. A login can have rows in several companies;
--   4. makes company_id NOT NULL, adds foreign keys and indexes, and makes the "unique" rules per company
--      (employee numbers, position titles, payroll months, ... only have to be unique inside a company);
--   5. adds payroll_runs.currency and payroll_runs.fx_rates (the exchange rates saved with a run when it is locked)
--      and the company_exchange_rates table (rates an administrator types in; there is no live FX service);
--   6. moves the "last active administrator" safeguard from "the whole system" to "each company";
--   7. adds a trigger that refuses a row pointing at another company's row (an employee in company A can never use a
--      position of company B), so the rule holds even if the app has a bug.
-- Existing payslips, locked runs and the audit log keep exactly the figures they had.

-- ---------- companies ----------
create table if not exists public.companies (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(btrim(name)) between 1 and 100),
  legal_name  text,
  country     text,
  currency    text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),   -- ISO 4217
  locale      text not null default 'en-US',                                 -- how amounts and dates are written
  address     text,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

drop trigger if exists companies_set_updated_at on public.companies;
create trigger companies_set_updated_at before update on public.companies
  for each row execute function public.set_updated_at();

-- Exchange rates an administrator typed in. "1 <company currency> = rate <currency>". Used only to add up amounts of
-- different companies in one overview; a locked payroll run keeps its own copy (payroll_runs.fx_rates).
create table if not exists public.company_exchange_rates (
  id               uuid primary key default gen_random_uuid(),
  company_id       uuid not null references public.companies(id) on delete cascade,
  currency         text not null check (currency ~ '^[A-Z]{3}$'),
  rate             numeric(24,10) not null check (rate > 0),
  updated_by_email text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (company_id, currency)
);

drop trigger if exists company_exchange_rates_set_updated_at on public.company_exchange_rates;
create trigger company_exchange_rates_set_updated_at before update on public.company_exchange_rates
  for each row execute function public.set_updated_at();

-- ---------- Company 1, and company_id on every business table ----------
do $$
declare
  c1 uuid;
  t text;
  tables text[] := array[
    'positions', 'employees', 'deduction_types', 'employee_deductions', 'salary_history',
    'payroll_runs', 'payroll_run_lines', 'leave_types', 'leave_requests', 'attendance_records',
    'tax_rule_sets', 'audit_log', 'notifications', 'email_jobs', 'employee_accounts', 'roles'
  ];
begin
  select id into c1 from public.companies order by created_at, id limit 1;
  if c1 is null then
    insert into public.companies (name, currency, locale) values ('Company 1', 'USD', 'en-US') returning id into c1;
  end if;

  foreach t in array tables loop
    if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = t and column_name = 'company_id') then
      -- ADD COLUMN with a default fills the existing rows without running UPDATE triggers (locked runs, append-only log).
      execute format('alter table public.%I add column company_id uuid default %L', t, c1);
      execute format('alter table public.%I alter column company_id drop default', t);
    end if;
    -- rows added between the two statements above (or by a half-finished earlier run) get Company 1 as well
    execute format('alter table public.%I disable trigger user', t);
    execute format('update public.%I set company_id = %L where company_id is null', t, c1);
    execute format('alter table public.%I enable trigger user', t);
    execute format('alter table public.%I alter column company_id set not null', t);
    if not exists (select 1 from pg_constraint where conname = t || '_company_fk') then
      execute format('alter table public.%I add constraint %I foreign key (company_id) references public.companies(id) on delete cascade', t, t || '_company_fk');
    end if;
    execute format('create index if not exists %I on public.%I (company_id)', t || '_company_idx', t);
  end loop;
end $$;

-- ---------- membership: "roles" is now one row per login per company ----------
alter table public.roles add column if not exists is_active boolean not null default true;  -- false = deactivated in THIS company
alter table public.roles add column if not exists created_at timestamptz not null default now();
alter table public.roles drop constraint if exists roles_user_id_role_key;
create unique index if not exists roles_company_user_role_key on public.roles (company_id, user_id, role);

-- ---------- uniqueness is per company ----------
alter table public.positions drop constraint if exists positions_title_key;
create unique index if not exists positions_company_title_key on public.positions (company_id, title);

alter table public.employees drop constraint if exists employees_employee_number_key;
create unique index if not exists employees_company_number_key on public.employees (company_id, employee_number);

alter table public.deduction_types drop constraint if exists deduction_types_name_key;
create unique index if not exists deduction_types_company_name_key on public.deduction_types (company_id, name);

drop index if exists public.leave_types_name_lower_key;
create unique index if not exists leave_types_company_name_key on public.leave_types (company_id, lower(name));

drop index if exists public.payroll_runs_period_key;
create unique index if not exists payroll_runs_company_period_key on public.payroll_runs (company_id, period);

-- ---------- payroll runs remember their currency and the exchange rates used ----------
-- ADD COLUMN with a default does not fire the lock trigger: locked runs keep every figure they had.
alter table public.payroll_runs add column if not exists currency text not null default 'USD' check (currency ~ '^[A-Z]{3}$');
alter table public.payroll_runs add column if not exists fx_rates jsonb;   -- { "NGN": 1540 }: copied from company_exchange_rates when the run is locked

-- ---------- the last active administrator, per company ----------
create or replace function public.other_active_admin_exists(excluded_user uuid, in_company uuid) returns boolean
language sql stable as $$
  select exists (
    select 1 from public.roles r
    where r.role = 'admin' and r.is_active
      and r.company_id = in_company
      and r.user_id <> excluded_user
      and not exists (select 1 from public.staff_accounts s where s.user_id = r.user_id and s.is_active = false)
  );
$$;

create or replace function public.guard_last_admin_role() returns trigger
language plpgsql as $$
begin
  if old.role = 'admin' and old.is_active
     and (tg_op = 'DELETE' or new.role <> 'admin' or not new.is_active) then
    -- deleting a whole company removes its memberships too; that is allowed
    if tg_op = 'DELETE' and not exists (select 1 from public.companies c where c.id = old.company_id) then
      return old;
    end if;
    perform pg_advisory_xact_lock(90091001);
    if not public.other_active_admin_exists(old.user_id, old.company_id) then
      raise exception 'The last active administrator cannot be demoted, deactivated or removed' using errcode = 'P0001';
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;

drop trigger if exists roles_guard_last_admin on public.roles;
create trigger roles_guard_last_admin before update or delete on public.roles
  for each row execute function public.guard_last_admin_role();

-- Deactivation now lives on the membership (roles.is_active); the old whole-login guard would block it wrongly.
drop trigger if exists staff_accounts_guard_last_admin on public.staff_accounts;

-- ---------- a row can only point at rows of its own company ----------
create or replace function public.enforce_same_company() returns trigger
language plpgsql as $$
declare
  col text := tg_argv[0];
  ref text := tg_argv[1];
  val uuid;
  ok boolean;
begin
  val := (to_jsonb(new) ->> col)::uuid;
  if val is null then return new; end if;
  execute format('select exists (select 1 from public.%I where id = $1 and company_id = $2)', ref)
    into ok using val, new.company_id;
  if not ok then
    raise exception 'Cross-company reference refused: % does not belong to this company', col using errcode = '23503';
  end if;
  return new;
end $$;

do $$
declare
  r record;
begin
  for r in select * from (values
    ('employees', 'position_id', 'positions'),
    ('employee_deductions', 'employee_id', 'employees'),
    ('employee_deductions', 'deduction_type_id', 'deduction_types'),
    ('salary_history', 'employee_id', 'employees'),
    ('leave_requests', 'employee_id', 'employees'),
    ('leave_requests', 'leave_type_id', 'leave_types'),
    ('attendance_records', 'employee_id', 'employees'),
    ('employee_accounts', 'employee_id', 'employees'),
    ('payroll_run_lines', 'run_id', 'payroll_runs')
  ) as v(tbl, col, ref) loop
    execute format('drop trigger if exists %I on public.%I', r.tbl || '_' || r.col || '_same_company', r.tbl);
    execute format(
      'create trigger %I before insert or update on public.%I for each row execute function public.enforce_same_company(%L, %L)',
      r.tbl || '_' || r.col || '_same_company', r.tbl, r.col, r.ref
    );
  end loop;
end $$;

-- ---------- Row Level Security: on, no policies (only the server's service-role key can read) ----------
alter table public.companies enable row level security;
alter table public.company_exchange_rates enable row level security;
revoke all on public.companies, public.company_exchange_rates from anon, authenticated;

-- ---------- Privileges for the server's service_role key (same as 002_grants.sql, but the audit log stays read + add only) ----------
grant usage on schema public to service_role;
grant all on all tables    in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant all on all functions in schema public to service_role;
revoke all on public.audit_log from service_role;
grant select, insert on public.audit_log to service_role;
