-- Local development seed (dummy data only, no real people).
-- Runs automatically on `supabase db reset` (local) and is safe to re-run:
-- every row has a fixed key and is upserted.
--
-- Auth users, profiles, tickets and reservations are created by
-- scripts/seed-local-users.mjs through the Auth Admin API, so that
-- auth.users / auth.identities stay consistent with GoTrue.

-- Plans ---------------------------------------------------------------------
insert into public.plans (id, name) values
  ('a0000000-0000-4000-8000-000000000001', '月4回プラン'),
  ('a0000000-0000-4000-8000-000000000002', '月8回プラン'),
  ('a0000000-0000-4000-8000-000000000003', '通い放題プラン'),
  ('a0000000-0000-4000-8000-000000000004', '回数券のみ')
on conflict (id) do update set name = excluded.name;

-- Lessons (relative to today in Asia/Tokyo) ---------------------------------
-- google_calendar_event_id uses the "local-seed-" prefix so the rows are
-- distinguishable from calendar-synced lessons and can be upserted.
with base as (
  select (date_trunc('day', now() at time zone 'Asia/Tokyo')) as d
), src (event_id, day_offset, start_hm, minutes, title, instructor, difficulty, capacity, type) as (
  values
    ('local-seed-01', 0, '10:00', 60, 'モーニングハタヨガ', 'Aiko', 'オールレベルのやさしいクラス', 12, 'normal'),
    ('local-seed-02', 0, '19:30', 75, 'リラックスヨガ', 'Tetsu', 'オールレベルのやさしいクラス', 15, 'normal'),
    ('local-seed-03', 1, '10:00', 60, 'パワーヨガ', 'Tetsu', '中級クラス', 10, 'normal'),
    ('local-seed-04', 1, '18:30', 60, '陰ヨガ', 'Mina', 'オールレベルのやさしいクラス', 4, 'normal'),
    ('local-seed-05', 2, '09:30', 60, 'アシュタンガ入門', 'Aiko', '中級クラス', 8, 'normal'),
    ('local-seed-06', 2, '20:00', 60, '骨盤調整ヨガ', 'Mina', 'オールレベルのやさしいクラス', 15, 'normal'),
    ('local-seed-07', 3, '10:00', 90, 'ヴィンヤサフロー', 'Tetsu', '中級クラス', 12, 'normal'),
    ('local-seed-08', 4, '11:00', 60, 'やさしい呼吸法と瞑想', 'Aiko', 'オールレベルのやさしいクラス', 20, 'normal'),
    ('local-seed-09', 5, '09:00', 60, '朝ヨガ', 'Mina', 'オールレベルのやさしいクラス', 15, 'normal'),
    ('local-seed-10', 5, '13:00', 240, 'RYT200養成講座', 'Tetsu', '★', 15, 'training'),
    ('local-seed-11', 6, '10:00', 60, 'リストラティブヨガ', 'Aiko', 'オールレベルのやさしいクラス', 10, 'normal'),
    ('local-seed-12', 7, '19:00', 60, 'パワーヨガ', 'Tetsu', '中級クラス', 10, 'normal'),
    ('local-seed-13', 8, '10:00', 60, 'モーニングハタヨガ', 'Aiko', 'オールレベルのやさしいクラス', 12, 'normal'),
    ('local-seed-14', 9, '18:30', 60, '陰ヨガ', 'Mina', 'オールレベルのやさしいクラス', 15, 'normal'),
    ('local-seed-15', 3, null, null, 'パーソナルレッスン', 'Aiko', '★', 1, 'personal')
)
insert into public.lessons (google_calendar_event_id, title, description, instructor_name, start_time, end_time, capacity, difficulty_level, type)
select
  s.event_id,
  s.title,
  '開発用ダミーデータ',
  s.instructor,
  case when s.start_hm is null
       then ((b.d + make_interval(days => s.day_offset)) at time zone 'Asia/Tokyo')
       else ((b.d + make_interval(days => s.day_offset) + s.start_hm::time) at time zone 'Asia/Tokyo') end,
  case when s.start_hm is null
       then ((b.d + make_interval(days => s.day_offset) + time '23:59:59') at time zone 'Asia/Tokyo')
       else ((b.d + make_interval(days => s.day_offset) + s.start_hm::time + make_interval(mins => s.minutes)) at time zone 'Asia/Tokyo') end,
  s.capacity,
  s.difficulty,
  s.type
from src s cross join base b
on conflict (google_calendar_event_id) do update set
  title = excluded.title,
  description = excluded.description,
  instructor_name = excluded.instructor_name,
  start_time = excluded.start_time,
  end_time = excluded.end_time,
  capacity = excluded.capacity,
  difficulty_level = excluded.difficulty_level,
  type = excluded.type;

-- Announcements -------------------------------------------------------------
insert into public.announcements (id, title, content, target_tags, priority, link_url) values
  ('b0000000-0000-4000-8000-000000000001', '年末年始の営業について（開発用）', '開発用のダミーお知らせです。全会員に表示されます。', '{}', 10, null),
  ('b0000000-0000-4000-8000-000000000002', '養成講座受講生の皆様へ（開発用）', '「養成講座」タグを持つ会員だけに表示されるダミーお知らせです。', '{養成講座}', 5, null),
  ('b0000000-0000-4000-8000-000000000003', '新クラス開講のお知らせ（開発用）', '開発用のダミーお知らせです。リンク付き。', '{}', 0, 'http://127.0.0.1:3000/booking')
on conflict (id) do update set
  title = excluded.title,
  content = excluded.content,
  target_tags = excluded.target_tags,
  priority = excluded.priority,
  link_url = excluded.link_url;
