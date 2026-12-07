-- Payroll Pro: table privileges for the server's service_role key.
-- Run in Supabase Dashboard -> SQL Editor. Safe to re-run.
-- Fixes: "permission denied for table positions" when the tables were created
-- without Supabase's default grants.

grant usage on schema public to service_role;
grant all on all tables    in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant all on all functions in schema public to service_role;

alter default privileges in schema public grant all on tables    to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant all on functions to service_role;
