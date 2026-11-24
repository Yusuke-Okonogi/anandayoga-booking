-- READ-ONLY privilege audit AFTER the release (rev. 2026-11-21).
-- ONE SELECT statement; works in the Supabase SQL Editor and psql.
-- Compares every privilege anon / authenticated hold in schema public
-- (tables, columns, sequences, functions - including grants via PUBLIC)
-- with the exact allow-list of the released design, and checks RLS,
-- admin-only write policies, legacy policies and default privileges.
-- Pass condition: the first row says PASS (every other row is a finding).
with
actual as (
  select 'table:' || c.relname || ':' || r || ':' || p as k
  from pg_class c cross join unnest(array['anon', 'authenticated']) r
       cross join unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p
  where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm') and has_table_privilege(r, c.oid, p)
  union all
  select 'column:' || c.relname || '.' || a.attname || ':' || r || ':' || p
  from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
       cross join unnest(array['anon', 'authenticated']) r cross join unnest(array['SELECT', 'INSERT', 'UPDATE']) p
  where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm')
    and has_column_privilege(r, c.oid, a.attnum, p) and not has_table_privilege(r, c.oid, p)
  union all
  select 'sequence:' || c.relname || ':' || r || ':' || p
  from pg_class c cross join unnest(array['anon', 'authenticated']) r cross join unnest(array['USAGE', 'SELECT', 'UPDATE']) p
  where c.relnamespace = 'public'::regnamespace and c.relkind = 'S' and has_sequence_privilege(r, c.oid, p)
  union all
  select 'function:' || p.oid::regprocedure::text || ':' || r || ':EXECUTE'
  from pg_proc p cross join unnest(array['anon', 'authenticated']) r
  where p.pronamespace = 'public'::regnamespace and has_function_privilege(r, p.oid, 'EXECUTE')
),
allowed(k) as (values
  -- public read
  ('table:announcements:anon:SELECT'), ('table:lessons:anon:SELECT'), ('table:plans:anon:SELECT'),
  ('table:announcements:authenticated:SELECT'), ('table:lessons:authenticated:SELECT'), ('table:plans:authenticated:SELECT'),
  -- admin writes (RLS: is_admin())
  ('table:announcements:authenticated:INSERT'), ('table:announcements:authenticated:UPDATE'), ('table:announcements:authenticated:DELETE'),
  ('table:lessons:authenticated:INSERT'), ('table:lessons:authenticated:UPDATE'), ('table:lessons:authenticated:DELETE'),
  ('table:plans:authenticated:INSERT'), ('table:plans:authenticated:UPDATE'), ('table:plans:authenticated:DELETE'),
  ('table:member_admin_notes:authenticated:SELECT'), ('table:member_admin_notes:authenticated:INSERT'),
  ('table:member_admin_notes:authenticated:UPDATE'), ('table:member_admin_notes:authenticated:DELETE'),
  -- own row / admin (RLS)
  ('table:profiles:authenticated:SELECT'), ('table:reservations:authenticated:SELECT'), ('table:user_tickets:authenticated:SELECT'),
  ('table:reservation_events:authenticated:SELECT'), ('table:member_events:authenticated:SELECT'),
  -- RPCs
  ('function:is_admin():authenticated:EXECUTE'),
  ('function:reserve_lesson(uuid):authenticated:EXECUTE'),
  ('function:cancel_reservation(uuid,text):authenticated:EXECUTE'),
  ('function:admin_reserve_lesson(uuid,uuid,boolean):authenticated:EXECUTE'),
  ('function:admin_cancel_reservation(uuid,text,boolean):authenticated:EXECUTE'),
  ('function:admin_set_attendance(uuid,boolean):authenticated:EXECUTE'),
  ('function:admin_delete_lesson(uuid):authenticated:EXECUTE'),
  ('function:admin_convert_visitor_to_member(uuid):authenticated:EXECUTE'),
  ('function:booking_deadline(lessons):anon:EXECUTE'), ('function:booking_deadline(lessons):authenticated:EXECUTE'),
  ('function:cancel_deadline(lessons):anon:EXECUTE'), ('function:cancel_deadline(lessons):authenticated:EXECUTE'),
  ('function:lesson_booking_deadline(timestamp with time zone,text):anon:EXECUTE'),
  ('function:lesson_booking_deadline(timestamp with time zone,text):authenticated:EXECUTE'),
  ('function:lesson_cancel_deadline(timestamp with time zone,text):anon:EXECUTE'),
  ('function:lesson_cancel_deadline(timestamp with time zone,text):authenticated:EXECUTE'),
  ('function:server_now():anon:EXECUTE'), ('function:server_now():authenticated:EXECUTE')
),
findings as (
  select 'UNEXPECTED privilege' as finding, k as detail from actual where k not in (select k from allowed)
  union all
  select 'MISSING privilege (app feature will fail)', k from allowed where k not in (select k from actual)
  union all
  select 'RLS disabled', c.relname from pg_class c
  where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and not c.relrowsecurity
  union all
  -- every policy that lets authenticated write must be admin-gated
  select 'write policy not admin-gated', tablename || '.' || policyname from pg_policies
  where schemaname = 'public' and cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL')
    and coalesce(with_check, '') || coalesce(qual, '') not like '%is_admin()%'
    and tablename not in ('reservations')  -- reservations: no write GRANT at all (RPC only)
  union all
  select 'legacy policy still present', tablename || '.' || policyname from pg_policies
  where schemaname = 'public' and policyname in ('Enable all for plans', 'Enable all for reservations', 'Enable all for user_tickets',
    'Enable delete for everyone', 'Enable insert for everyone', 'Enable update for everyone', 'Enable read for all',
    'Enable write for admin', 'Lessons are viewable by everyone.', 'Public profiles are viewable by everyone.',
    'Users can insert their own profile.', 'Users can update their own profile.')
  union all
  select 'default privileges still grant API roles (owner postgres)', d.defaclobjtype::text || ' -> ' || a.grantee::regrole::text
  from pg_default_acl d cross join lateral aclexplode(d.defaclacl) a
  where d.defaclrole = 'postgres'::regrole and d.defaclnamespace = 'public'::regnamespace
    and a.grantee in ('anon'::regrole, 'authenticated'::regrole)
  union all
  select 'SECURITY DEFINER without fixed search_path', p.oid::regprocedure::text from pg_proc p
  where p.pronamespace = 'public'::regnamespace and p.prosecdef
    and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) s where s like 'search_path=%')
  union all
  select 'auth trigger missing', 'on auth.users -> public.handle_new_user()'
  where not exists (select 1 from pg_trigger where tgrelid = 'auth.users'::regclass and not tgisinternal
                    and tgfoid = 'public.handle_new_user()'::regprocedure and tgenabled <> 'D')
)
select 0 as ord, case when count(*) = 0 then 'PASS' else 'FAIL' end as finding,
       count(*) || ' finding(s); ' || (select count(*) from actual) || ' privileges checked' as detail
from findings
union all
select 1, finding, detail from findings
order by ord, finding, detail;
