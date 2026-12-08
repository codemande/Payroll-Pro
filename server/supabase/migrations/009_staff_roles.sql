-- Payroll Pro: HR role and staff user management.
-- Run in Supabase Dashboard -> SQL Editor. Safe to re-run. Changes no existing data.
--
-- Adds:
--   * an "hr" role (day-to-day payroll work; no tax rule editing, audit log, user management or locking runs)
--   * staff_accounts: one row per staff login (admin / hr / viewer) with a "deactivated" switch and a
--     "must change password" flag (used for temporary passwords). A staff login WITHOUT a row (for example the
--     first admin you registered) counts as active and is never forced to change its password.
--   * a database guard so the last active administrator can never be demoted, deactivated or removed,
--     even if two admins try it at the same moment.
-- Needs migrations 001 to 008 to have been run first.

-- ---------- allow the "hr" role (003 added "viewer", 006 added "employee") ----------
alter table public.roles drop constraint if exists roles_role_check;
alter table public.roles add constraint roles_role_check check (role in ('admin', 'hr', 'viewer', 'employee'));

-- ---------- one row per staff login ----------
create table if not exists public.staff_accounts (
  id                   uuid primary key default gen_random_uuid(),
  user_id              uuid not null unique references public.users(id) on delete cascade,
  is_active            boolean not null default true,    -- false = login deactivated by an admin
  must_change_password boolean not null default false,   -- true while the temporary password is still in use
  invited_by           uuid,                             -- no foreign key: the record outlives the inviter
  invited_by_email     text,
  password_changed_at  timestamptz,
  last_login_at        timestamptz,
  deactivated_at       timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);

-- updated_at trigger (function from 001)
drop trigger if exists staff_accounts_set_updated_at on public.staff_accounts;
create trigger staff_accounts_set_updated_at before update on public.staff_accounts
  for each row execute function public.set_updated_at();

-- ---------- Row Level Security: on, no policies (only the server's service-role key can read) ----------
alter table public.staff_accounts enable row level security;

-- ---------- the last active administrator cannot be removed ----------
-- An "active administrator" has the admin role and no staff_accounts row that says is_active = false.
create or replace function public.other_active_admin_exists(excluded_user uuid) returns boolean
language sql stable as $$
  select exists (
    select 1 from public.roles r
    where r.role = 'admin'
      and r.user_id <> excluded_user
      and not exists (select 1 from public.staff_accounts s where s.user_id = r.user_id and s.is_active = false)
  );
$$;

-- Taking the advisory lock makes two simultaneous "demote/deactivate" requests queue up, so each one sees the other's result.
create or replace function public.guard_last_admin_role() returns trigger
language plpgsql as $$
begin
  if old.role = 'admin' and (tg_op = 'DELETE' or new.role <> 'admin') then
    perform pg_advisory_xact_lock(90091001);
    if not public.other_active_admin_exists(old.user_id) then
      raise exception 'The last active administrator cannot be demoted or removed' using errcode = 'P0001';
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;

drop trigger if exists roles_guard_last_admin on public.roles;
create trigger roles_guard_last_admin before update or delete on public.roles
  for each row execute function public.guard_last_admin_role();

create or replace function public.guard_last_admin_active() returns trigger
language plpgsql as $$
begin
  if old.is_active and not new.is_active
     and exists (select 1 from public.roles r where r.user_id = old.user_id and r.role = 'admin') then
    perform pg_advisory_xact_lock(90091001);
    if not public.other_active_admin_exists(old.user_id) then
      raise exception 'The last active administrator cannot be deactivated' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists staff_accounts_guard_last_admin on public.staff_accounts;
create trigger staff_accounts_guard_last_admin before update on public.staff_accounts
  for each row execute function public.guard_last_admin_active();

-- ---------- Privileges for the server's service_role key (same as 002_grants.sql) ----------
grant usage on schema public to service_role;
grant all on all tables    in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant all on all functions in schema public to service_role;
