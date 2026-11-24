-- Release hardening, found by the production state check of 2026-11-20.
--
-- Production keeps Supabase's default privileges (new tables / sequences /
-- functions in public are granted ALL to anon and authenticated), because
-- 202611160001_initial_schema.sql is not executed there. Consequences:
--   * identity sequences created by 0003 / 0006 (reservation_events_id_seq,
--     member_events_id_seq) were usable by anon / authenticated;
--   * public.handle_new_user() (SECURITY DEFINER) has no fixed search_path in
--     production (the hardened definition lives only in initial_schema);
--   * every FUTURE table / sequence / function created by postgres in public
--     would again be exposed to the API roles automatically.
--
-- Privileges / function settings only. No data change. Safe to re-run.
-- Same end state as the local stack (initial_schema has the same statements).
begin;

-- 1. Existing sequences: no API role needs them (identity columns do not
--    require USAGE; the RPCs run as the function owner; service_role keeps
--    its privileges).
revoke all privileges on all sequences in schema public from anon, authenticated;

-- 2. Auth trigger function: fixed search_path (body only uses public.profiles,
--    schema-qualified), no direct EXECUTE for anyone. A trigger function needs
--    no EXECUTE privilege for the inserting role when the trigger fires.
alter function public.handle_new_user() set search_path = public, pg_temp;
revoke all on function public.handle_new_user() from public, anon, authenticated;

-- 3. Future objects created by postgres (migrations, SQL Editor) in public:
--    nothing for anon / authenticated unless a migration grants it explicitly.
--    Objects created by supabase_admin keep Supabase's platform defaults
--    (postgres cannot change another role's defaults).
--    Note: PostgreSQL still grants EXECUTE on new functions to PUBLIC by its
--    built-in default; every migration must `revoke all on function ... from
--    public, anon` (all migrations in this repo do), and
--    supabase/verification/release_privilege_audit.sql detects misses.
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on functions from anon, authenticated;

commit;
