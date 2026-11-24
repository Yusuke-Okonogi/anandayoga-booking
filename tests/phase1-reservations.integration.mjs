// Phase 1 reservation RPC tests against the LOCAL Supabase stack.
// Usage: node --env-file=.env.local tests/phase1-reservations.integration.mjs
// Creates its own users / lessons (prefix phase1-test) and removes them at the end.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
if (!['127.0.0.1', 'localhost'].includes(new URL(url).hostname)) throw new Error('Refusing: not a local Supabase URL');
const opts = { auth: { autoRefreshToken: false, persistSession: false } };
const service = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, opts);

const runId = randomBytes(3).toString('hex');
const createdUserIds = [];
const createdLessonIds = [];

async function makeUser(label, { tags = [] } = {}) {
  const email = `phase1-test-${runId}-${label}@example.test`;
  const password = randomBytes(18).toString('base64url');
  const { data, error } = await service.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: `P1 ${label}` } });
  if (error) throw error;
  createdUserIds.push(data.user.id);
  if (tags.length) {
    const r = await service.from('profiles').update({ tags }).eq('id', data.user.id);
    if (r.error) throw r.error;
  }
  const client = createClient(url, anonKey, opts);
  const s = await client.auth.signInWithPassword({ email, password });
  if (s.error) throw s.error;
  return { id: data.user.id, client };
}

async function makeLesson(label, { startsInMinutes = 48 * 60, capacity = 10, type = 'normal' } = {}) {
  const start = new Date(Date.now() + startsInMinutes * 60_000);
  const { data, error } = await service.from('lessons').insert({
    google_calendar_event_id: `phase1-test-${runId}-${label}`,
    title: `P1テスト ${label}`, instructor_name: 'Test', capacity, type,
    start_time: start.toISOString(), end_time: new Date(start.getTime() + 3600_000).toISOString(),
  }).select('id').single();
  if (error) throw error;
  createdLessonIds.push(data.id);
  return data.id;
}

const activeCount = async (lessonId) => (await service.from('reservations').select('id', { count: 'exact', head: true })
  .eq('lesson_id', lessonId).in('status', ['confirmed', 'attended'])).count;
const statusOf = async (id) => (await service.from('reservations').select('status').eq('id', id).single()).data.status;
const lastEvent = async (id) => (await service.from('reservation_events').select('event, source, admin_override, detail').eq('reservation_id', id).order('id', { ascending: false }).limit(1).single()).data;
const code = (r) => r.error?.message;

const results = [];
async function check(name, fn) {
  try { await fn(); results.push({ name, ok: true }); }
  catch (error) { results.push({ name, ok: false, error: error.message }); }
}

const admin = createClient(url, anonKey, opts);
{
  const { error } = await admin.auth.signInWithPassword({ email: process.env.DEV_ADMIN_EMAIL, password: process.env.DEV_ADMIN_PASSWORD });
  if (error) throw new Error('dev admin sign-in failed');
}
// Snapshots of pre-existing ticket data. The test compares before/after instead
// of assuming an empty database, so legacy rows (e.g. reservations that already
// reference a ticket) do not make it fail.
const ticketsBefore = (await service.from('user_tickets').select('id, remaining_count, is_active').order('id')).data;
const usedTicketRefsBefore = (await service.from('reservations').select('id, used_ticket_id').not('used_ticket_id', 'is', null).order('id')).data;
const createdTicketIds = [];

