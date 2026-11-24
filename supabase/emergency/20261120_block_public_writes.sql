-- EMERGENCY (NOT APPLIED). Run only after the owner has reviewed the
-- prod_state_check.sql result and approved it.
--
-- Closes the writes found in the 2026-11-17 snapshot:
--   lessons / plans / announcements: GRANT ALL to anon and authenticated
--   + permissive policies USING (true) / WITH CHECK (true)
--   -> anyone holding the public anon key (shipped in the site's JavaScript)
--      can insert / update / delete lessons, plans and announcements, and
--      anyone who signs up (authenticated) can do the same.
--
-- What this does (privileges only; no data, no policy, no RLS change):
--   * anon and authenticated keep SELECT on the three tables (the public
--     schedule, plans and news keep working);
--   * INSERT / UPDATE / DELETE / TRUNCATE / REFERENCES / TRIGGER are revoked;
--   * anon / authenticated lose USAGE / UPDATE on public sequences.
-- Not affected: service_role (Google Calendar sync, admin API routes),
--   profiles / reservations / user_tickets (already no grants), RPCs.
-- Side effect until the release bundle (0001-0006) is applied: the admin
--   screen can no longer edit lessons / plans / announcements from the
--   browser (those edits run with the admin's authenticated session).
--   The release bundle re-grants them, gated by is_admin() in RLS.
--
-- Safe to re-run. Revert (re-opens the hole, do not use unless instructed):
--   grant all on table public.lessons, public.plans, public.announcements to anon, authenticated;
begin;
set local lock_timeout = '5s';

revoke insert, update, delete, truncate, references, trigger
  on table public.lessons, public.plans, public.announcements from anon, authenticated;
grant select on table public.lessons, public.plans, public.announcements to anon, authenticated;
revoke usage, update on all sequences in schema public from anon, authenticated;

do $check$
begin
  if has_table_privilege('anon', 'public.lessons', 'INSERT') or has_table_privilege('anon', 'public.lessons', 'UPDATE')
     or has_table_privilege('anon', 'public.lessons', 'DELETE') or has_table_privilege('anon', 'public.plans', 'DELETE')
     or has_table_privilege('anon', 'public.announcements', 'INSERT') or has_table_privilege('authenticated', 'public.announcements', 'UPDATE')
     or not has_table_privilege('anon', 'public.lessons', 'SELECT') then
    raise exception 'EMERGENCY FIX ABORTED: unexpected privileges';
  end if;
end $check$;

commit;
