-- Payroll Pro: initial schema for Supabase (Postgres)
-- Run this once in: Supabase Dashboard -> SQL Editor -> New query -> paste -> Run.
-- Safe to re-run: every statement is idempotent.

create extension if not exists pgcrypto;

-- Keeps updated_at current on every UPDATE
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

-- ---------- users / profiles / roles ----------
create table if not exists public.users (
  id            uuid primary key default gen_random_uuid(),
  email         text not null,
  password_hash text not null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create unique index if not exists users_email_lower_key on public.users (lower(email));

create table if not exists public.profiles (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null unique references public.users(id) on delete cascade,
  full_name  text not null check (length(btrim(full_name)) > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.roles (
  id      uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  role    text not null default 'admin' check (role in ('admin')),
  unique (user_id, role)
);

-- ---------- positions ----------
create table if not exists public.positions (
  id         uuid primary key default gen_random_uuid(),
  title      text not null unique,
  department text not null default 'General',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------- employees ----------
create table if not exists public.employees (
  id              uuid primary key default gen_random_uuid(),
  employee_number text not null unique,
  first_name      text,
  last_name       text,
  email           text,
  phone           text,
  position_id     uuid references public.positions(id) on delete set null,
  hire_date       timestamptz not null default now(),
  is_active       boolean not null default true,
  base_salary     numeric(14,2) not null default 0 check (base_salary >= 0),
  tax_rate        numeric(5,2)  not null default 0 check (tax_rate >= 0 and tax_rate <= 100),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists employees_position_idx on public.employees (position_id);

-- ---------- deduction types ----------
create table if not exists public.deduction_types (
  id                 uuid primary key default gen_random_uuid(),
  name               text not null unique,
  description        text,
  default_percentage numeric(5,2) not null default 0 check (default_percentage >= 0 and default_percentage <= 100),
  is_active          boolean not null default true,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

-- ---------- employee deductions ----------
create table if not exists public.employee_deductions (
  id                uuid primary key default gen_random_uuid(),
  employee_id       uuid not null references public.employees(id) on delete cascade,
  deduction_type_id uuid not null references public.deduction_types(id) on delete restrict,
  percentage        numeric(5,2) not null default 0 check (percentage >= 0 and percentage <= 100),
  start_date        timestamptz not null default now(),
  end_date          timestamptz,
  is_active         boolean not null default true,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index if not exists employee_deductions_employee_idx on public.employee_deductions (employee_id);

-- ---------- salary history ----------
create table if not exists public.salary_history (
  id              uuid primary key default gen_random_uuid(),
  employee_id     uuid not null references public.employees(id) on delete cascade,
  previous_salary numeric(14,2),
  new_salary      numeric(14,2),
  effective_date  timestamptz not null default now(),
  reason          text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists salary_history_employee_idx on public.salary_history (employee_id, effective_date desc);

-- ---------- updated_at triggers ----------
do $$
declare t text;
begin
  foreach t in array array['users','profiles','positions','employees','deduction_types','employee_deductions','salary_history']
  loop
    execute format('drop trigger if exists %I_set_updated_at on public.%I', t, t);
    execute format('create trigger %I_set_updated_at before update on public.%I for each row execute function public.set_updated_at()', t, t);
  end loop;
end $$;

-- ---------- Row Level Security ----------
-- The Express server talks to Supabase with the service-role key, which bypasses RLS.
-- Enabling RLS with NO policies means the public anon/authenticated keys can read nothing,
-- so payroll data can never be reached directly from a browser.
alter table public.users               enable row level security;
alter table public.profiles            enable row level security;
alter table public.roles               enable row level security;
alter table public.positions           enable row level security;
alter table public.employees           enable row level security;
alter table public.deduction_types     enable row level security;
alter table public.employee_deductions enable row level security;
alter table public.salary_history      enable row level security;

-- ---------- Privileges for the server's service_role key ----------
grant usage on schema public to service_role;
grant all on all tables    in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant all on all functions in schema public to service_role;

alter default privileges in schema public grant all on tables    to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant all on functions to service_role;
