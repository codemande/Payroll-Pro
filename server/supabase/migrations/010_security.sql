-- Payroll Pro: two-factor sign-in (authenticator app).
-- Run in Supabase Dashboard -> SQL Editor. Safe to re-run. Changes no existing data.
-- Needs migrations 001 to 009 to have been run first.
--
-- user_mfa: one row per login that has started or finished setting up two-factor sign-in.
--   secret_enc          the authenticator secret, ENCRYPTED by the server (AES-256-GCM, key from MFA_ENCRYPTION_KEY).
--                       The database never sees the plain secret.
--   enabled             false while setup is half done (QR shown, first code not confirmed yet)
--   last_used_step      the last 30-second time step accepted, so one code cannot be used twice
--   backup_code_hashes  keyed hashes of the unused one-time backup codes (the codes themselves are shown once)
--   failed_attempts / locked_until   wrong codes in a row, and the 15-minute lock after 5 of them
-- Deleting a row turns 2FA off for that login (what an admin's "Turn off 2FA" does).

create table if not exists public.user_mfa (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null unique references public.users(id) on delete cascade,
  secret_enc          text not null,
  enabled             boolean not null default false,
  enabled_at          timestamptz,
  last_used_step      bigint,
  backup_code_hashes  jsonb not null default '[]'::jsonb,
  failed_attempts     integer not null default 0,
  locked_until        timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

drop trigger if exists user_mfa_set_updated_at on public.user_mfa;
create trigger user_mfa_set_updated_at before update on public.user_mfa
  for each row execute function public.set_updated_at();

-- Row Level Security: on, no policies. Only the server's service-role key can read or write this table;
-- the public API keys (anon / authenticated) get nothing.
alter table public.user_mfa enable row level security;
revoke all on public.user_mfa from anon, authenticated;

-- Privileges for the server's service_role key (same as 002_grants.sql)
grant usage on schema public to service_role;
grant all on all tables    in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant all on all functions in schema public to service_role;