try {
  const members = [];
  for (let i = 0; i < 8; i++) members.push(await makeUser(`m${i}`));
  const [A, B] = members;

  await check('last seat: 8 concurrent members, capacity 3 with 2 taken -> exactly 1 wins', async () => {
    const lesson = await makeLesson('last-seat', { capacity: 3 });
    for (const m of members.slice(0, 2)) assert.ifError((await admin.rpc('admin_reserve_lesson', { p_lesson_id: lesson, p_user_id: m.id })).error);
    const racers = members.slice(2);
    const outcomes = await Promise.all(racers.map((m) => m.client.rpc('reserve_lesson', { p_lesson_id: lesson })));
    const wins = outcomes.filter((r) => !r.error);
    assert.equal(wins.length, 1, `wins=${wins.length}`);
    assert.ok(outcomes.filter((r) => r.error).every((r) => code(r) === 'LESSON_FULL'), outcomes.map(code).join(','));
    assert.equal(await activeCount(lesson), 3);
  });

  await check('last seat: capacity 1, 8 concurrent members -> exactly 1 wins (x5 rounds)', async () => {
    for (let round = 0; round < 5; round++) {
      const lesson = await makeLesson(`single-${round}`, { capacity: 1 });
      const outcomes = await Promise.all(members.map((m) => m.client.rpc('reserve_lesson', { p_lesson_id: lesson })));
      assert.equal(outcomes.filter((r) => !r.error).length, 1);
      assert.equal(await activeCount(lesson), 1);
    }
  });

  await check('same member, 6 concurrent requests -> 1 reservation, rest ALREADY_RESERVED', async () => {
    const lesson = await makeLesson('dup', { capacity: 10 });
    const outcomes = await Promise.all(Array.from({ length: 6 }, () => A.client.rpc('reserve_lesson', { p_lesson_id: lesson })));
    assert.equal(outcomes.filter((r) => !r.error).length, 1);
    assert.ok(outcomes.filter((r) => r.error).every((r) => code(r) === 'ALREADY_RESERVED'), outcomes.map(code).join(','));
    assert.equal(await activeCount(lesson), 1);
    const again = await A.client.rpc('reserve_lesson', { p_lesson_id: lesson });
    assert.equal(code(again), 'ALREADY_RESERVED');
  });

  await check('booking deadline: 61 min before start OK, 59 min before start refused', async () => {
    const open = await makeLesson('deadline-open', { startsInMinutes: 61 });
    const closed = await makeLesson('deadline-closed', { startsInMinutes: 59 });
    assert.ifError((await A.client.rpc('reserve_lesson', { p_lesson_id: open })).error);
    assert.equal(code(await A.client.rpc('reserve_lesson', { p_lesson_id: closed })), 'DEADLINE_PASSED');
    assert.equal(await activeCount(closed), 0);
  });

  await check('cancel deadline: member refused inside 1 hour; admin needs explicit override', async () => {
    const lesson = await makeLesson('cancel-deadline', { startsInMinutes: 59 });
    const { data: id, error } = await admin.rpc('admin_reserve_lesson', { p_lesson_id: lesson, p_user_id: A.id, p_override: true });
    assert.ifError(error);
    assert.equal((await lastEvent(id)).admin_override, true, 'late booking is recorded as an override');
    assert.equal(code(await A.client.rpc('cancel_reservation', { p_reservation_id: id })), 'CANCEL_DEADLINE_PASSED');
    assert.equal(code(await admin.rpc('admin_cancel_reservation', { p_reservation_id: id })), 'CANCEL_DEADLINE_PASSED');
    assert.ifError((await admin.rpc('admin_cancel_reservation', { p_reservation_id: id, p_reason: '体調不良の連絡', p_override: true })).error);
    assert.equal(await statusOf(id), 'cancelled');
    const ev = await lastEvent(id);
    assert.equal(ev.event, 'cancelled'); assert.equal(ev.source, 'admin'); assert.equal(ev.admin_override, true);
  });

  await check('capacity change: lowering capacity keeps bookings but blocks new ones until seats free up', async () => {
    const lesson = await makeLesson('capacity-change', { capacity: 3 });
    const ids = [];
    for (const m of [A, B]) { const r = await m.client.rpc('reserve_lesson', { p_lesson_id: lesson }); assert.ifError(r.error); ids.push(r.data); }
    assert.ifError((await admin.from('lessons').update({ capacity: 1 }).eq('id', lesson)).error);
    assert.equal(await activeCount(lesson), 2, 'existing reservations are not removed');
    const C = members[2];
    assert.equal(code(await C.client.rpc('reserve_lesson', { p_lesson_id: lesson })), 'LESSON_FULL');
    assert.ifError((await A.client.rpc('cancel_reservation', { p_reservation_id: ids[0] })).error);
    assert.equal(code(await C.client.rpc('reserve_lesson', { p_lesson_id: lesson })), 'LESSON_FULL', '1 active = capacity 1');
    assert.ifError((await admin.from('lessons').update({ capacity: 2 }).eq('id', lesson)).error);
    assert.ifError((await C.client.rpc('reserve_lesson', { p_lesson_id: lesson })).error);
    assert.equal(await activeCount(lesson), 2);
  });

  await check('cancel then re-book: allowed, history kept, cancelled row does not count', async () => {
    const lesson = await makeLesson('rebook', { capacity: 1 });
    const first = await A.client.rpc('reserve_lesson', { p_lesson_id: lesson });
    assert.ifError(first.error);
    assert.equal(code(await B.client.rpc('reserve_lesson', { p_lesson_id: lesson })), 'LESSON_FULL');
    assert.ifError((await A.client.rpc('cancel_reservation', { p_reservation_id: first.data, p_reason: '予定変更' })).error);
    assert.equal(code(await A.client.rpc('cancel_reservation', { p_reservation_id: first.data })), 'ALREADY_CANCELLED');
    const second = await A.client.rpc('reserve_lesson', { p_lesson_id: lesson });
    assert.ifError(second.error);
    assert.notEqual(second.data, first.data);
    const { data: rows } = await service.from('reservations').select('id, status, cancelled_at, cancelled_by, cancellation_reason').eq('lesson_id', lesson).order('created_at');
    assert.equal(rows.length, 2);
    assert.equal(rows[0].status, 'cancelled'); assert.ok(rows[0].cancelled_at); assert.equal(rows[0].cancelled_by, A.id); assert.equal(rows[0].cancellation_reason, '予定変更');
    assert.equal(rows[1].status, 'confirmed'); assert.equal(rows[1].cancelled_at, null);
  });

  await check("another member's reservation cannot be cancelled", async () => {
    const lesson = await makeLesson('foreign-cancel');
    const { data: id } = await A.client.rpc('reserve_lesson', { p_lesson_id: lesson });
    assert.equal(code(await B.client.rpc('cancel_reservation', { p_reservation_id: id })), 'RESERVATION_NOT_FOUND');
    assert.equal(await statusOf(id), 'confirmed');
  });

  await check('admin exceptions are explicit: full lesson needs p_override, recorded in audit log', async () => {
    const lesson = await makeLesson('admin-override', { capacity: 1 });
    const normal = await admin.rpc('admin_reserve_lesson', { p_lesson_id: lesson, p_user_id: A.id });
    assert.ifError(normal.error);
    assert.equal((await lastEvent(normal.data)).admin_override, false, 'within the rules = not an override');
    assert.equal(code(await admin.rpc('admin_reserve_lesson', { p_lesson_id: lesson, p_user_id: B.id })), 'LESSON_FULL');
    const forced = await admin.rpc('admin_reserve_lesson', { p_lesson_id: lesson, p_user_id: B.id, p_override: true });
    assert.ifError(forced.error);
    const ev = await lastEvent(forced.data);
    assert.equal(ev.admin_override, true); assert.equal(ev.detail.over_capacity, true);
    assert.equal(await activeCount(lesson), 2);
    assert.equal(code(await admin.rpc('admin_reserve_lesson', { p_lesson_id: lesson, p_user_id: B.id, p_override: true })), 'ALREADY_RESERVED', 'override never allows duplicates');
  });

  await check('check-in rules: attended cannot be member-cancelled; cancelled cannot be checked in', async () => {
    const lesson = await makeLesson('checkin');
    const { data: id } = await A.client.rpc('reserve_lesson', { p_lesson_id: lesson });
    assert.equal((await admin.rpc('admin_set_attendance', { p_reservation_id: id, p_attended: true })).data, 'attended');
    const { data: row } = await service.from('reservations').select('attended_at').eq('id', id).single();
    assert.ok(row.attended_at);
    assert.equal(code(await A.client.rpc('cancel_reservation', { p_reservation_id: id })), 'ALREADY_ATTENDED');
    assert.equal(code(await admin.rpc('admin_cancel_reservation', { p_reservation_id: id })), 'ALREADY_ATTENDED');
    assert.ifError((await admin.rpc('admin_cancel_reservation', { p_reservation_id: id, p_override: true })).error);
    assert.equal(code(await admin.rpc('admin_set_attendance', { p_reservation_id: id, p_attended: true })), 'RESERVATION_CANCELLED');
  });

  await check('lesson types: members cannot book training / personal; admin can', async () => {
    const training = await makeLesson('training', { type: 'training' });
    const personal = await makeLesson('personal', { type: 'personal', capacity: 1 });
    assert.equal(code(await A.client.rpc('reserve_lesson', { p_lesson_id: training })), 'NOT_RESERVABLE');
    assert.equal(code(await A.client.rpc('reserve_lesson', { p_lesson_id: personal })), 'NOT_RESERVABLE');
    assert.ifError((await admin.rpc('admin_reserve_lesson', { p_lesson_id: personal, p_user_id: A.id })).error);
  });

  await check('failed calls roll back completely (no reservation, no audit row)', async () => {
    const lesson = await makeLesson('rollback', { capacity: 1 });
    const before = (await service.from('reservation_events').select('id', { count: 'exact', head: true })).count;
    assert.equal(code(await admin.rpc('admin_reserve_lesson', { p_lesson_id: lesson, p_user_id: '00000000-0000-4000-8000-000000000000' })), 'MEMBER_NOT_FOUND');
    assert.equal(code(await A.client.rpc('reserve_lesson', { p_lesson_id: '00000000-0000-4000-8000-000000000000' })), 'LESSON_NOT_FOUND');
    const after = (await service.from('reservation_events').select('id', { count: 'exact', head: true })).count;
    assert.equal(after, before);
    assert.equal(await activeCount(lesson), 0);
  });

  await check('visitor booking needs a verified code (Phase 1.5); service role cannot insert directly', async () => {
    const other = await makeLesson('visitor-2');
    const V = await makeUser('visitor', { tags: ['ビジター'] });
    const legacy = await service.rpc('visitor_reserve_lesson', { p_user_id: V.id, p_lesson_id: other });
    assert.ok(legacy.error, 'unverified visitor RPC no longer exists');
    const unverified = await service.rpc('visitor_reserve_verified', { p_id: '00000000-0000-4000-8000-000000000000', p_user_id: V.id, p_cancel_token_hash: '0'.repeat(64) });
    assert.equal(code(unverified), 'VERIFICATION_NOT_FOUND');
    const direct = await service.from('reservations').insert({ user_id: A.id, lesson_id: other });
    assert.ok(direct.error, 'service role direct insert must be refused');
  });

  await check('lesson delete: refused with active bookings, allowed after cancellation', async () => {
    const lesson = await makeLesson('delete');
    const { data: id } = await A.client.rpc('reserve_lesson', { p_lesson_id: lesson });
    assert.equal(code(await admin.rpc('admin_delete_lesson', { p_lesson_id: lesson })), 'LESSON_HAS_RESERVATIONS');
    assert.ifError((await A.client.rpc('cancel_reservation', { p_reservation_id: id })).error);
    assert.ifError((await admin.rpc('admin_delete_lesson', { p_lesson_id: lesson })).error);
    assert.equal((await service.from('lessons').select('id').eq('id', lesson)).data.length, 0);
  });

  await check('ticket data untouched by reservation flows; negative balance rejected', async () => {
    // 1. existing tickets: balances and flags unchanged by the flows above
    const after = (await service.from('user_tickets').select('id, remaining_count, is_active').order('id')).data;
    assert.deepEqual(after, ticketsBefore);
    // 2. existing ticket references on reservations unchanged (legacy rows may exist)
    const usedAfter = (await service.from('reservations').select('id, used_ticket_id').not('used_ticket_id', 'is', null).order('id')).data;
    assert.deepEqual(usedAfter, usedTicketRefsBefore);
    // 3. reservations created by this run never consume a ticket (ticket logic is not implemented)
    const mine = await service.from('reservations').select('id', { count: 'exact', head: true })
      .in('user_id', createdUserIds).not('used_ticket_id', 'is', null);
    assert.equal(mine.count, 0);
    // 4. negative balance is rejected - on a ticket owned by this run, so no real data is touched
    const owner = createdUserIds[0] ?? (await makeUser('ticket')).id;
    const t = await service.from('user_tickets').insert({ user_id: owner, ticket_name: `phase1-test-${runId}`, remaining_count: 1 }).select('id').single();
    assert.ifError(t.error);
    createdTicketIds.push(t.data.id);
    const neg = await service.from('user_tickets').update({ remaining_count: -1 }).eq('id', t.data.id);
    assert.equal(neg.error?.code, '23514');
    const kept = await service.from('user_tickets').select('remaining_count').eq('id', t.data.id).single();
    assert.equal(kept.data.remaining_count, 1);
  });

  await check('status / cancel columns stay consistent across all rows', async () => {
    const { data } = await service.from('reservations').select('status, cancelled_at');
    assert.ok(data.every((r) => ['confirmed', 'attended', 'cancelled'].includes(r.status)));
    assert.ok(data.every((r) => (r.status === 'cancelled') === (r.cancelled_at !== null)));
  });
} finally {
  // cleanup (service role keeps DELETE on reservations; events cascade)
  if (createdLessonIds.length) await service.from('reservations').delete().in('lesson_id', createdLessonIds);
  if (createdUserIds.length) await service.from('reservations').delete().in('user_id', createdUserIds);
  if (createdLessonIds.length) await service.from('lessons').delete().in('id', createdLessonIds);
  if (createdTicketIds.length) await service.from('user_tickets').delete().in('id', createdTicketIds);
  for (const id of createdUserIds) {
    await service.from('profiles').delete().eq('id', id);
    await service.auth.admin.deleteUser(id);
  }
  await admin.auth.signOut();
}

for (const r of results) console.log(`${r.ok ? 'ok  ' : 'FAIL'} ${r.name}${r.ok ? '' : ` -> ${r.error}`}`);
const failed = results.filter((r) => !r.ok);
console.log(JSON.stringify({ passed: results.length - failed.length, failed: failed.length }));
process.exit(failed.length ? 1 : 0);
