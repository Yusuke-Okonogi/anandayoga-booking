-- Maintenance mode, database layer (A-3) - ON.
--
-- Stops every write the BROWSER can make directly against Supabase (RPCs and
-- admin table writes), so nobody can bypass the app's MAINTENANCE_MODE by
-- calling the REST API with their own token. Reads stay available.
--
-- * Only for a database where the 2026-11 release is applied (refuses otherwise:
--   before the release the browser has no write privileges at all).
-- * No data and no schema change: only EXECUTE / INSERT / UPDATE / DELETE
--   privileges of the role `authenticated` are revoked. service_role (server
--   routes, guarded by MAINTENANCE_MODE) is not touched.
-- * Undo with maintenance_off.sql, then run release_privilege_audit.sql (PASS).
-- * Idempotent; one transaction.
begin;
set local lock_timeout = '5s';

do $check$
begin
  if to_regprocedure('public.reserve_lesson(uuid)') is null then
    raise exception 'MAINTENANCE ON ABORTED: release objects not found (pre-release DB has no browser write privileges anyway)';
  end if;
end $check$;

revoke execute on function
  public.reserve_lesson(uuid),
  public.cancel_reservation(uuid, text),
  public.admin_reserve_lesson(uuid, uuid, boolean),
  public.admin_cancel_reservation(uuid, text, boolean),
  public.admin_set_attendance(uuid, boolean),
  public.admin_delete_lesson(uuid),
  public.admin_convert_visitor_to_member(uuid)
from authenticated;

revoke insert, update, delete on table
  public.announcements, public.lessons, public.plans, public.member_admin_notes
from authenticated;

-- verify before COMMIT: no write path left for anon / authenticated
do $verify$
declare n int;
begin
  select count(*) into n from (
    select 1 from pg_proc p cross join unnest(array['anon', 'authenticated']) r
    where p.pronamespace = 'public'::regnamespace and has_function_privilege(r, p.oid, 'EXECUTE')
      and p.proname in ('reserve_lesson', 'cancel_reservation', 'admin_reserve_lesson', 'admin_cancel_reservation',
                        'admin_set_attendance', 'admin_delete_lesson', 'admin_convert_visitor_to_member')
    union all
    select 1 from pg_class c cross join unnest(array['anon', 'authenticated']) r cross join unnest(array['INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) pr
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and has_table_privilege(r, c.oid, pr)
  ) w;
  if n <> 0 then raise exception 'MAINTENANCE ON ABORTED: % write privilege(s) remain', n; end if;
  raise notice 'maintenance ON: browser write privileges revoked';
end $verify$;

commit;
