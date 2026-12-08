-- Payroll Pro: allow a read-only "viewer" role (used by the "Try the demo" login).
-- Run in Supabase Dashboard -> SQL Editor. Safe to re-run. Changes no data.

alter table public.roles drop constraint if exists roles_role_check;
alter table public.roles add constraint roles_role_check check (role in ('admin', 'viewer'));
