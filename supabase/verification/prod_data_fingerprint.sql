-- READ-ONLY data fingerprint. Run BEFORE and AFTER applying migrations
-- 202611170001-0006; every row must be identical (same count, same md5).
-- Works on both the legacy and the migrated schema:
--   * reservations.status NULL is compared as 'confirmed' (0003 converts it)
--   * staff notes are compared wherever they live (profiles.notes before 0004,
--     public.member_admin_notes after it)
-- Output is counts and md5 hashes only, no personal data.
-- ONE SELECT statement (cannot modify data) -> one result set, so it works in
-- the Supabase SQL Editor as well as psql.

select 'profiles' as dataset, count(*) as rows,
       md5(coalesce(string_agg(concat_ws('|', id, email, full_name, full_name_kana, phone, role, points, plan_id,
                                         line_user_id, member_number, training_status, tags::text, created_at),
                               E'\n' order by id), '')) as fingerprint
from public.profiles
union all
select 'staff_notes', count(*), md5(coalesce(string_agg(v, E'\n' order by v), ''))
from (
  select md5(id::text || ':' || notes) as v from public.profiles where notes is not null and btrim(notes) <> ''
  union all
  select (xpath('/row/v/text()', r))[1]::text
  from unnest(xpath('/table/row',
         case when to_regclass('public.member_admin_notes') is not null
              then query_to_xml('select md5(member_id::text || '':'' || notes) as v from public.member_admin_notes', false, false, '')
              else '<table/>'::xml end)) as r
) s
union all
select 'reservations', count(*),
       md5(coalesce(string_agg(concat_ws('|', id, user_id, lesson_id, coalesce(status, 'confirmed'), used_ticket_id, created_at),
                               E'\n' order by id), ''))
from public.reservations
union all
select 'reservations_active', count(*), null
from public.reservations where coalesce(status, 'confirmed') in ('confirmed', 'attended')
union all
select 'lessons', count(*),
       md5(coalesce(string_agg(concat_ws('|', id, title, description, instructor_name, start_time, end_time, capacity,
                                         difficulty_level, zoom_url, image_url, google_calendar_event_id, type, created_at),
                               E'\n' order by id), ''))
from public.lessons
union all
select 'user_tickets', count(*),
       md5(coalesce(string_agg(concat_ws('|', id, user_id, ticket_name, remaining_count, expires_at, is_active, created_at),
                               E'\n' order by id), ''))
from public.user_tickets
union all
select 'plans', count(*), md5(coalesce(string_agg(concat_ws('|', id, name, created_at), E'\n' order by id), ''))
from public.plans
union all
select 'announcements', count(*),
       md5(coalesce(string_agg(concat_ws('|', id, title, content, target_tags::text, priority, link_url, created_at),
                               E'\n' order by id), ''))
from public.announcements
union all
select 'auth.users', count(*), md5(coalesce(string_agg(id::text, E'\n' order by id), ''))
from auth.users;
