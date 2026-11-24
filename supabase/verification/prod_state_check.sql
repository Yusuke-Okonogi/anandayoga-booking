-- READ-ONLY production state check (rev. 2026-11-20b).
--
-- ONE SELECT statement -> ONE result set (one row per section, details as
-- JSON), so it works in the Supabase SQL Editor (which shows only the last
-- result) and in psql. A single SELECT cannot modify data; the only functions
-- used are catalog / privilege lookups and query_to_xml() on fixed SELECT
-- strings below. Output: definitions, booleans and counts only, no names,
-- e-mails, phone numbers or note text.
--
-- psql:  psql "$PROD_DB_URL" -X -A -t -f supabase/verification/prod_state_check.sql > prod_state.json.txt
with
tbl as (
  select c.oid, c.relname, c.relrowsecurity as rls
  from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
),
roles(r) as (values ('anon'), ('authenticated')),
cmds(cmd) as (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE')),
exposure as (
  select t.relname as table_name, ro.r as role, cm.cmd,
         case when cm.cmd = 'DELETE' then has_table_privilege(ro.r, t.oid, 'DELETE')
              else has_any_column_privilege(ro.r, t.oid, cm.cmd) end as granted,
         t.rls,
         (select jsonb_agg(jsonb_build_object('policy', p.policyname, 'permissive', p.permissive,
                  'expr', case when cm.cmd = 'INSERT' then coalesce(p.with_check, p.qual) else p.qual end))
            from pg_policies p
           where p.schemaname = 'public' and p.tablename = t.relname
             and p.cmd in (cm.cmd, 'ALL') and p.roles && array[ro.r, 'public']::name[]) as policies
  from tbl t cross join roles ro cross join cmds cm
),
exposure_verdict as (
  select e.*,
         case
           when not e.granted then 'BLOCKED (no GRANT)'
           when not e.rls then 'OPEN (GRANT + RLS disabled)'
           when e.policies is null or not exists (select 1 from jsonb_array_elements(e.policies) x where x->>'permissive' = 'PERMISSIVE')
             then 'BLOCKED (RLS, no policy)'
           when exists (select 1 from jsonb_array_elements(e.policies) x where x->>'permissive' = 'PERMISSIVE' and coalesce(x->>'expr', 'true') = 'true')
             then 'OPEN (policy allows every row)'
           else 'CONDITIONAL (review policy expression)'
         end as verdict
  from exposure e
)
select section, result from (
  select 0 as ord, '00_meta' as section, jsonb_build_object(
    'db', current_database(), 'pg_version', current_setting('server_version'), 'db_now', now(),
    'db_size', pg_size_pretty(pg_database_size(current_database()))) as result

  -- Anonymous / member write exposure, GRANT and RLS combined (top priority)
  union all select 1, '01_write_exposure_OPEN_or_CONDITIONAL', coalesce(jsonb_agg(jsonb_build_object(
      'table', table_name, 'role', role, 'cmd', cmd, 'verdict', verdict, 'policies', policies)
      order by table_name, role, cmd), '[]'::jsonb)
    from exposure_verdict where verdict not like 'BLOCKED%'
  union all select 2, '02_write_exposure_summary', jsonb_object_agg(table_name || ' / ' || role, cmds)
    from (select table_name, role, string_agg(cmd || '=' || split_part(verdict, ' ', 1), ', ' order by cmd) as cmds
          from exposure_verdict group by table_name, role) s
  union all select 3, '03_sequences_usable_by_api_roles', coalesce(jsonb_agg(jsonb_build_object('sequence', c.relname,
      'anon_usage', has_sequence_privilege('anon', c.oid, 'USAGE'), 'anon_update', has_sequence_privilege('anon', c.oid, 'UPDATE'),
      'auth_usage', has_sequence_privilege('authenticated', c.oid, 'USAGE'), 'auth_update', has_sequence_privilege('authenticated', c.oid, 'UPDATE'))), '[]'::jsonb)
    from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'S'

  union all select 10, '10_migration_history', jsonb_build_object(
      'has_history', to_regclass('supabase_migrations.schema_migrations') is not null,
      'versions', case when to_regclass('supabase_migrations.schema_migrations') is not null then
        (xpath('/row/v/text()', query_to_xml('select string_agg(version, '','' order by version) as v from supabase_migrations.schema_migrations', false, true, '')))[1]::text end)
  union all select 11, '11_migration_markers', jsonb_build_object(
      '0001 is_admin()', to_regprocedure('public.is_admin()') is not null,
      '0001 policy phase0_profiles_select', exists (select 1 from pg_policies where schemaname = 'public' and policyname = 'phase0_profiles_select'),
      '0002 policy lp_lessons_select', exists (select 1 from pg_policies where schemaname = 'public' and policyname = 'lp_lessons_select'),
      '0003 reservations.cancelled_at', exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'reservations' and column_name = 'cancelled_at'),
      '0003 reservations_status_check', exists (select 1 from pg_constraint where conname = 'reservations_status_check'),
      '0003 reservation_events', to_regclass('public.reservation_events') is not null,
      '0003 reserve_lesson(uuid)', to_regprocedure('public.reserve_lesson(uuid)') is not null,
      '0004 member_admin_notes', to_regclass('public.member_admin_notes') is not null,
      '0004 profiles_notes_moved_check', exists (select 1 from pg_constraint where conname = 'profiles_notes_moved_check'),
      '0005 server_now()', to_regprocedure('public.server_now()') is not null,
      '0005 cancel_deadline(lessons)', to_regprocedure('public.cancel_deadline(public.lessons)') is not null,
      '0005 visitor_verifications', to_regclass('public.visitor_verifications') is not null,
      '0006 visitor_verifications.purpose', exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'visitor_verifications' and column_name = 'purpose'),
      '0006 member_events', to_regclass('public.member_events') is not null,
      '0006 admin_convert_visitor_to_member', to_regprocedure('public.admin_convert_visitor_to_member(uuid)') is not null)
  union all select 12, '12_app_rpcs', jsonb_object_agg(fn, case when p.oid is null then to_jsonb('MISSING'::text) else jsonb_build_object(
      'security_definer', p.prosecdef, 'settings', p.proconfig,
      'anon_exec', has_function_privilege('anon', p.oid, 'EXECUTE'), 'auth_exec', has_function_privilege('authenticated', p.oid, 'EXECUTE')) end)
    from unnest(array['public.is_admin()', 'public.server_now()', 'public.reserve_lesson(uuid)', 'public.cancel_reservation(uuid,text)',
      'public.admin_reserve_lesson(uuid,uuid,boolean)', 'public.admin_cancel_reservation(uuid,text,boolean)',
      'public.admin_set_attendance(uuid,boolean)', 'public.admin_delete_lesson(uuid)', 'public.admin_convert_visitor_to_member(uuid)',
      'public.booking_deadline(public.lessons)', 'public.cancel_deadline(public.lessons)']) as fn
    left join pg_proc p on p.oid = to_regprocedure(fn)
  union all select 13, '13_all_public_functions', coalesce(jsonb_agg(jsonb_build_object(
      'fn', p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')', 'security_definer', p.prosecdef,
      'settings', p.proconfig, 'anon_exec', has_function_privilege('anon', p.oid, 'EXECUTE'),
      'auth_exec', has_function_privilege('authenticated', p.oid, 'EXECUTE')) order by p.proname), '[]'::jsonb)
    from pg_proc p where p.pronamespace = 'public'::regnamespace
  union all select 14, '14_rls_and_table_grants', jsonb_agg(jsonb_build_object('table', t.relname, 'rls', t.rls,
      'anon', (select string_agg(x, ',') from unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) x where has_table_privilege('anon', t.oid, x)),
      'authenticated', (select string_agg(x, ',') from unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) x where has_table_privilege('authenticated', t.oid, x)),
      'service_role', (select string_agg(x, ',') from unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE']) x where has_table_privilege('service_role', t.oid, x)))
      order by t.relname)
    from tbl t
  union all select 15, '15_policies', coalesce(jsonb_agg(jsonb_build_object('table', tablename, 'policy', policyname, 'permissive', permissive,
      'roles', roles, 'cmd', cmd, 'using', qual, 'with_check', with_check) order by tablename, policyname), '[]'::jsonb)
    from pg_policies where schemaname = 'public'
  union all select 16, '16_columns', jsonb_object_agg(table_name, cols)
    from (select table_name, jsonb_agg(column_name || ' ' || data_type || case when is_nullable = 'NO' then ' not null' else '' end
                                       || coalesce(' default ' || column_default, '') order by ordinal_position) as cols
          from information_schema.columns where table_schema = 'public' group by table_name) s
  union all select 17, '17_constraints', jsonb_agg(jsonb_build_object('table', conrelid::regclass::text, 'name', conname, 'def', pg_get_constraintdef(oid, true)) order by conrelid::regclass::text, conname)
    from pg_constraint where connamespace = 'public'::regnamespace
  union all select 18, '18_indexes', jsonb_agg(indexdef order by tablename, indexname) from pg_indexes where schemaname = 'public'
  union all select 19, '19_triggers', coalesce(jsonb_agg(jsonb_build_object('on', tgrelid::regclass::text, 'name', tgname, 'enabled', tgenabled,
      'def', pg_get_triggerdef(oid))), '[]'::jsonb)
    from pg_trigger where not tgisinternal
      and (tgrelid = 'auth.users'::regclass or tgrelid in (select oid from pg_class where relnamespace = 'public'::regnamespace))
  union all select 20, '20_default_privileges', coalesce(jsonb_agg(jsonb_build_object('owner', pg_get_userbyid(d.defaclrole), 'type', d.defaclobjtype, 'acl', d.defaclacl::text[])), '[]'::jsonb)
    from pg_default_acl d where d.defaclnamespace = 'public'::regnamespace

  union all select 30, '30_row_counts', jsonb_build_object(
      'profiles', (select count(*) from public.profiles), 'reservations', (select count(*) from public.reservations),
      'lessons', (select count(*) from public.lessons), 'user_tickets', (select count(*) from public.user_tickets),
      'plans', (select count(*) from public.plans), 'announcements', (select count(*) from public.announcements),
      'auth_users', (select count(*) from auth.users))
  union all select 31, '31_data_shape', jsonb_build_object(
      'reservations_by_status', (select jsonb_object_agg(coalesce(status, '<null>'), n) from (select status, count(*) n from public.reservations group by status) s),
      'profiles_by_role', (select jsonb_object_agg(coalesce(role, '<null>'), n) from (select role, count(*) n from public.profiles group by role) s),
      'lessons_by_type', (select jsonb_object_agg(coalesce(type, '<null>'), n) from (select type, count(*) n from public.lessons group by type) s),
      'lessons_future', (select count(*) from public.lessons where start_time > now()),
      'reservations_on_future_lessons', (select count(*) from public.reservations r join public.lessons l on l.id = r.lesson_id where l.start_time > now()),
      'reservations_with_used_ticket', (select count(*) from public.reservations where used_ticket_id is not null),
      'profiles_notes_nonblank', (select count(*) from public.profiles where notes is not null and btrim(notes) <> ''),
      'profiles_notes_blank_only', (select count(*) from public.profiles where notes is not null and btrim(notes) = ''),
      'profiles_tag_visitor', (select count(*) from public.profiles where 'ビジター' = any (coalesce(tags, '{}'))),
      'latest_reservation_at', (select max(created_at) from public.reservations),
      'latest_lesson_change_at', (select max(created_at) from public.lessons))
  union all select 32, '32_preflight_must_be_zero', jsonb_build_object(
      'reservations_status_outside_allowed', (select count(*) from public.reservations where status is not null and status not in ('confirmed', 'attended', 'cancelled')),
      'reservations_duplicate_active_pairs', (select count(*) from (select 1 from public.reservations where coalesce(status, 'confirmed') in ('confirmed', 'attended') group by lesson_id, user_id having count(*) > 1) d),
      'user_tickets_negative', (select count(*) from public.user_tickets where remaining_count < 0),
      'profiles_duplicate_email', (select count(*) from (select 1 from public.profiles where email is not null group by lower(email) having count(*) > 1) d),
      'profiles_without_auth_user', (select count(*) from public.profiles p where not exists (select 1 from auth.users u where u.id = p.id)),
      'auth_users_without_profile', (select count(*) from auth.users u where not exists (select 1 from public.profiles p where p.id = u.id)),
      'lessons_end_before_start', (select count(*) from public.lessons where end_time <= start_time),
      'lessons_capacity_invalid', (select count(*) from public.lessons where capacity is null or capacity <= 0),
      'release_objects_already_exist', (select count(*) from unnest(array['public.reservation_events', 'public.member_admin_notes',
          'public.visitor_verifications', 'public.visitor_cancel_tokens', 'public.member_events']) n where to_regclass(n) is not null),
      'INFO_legacy_cancelled_rows_backfilled_by_0003', (select count(*) from public.reservations where status = 'cancelled'))
  union all select 33, '33_activity', (select jsonb_object_agg(coalesce(state, '<null>'), n) from (select state, count(*) n from pg_stat_activity where datname = current_database() group by state) s)
) sections
order by ord;
