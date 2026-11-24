// Builds ONE transactional SQL file from migrations 202611170001-0006 and
// 202611200001_release_hardening for the production release (docs/production-migration-runbook.md). It only writes
// SQL to stdout; it never connects to a database.
//
//   node scripts/build-migration-bundle.mjs > release-202611.sql
//
// Why a bundle: applied file by file, there is a window after 0001/0002 and
// before 0003 in which members may INSERT reservations directly (no capacity /
// deadline checks). In one transaction nobody can observe an intermediate
// state, and any error rolls everything back.
//
// The bundle:
//   * refuses to run if any object of these migrations already exists
//     (partially applied database -> review prod_state_check.sql first);
//   * sets lock_timeout / statement_timeout so it never queues behind a long
//     query for long (a timeout aborts and rolls back; just retry later);
//   * asserts the final state before COMMIT (missing object or a reopened
//     grant -> exception -> rollback).
// 202611160001_initial_schema.sql is NOT included: production already has
// those tables (register it with `supabase migration repair` if desired).
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

// --rehearsal: same SQL, plus a guard that only lets it run on the restored
// test copy (marker schema zz_restore_copy from restore_copy_marker.sql).
// The production bundle (no flag) refuses to run where that marker exists,
// so the two files cannot be swapped by mistake.
const rehearsal = process.argv.includes('--rehearsal');
const TARGET_GUARD = rehearsal
  ? `do $target$
begin
  if to_regnamespace('zz_restore_copy') is null then
    raise exception 'REHEARSAL ABORTED: marker schema zz_restore_copy not found - this is not the restored test copy';
  end if;
end $target$;`
  : `do $target$
begin
  if to_regnamespace('zz_restore_copy') is not null then
    raise exception 'RELEASE ABORTED: this database is the restored TEST copy (zz_restore_copy). Use the --rehearsal bundle here.';
  end if;
end $target$;`;

const dir = new URL('../supabase/migrations/', import.meta.url);
// 0001-0006 plus the release hardening found by the 2026-11-20 production check.
const files = readdirSync(dir).filter((f) => /^(20261117000[1-6]|202611200001)_.*\.sql$/.test(f)).sort();
if (files.length !== 7) throw new Error(`expected 7 migrations, found ${files.length}`);

const parts = files.map((file) => {
  const text = readFileSync(join(dir.pathname.replace(/^\/([A-Za-z]:)/, '$1'), file), 'utf8').replace(/\r\n/g, '\n');
  const lines = text.split('\n');
  const begins = lines.filter((l) => /^\s*begin\s*;\s*$/i.test(l)).length;
  const commits = lines.filter((l) => /^\s*commit\s*;\s*$/i.test(l)).length;
  if (begins !== 1 || commits !== 1) throw new Error(`${file}: expected exactly one top-level begin;/commit; (found ${begins}/${commits})`);
  const body = lines.filter((l) => !/^\s*(begin|commit)\s*;\s*$/i.test(l)).join('\n');
  const sha = createHash('sha256').update(text).digest('hex').slice(0, 16);
  return `-- ===== ${file} (sha256 ${sha}) =====\n${body}\n`;
});

// Counts and md5 of every existing row that the release must preserve.
// Works on the legacy schema (start) and the migrated schema (end).
const DATA_SNAPSHOT = `select
  (select count(*) from public.profiles) as profiles_n,
  (select md5(coalesce(string_agg(concat_ws('|', id, email, full_name, full_name_kana, phone, role, points, plan_id,
          line_user_id, member_number, training_status, tags::text, created_at), E'\\n' order by id), '')) from public.profiles) as profiles_md5,
  (select count(*) from auth.users) as auth_users_n,
  (select md5(coalesce(string_agg(concat_ws('|', id, email, encrypted_password, created_at), E'\\n' order by id), '')) from auth.users) as auth_users_md5,
  (select count(*) from public.reservations) as reservations_n,
  (select md5(coalesce(string_agg(concat_ws('|', id, user_id, lesson_id, coalesce(status, 'confirmed'), used_ticket_id, created_at),
          E'\\n' order by id), '')) from public.reservations) as reservations_md5,
  (select count(*) from public.user_tickets) as tickets_n,
  (select md5(coalesce(string_agg(concat_ws('|', id, user_id, ticket_name, remaining_count, expires_at, is_active, created_at),
          E'\\n' order by id), '')) from public.user_tickets) as tickets_md5,
  (select count(*) from public.lessons) as lessons_n,
  (select md5(coalesce(string_agg(concat_ws('|', id, title, start_time, end_time, capacity, type, google_calendar_event_id, created_at),
          E'\\n' order by id), '')) from public.lessons) as lessons_md5,
  (select count(*) from public.plans) as plans_n,
  (select count(*) from public.announcements) as announcements_n,
  (select md5(coalesce(string_agg(v, E'\\n' order by v), '')) from (
     select md5(id::text || ':' || notes) as v from public.profiles where notes is not null and btrim(notes) <> ''
     union all
     select (xpath('/row/v/text()', r))[1]::text from unnest(xpath('/table/row',
       case when to_regclass('public.member_admin_notes') is not null
            then query_to_xml('select md5(member_id::text || '':'' || notes) as v from public.member_admin_notes', false, false, '')
            else '<table/>'::xml end)) as r) s) as staff_notes_md5`;

