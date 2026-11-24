-- Maintenance mode, database layer (A-3) - OFF.
-- Restores exactly the browser write privileges of the released design
-- (allow-list in supabase/verification/release_privilege_audit.sql).
-- After running: release_privilege_audit.sql must say PASS.
-- Idempotent; one transaction.
begin;
set local lock_timeout = '5s';

do $check$
begin
  if to_regprocedure('public.reserve_lesson(uuid)') is null then
    raise exception 'MAINTENANCE OFF ABORTED: release objects not found';
  end if;
end $check$;

grant execute on function
  public.reserve_lesson(uuid),
  public.cancel_reservation(uuid, text),
  public.admin_reserve_lesson(uuid, uuid, boolean),
  public.admin_cancel_reservation(uuid, text, boolean),
  public.admin_set_attendance(uuid, boolean),
  public.admin_delete_lesson(uuid),
  public.admin_convert_visitor_to_member(uuid)
to authenticated;

-- admin-only table writes (RLS policies require is_admin())
grant insert, update, delete on table
  public.announcements, public.lessons, public.plans, public.member_admin_notes
to authenticated;

do $verify$
begin
  if not has_function_privilege('authenticated', 'public.reserve_lesson(uuid)', 'EXECUTE')
     or not has_table_privilege('authenticated', 'public.announcements', 'INSERT') then
    raise exception 'MAINTENANCE OFF ABORTED: privileges not restored';
  end if;
  raise notice 'maintenance OFF: browser write privileges restored - now run release_privilege_audit.sql (must be PASS)';
end $verify$;

commit;
