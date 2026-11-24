-- RESTORED TEST COPY ONLY. NEVER RUN ON PRODUCTION.
--
-- Run AFTER the rehearsal bundle and release_privilege_audit.sql on the copy.
-- The rehearsal re-grants the released privilege design (public read of
-- lessons / plans / announcements, own-row reads for members), so the copy's
-- API would serve real data again while the project still exists. This closes
-- it until the project is deleted. Repeatable. Guard: marker schema.
do $$
begin
  if to_regnamespace('zz_restore_copy') is null then
    raise exception 'RELOCK ABORTED: marker schema zz_restore_copy not found - this is not the restored test copy';
  end if;
end $$;

revoke all privileges on all tables in schema public from anon, authenticated;
revoke all privileges on all sequences in schema public from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;

select 'relocked: anon / authenticated have no privileges in public' as result
where not exists (select 1 from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm')
                  and (has_table_privilege('anon', c.oid, 'SELECT') or has_table_privilege('authenticated', c.oid, 'SELECT')));