const bundleText = (`-- ${rehearsal ? 'REHEARSAL bundle (restored test copy only)' : 'PRODUCTION release bundle'}
-- Release bundle built from (deterministic: same migrations -> same file sha256):
${files.map((f) => `--   ${f}`).join('\n')}
-- Production: apply ONLY with scripts/release/Invoke-ProdRelease.ps1 -Mode Apply
-- (connection from environment variables, never a URI on a command line).
-- (Any error aborts the transaction; COMMIT then only rolls back.)
begin;
set local lock_timeout = '5s';
set local statement_timeout = '120s';

${TARGET_GUARD}

do $guard$
begin
  if to_regprocedure('public.is_admin()') is not null
     or to_regprocedure('public.reserve_lesson(uuid)') is not null
     or to_regclass('public.reservation_events') is not null
     or to_regclass('public.member_admin_notes') is not null
     or to_regclass('public.visitor_verifications') is not null
     or to_regclass('public.member_events') is not null
     or exists (select 1 from pg_policies where schemaname = 'public' and policyname like 'phase0_%') then
    raise exception 'RELEASE ABORTED: objects from 202611170001-0006 already exist. Run supabase/verification/prod_state_check.sql and review.';
  end if;
end $guard$;

-- Data protection: remember every existing row (counts + md5) inside this
-- transaction; the final assertion compares again just before COMMIT.
-- NULL status is compared as 'confirmed' (0003 converts it); staff notes are
-- compared wherever they live (0004 moves them).
create temp table _release_before on commit drop as
${DATA_SNAPSHOT};

${parts.join('\n')}
-- ===== final assertions (any failure rolls back the whole release) =====
do $assert$
declare missing text;
begin
  select string_agg(fn, ', ') into missing from unnest(array[
    'public.is_admin()', 'public.server_now()', 'public.reserve_lesson(uuid)', 'public.cancel_reservation(uuid,text)',
    'public.admin_reserve_lesson(uuid,uuid,boolean)', 'public.admin_cancel_reservation(uuid,text,boolean)',
    'public.admin_set_attendance(uuid,boolean)', 'public.admin_delete_lesson(uuid)',
    'public.admin_convert_visitor_to_member(uuid)', 'public.booking_deadline(public.lessons)',
    'public.cancel_deadline(public.lessons)', 'public.visitor_verification_start(uuid,text,text,text,uuid,text)',
    'public.visitor_reserve_verified(uuid,uuid,text)', 'public.visitor_cancel_with_token(text)'
  ]) as fn where to_regprocedure(fn) is null;
  if missing is not null then raise exception 'RELEASE ABORTED: missing functions: %', missing; end if;

  if has_table_privilege('anon', 'public.profiles', 'SELECT')
     or has_table_privilege('anon', 'public.reservations', 'SELECT')
     or has_table_privilege('authenticated', 'public.reservations', 'INSERT')
     or has_table_privilege('authenticated', 'public.reservations', 'UPDATE')
     or has_table_privilege('authenticated', 'public.reservations', 'DELETE')
     or has_table_privilege('authenticated', 'public.profiles', 'UPDATE')
     or has_table_privilege('anon', 'public.lessons', 'DELETE')
     or not has_table_privilege('authenticated', 'public.profiles', 'SELECT')
     or has_function_privilege('anon', 'public.reserve_lesson(uuid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public._reservation_create(uuid,uuid,uuid,text,boolean)', 'EXECUTE')
     or has_function_privilege('anon', 'public.handle_new_user()', 'EXECUTE')
     or exists (select 1 from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'S'
                and (has_sequence_privilege('anon', c.oid, 'USAGE') or has_sequence_privilege('anon', c.oid, 'UPDATE')
                     or has_sequence_privilege('authenticated', c.oid, 'USAGE') or has_sequence_privilege('authenticated', c.oid, 'UPDATE')))
     or not exists (select 1 from pg_proc where oid = 'public.handle_new_user()'::regprocedure
                    and proconfig @> array['search_path=public, pg_temp']) then
    raise exception 'RELEASE ABORTED: unexpected privilege matrix after migration';
  end if;

  if exists (select 1 from public.profiles where notes is not null) then
    raise exception 'RELEASE ABORTED: staff notes left in profiles.notes';
  end if;
  if exists (select 1 from public.reservations where status is null or status not in ('confirmed', 'attended', 'cancelled')) then
    raise exception 'RELEASE ABORTED: unexpected reservation status';
  end if;

  if exists (select 1 from pg_default_acl d
             where d.defaclrole = 'postgres'::regrole and d.defaclnamespace = 'public'::regnamespace
               and exists (select 1 from aclexplode(d.defaclacl) a
                           where a.grantee in ('anon'::regrole, 'authenticated'::regrole))) then
    raise exception 'RELEASE ABORTED: default privileges still grant anon / authenticated';
  end if;
end $assert$;

do $data$
declare v_before jsonb; v_after jsonb;
begin
  select to_jsonb(b) into v_before from _release_before b;
  select to_jsonb(a) into v_after from (${DATA_SNAPSHOT}) a;
  if v_before is distinct from v_after then
    raise exception 'RELEASE ABORTED: existing data changed. before=% after=%', v_before, v_after;
  end if;
  raise notice 'data protection OK: %', v_after;
end $data$;

commit;
`);

// --out=<path>: write the exact bytes to a file (used by scripts/release/Invoke-ProdRelease.ps1,
// because a PowerShell pipeline would re-encode the line endings and change the sha256).
const outArg = process.argv.find((a) => a.startsWith("--out="));
if (outArg) writeFileSync(outArg.slice(6), bundleText, { flag: "wx" });
else process.stdout.write(bundleText);
