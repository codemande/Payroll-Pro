-- Payroll Pro: audit log ("who changed what and when").
-- Run in Supabase Dashboard -> SQL Editor. Safe to re-run. Changes no existing data.
-- Needs migrations 001 to 007 to have been run first.
--
-- One row per change: who (user id, email, role at that moment), when, what happened (action), which record
-- (type, id, a readable label), a one-line summary, and for edits the before/after values ({ field: { from, to } }).
-- The app never stores passwords, tokens or other secrets here (the server strips them before writing).
--
-- APPEND-ONLY. Entries can be added and read, never edited or removed:
--   1. The service_role key (the only key the server uses) has its UPDATE / DELETE / TRUNCATE privileges taken away.
--   2. Triggers refuse UPDATE, DELETE and TRUNCATE anyway, so the rule still holds if a privilege is granted back later
--      (for example by re-running a migration that says "grant all on all tables ... to service_role", like 002).
-- The actor columns have no foreign keys on purpose: a history entry must outlive the user or employee it mentions.

create table if not exists public.audit_log (
  id           uuid primary key default gen_random_uuid(),
  created_at   timestamptz not null default now(),
  actor_id     uuid,                       -- the signed-in user (null for seeded demo entries)
  actor_email  text,
  actor_role   text,                       -- admin, viewer, employee
  action       text not null,              -- e.g. employee.update, payroll_run.lock, auth.login
  entity_type  text not null,              -- employee, salary, position, tax_rule, payroll_run, ...
  entity_id    text,
  entity_label text,                       -- readable name at the time ("Ada Obi (#EMP-1001)")
  employee_id  uuid,                       -- the employee this is about, for the History tab on their page
  summary      text not null,
  changes      jsonb,                      -- { field: { from, to } } (create: only "to", delete: only "from")
  metadata     jsonb
);

create index if not exists audit_log_created_idx  on public.audit_log (created_at desc, id desc);
create index if not exists audit_log_employee_idx on public.audit_log (employee_id, created_at desc);
create index if not exists audit_log_actor_idx    on public.audit_log (actor_email, created_at desc);
create index if not exists audit_log_action_idx   on public.audit_log (action, created_at desc);
create index if not exists audit_log_entity_idx   on public.audit_log (entity_type, created_at desc);

-- ---------- append-only enforcement ----------
create or replace function public.audit_log_block_changes() returns trigger
language plpgsql as $$
begin
  raise exception 'The audit log is append-only: entries cannot be changed or deleted' using errcode = 'P0001';
end;
$$;

drop trigger if exists audit_log_no_update on public.audit_log;
create trigger audit_log_no_update before update on public.audit_log
  for each row execute function public.audit_log_block_changes();

drop trigger if exists audit_log_no_delete on public.audit_log;
create trigger audit_log_no_delete before delete on public.audit_log
  for each row execute function public.audit_log_block_changes();

drop trigger if exists audit_log_no_truncate on public.audit_log;
create trigger audit_log_no_truncate before truncate on public.audit_log
  for each statement execute function public.audit_log_block_changes();

-- ---------- Row Level Security: on, no policies (only the server's service-role key can read) ----------
alter table public.audit_log enable row level security;

-- ---------- Privileges: read and add only ----------
grant usage on schema public to service_role;
revoke all on public.audit_log from public, anon, authenticated;
revoke all on public.audit_log from service_role;
grant select, insert on public.audit_log to service_role;
