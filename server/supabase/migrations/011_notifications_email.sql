-- Payroll Pro: in-app notifications, email preferences and the email send log (payslip emails).
-- Run in Supabase Dashboard -> SQL Editor. Safe to re-run. Changes no existing data.
-- Needs migrations 001 to 010 to have been run first.
--
-- notifications             one row per message in a person's bell (leave requests, approvals, locked runs, new payslips).
--                           user_id is the LOGIN (staff or employee portal). read_at null = unread.
-- notification_preferences  one row per login that has changed a setting; no row = everything on.
--                           email_notifications: also send notifications by email. email_payslips: accept payslip emails.
-- email_jobs                the outbox AND the send log. Every email the app tries to send is a row:
--                           queued -> sending -> sent | failed. (An employee with no email address, or who opted out, gets no row.)
--                           attempts counts tries (more than 1 means it was retried). last_error says why it failed.
--                           The email body is NOT stored, except `preview` when the app runs with the fake sender
--                           (demo / test mode), so the demo can show what would have been sent.
-- No foreign keys on run_id / employee_id on purpose: the send log must outlive the employee or run it mentions.

create table if not exists public.notifications (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references public.users(id) on delete cascade,
  kind         text not null,               -- leave_requested, leave_decided, run_locked, payslip_ready, ...
  title        text not null,
  body         text,
  link         text,                        -- app path to open, e.g. /leave or /portal/payslips
  entity_type  text,
  entity_id    text,
  read_at      timestamptz,
  created_at   timestamptz not null default now()
);

create index if not exists notifications_user_created_idx on public.notifications (user_id, created_at desc, id desc);
create index if not exists notifications_unread_idx on public.notifications (user_id) where read_at is null;

create table if not exists public.notification_preferences (
  user_id              uuid primary key references public.users(id) on delete cascade,
  email_notifications  boolean not null default true,
  email_payslips       boolean not null default true,
  updated_at           timestamptz not null default now()
);

create table if not exists public.email_jobs (
  id                   uuid primary key default gen_random_uuid(),
  kind                 text not null check (kind in ('payslip', 'notification', 'test')),
  status               text not null default 'queued' check (status in ('queued', 'sending', 'sent', 'failed')),
  run_id               uuid,                -- payslip emails: the payroll run
  period               text,                -- YYYY-MM
  employee_id          uuid,
  user_id              uuid,                -- notification emails: the login that is being told
  notification_id      uuid,
  to_email             text,
  to_name              text,
  subject              text not null,
  attempts             integer not null default 0,
  max_attempts         integer not null default 3,
  next_attempt_at      timestamptz not null default now(),
  last_error           text,
  provider             text,                -- brevo or fake
  provider_message_id  text,
  preview              jsonb,               -- fake sender only: { text, attachments }
  batch_id             uuid,                -- one click on "Email payslips" = one batch
  queued_by_email      text,
  sent_at              timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);

create index if not exists email_jobs_run_idx    on public.email_jobs (run_id, created_at desc);
create index if not exists email_jobs_status_idx on public.email_jobs (status, next_attempt_at);
create index if not exists email_jobs_sent_idx   on public.email_jobs (sent_at) where status = 'sent';
-- A payslip can be waiting or on its way only once at a time (a double click cannot email twice)
create unique index if not exists email_jobs_payslip_active_idx on public.email_jobs (run_id, employee_id)
  where kind = 'payslip' and status in ('queued', 'sending');

drop trigger if exists email_jobs_set_updated_at on public.email_jobs;
create trigger email_jobs_set_updated_at before update on public.email_jobs
  for each row execute function public.set_updated_at();

drop trigger if exists notification_preferences_set_updated_at on public.notification_preferences;
create trigger notification_preferences_set_updated_at before update on public.notification_preferences
  for each row execute function public.set_updated_at();

-- Row Level Security: on, no policies. Only the server's service-role key can read or write these tables.
alter table public.notifications enable row level security;
alter table public.notification_preferences enable row level security;
alter table public.email_jobs enable row level security;
revoke all on public.notifications, public.notification_preferences, public.email_jobs from anon, authenticated;

-- Privileges for the server's service_role key (same as 002_grants.sql)
grant usage on schema public to service_role;
grant all on all tables    in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant all on all functions in schema public to service_role;
