// RLS / grant checks against the LOCAL Supabase stack with real sessions.
// Usage: node --env-file=.env.local tests/local-supabase-rls.integration.mjs
// Requires `npx supabase start` and `node --env-file=.env.local scripts/seed-local-users.mjs`.
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!['127.0.0.1', 'localhost'].includes(new URL(url).hostname)) throw new Error('Refusing: not a local Supabase URL');

const opts = { auth: { autoRefreshToken: false, persistSession: false } };
const service = createClient(url, serviceKey, opts);
const anon = createClient(url, anonKey, opts);

async function signIn(email, password) {
  const client = createClient(url, anonKey, opts);
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw new Error(`sign-in failed for ${email}: ${error.message}`);
  return { client, user: data.user, session: data.session };
}

const results = [];
async function check(name, fn) {
  try { await fn(); results.push({ name, ok: true }); }
  catch (error) { results.push({ name, ok: false, error: error.message }); }
}
const denied = (error) => {
  assert.ok(error, 'expected an error');
  assert.ok(['42501', 'PGRST301'].includes(error.code) || /permission|row-level security/i.test(error.message), `unexpected error ${error.code} ${error.message}`);
};

const member = await signIn(process.env.DEV_MEMBER_EMAIL, process.env.DEV_MEMBER_PASSWORD);
const admin = await signIn(process.env.DEV_ADMIN_EMAIL, process.env.DEV_ADMIN_PASSWORD);
const { data: allProfiles } = await service.from('profiles').select('id, role');
const other = allProfiles.find((p) => p.id !== member.user.id && p.role !== 'admin');
const { data: lessons } = await service.from('lessons').select('id, google_calendar_event_id').like('google_calendar_event_id', 'local-seed-%').order('google_calendar_event_id');
const freeLesson = lessons.find((l) => l.google_calendar_event_id === 'local-seed-14');
const { data: otherReservation } = await service.from('reservations').select('id, status').neq('user_id', member.user.id).limit(1).single();

// --- anonymous --------------------------------------------------------------
await check('anon cannot read profiles', async () => denied((await anon.from('profiles').select('id')).error));
await check('anon cannot read reservations', async () => denied((await anon.from('reservations').select('id')).error));
await check('anon cannot read user_tickets', async () => denied((await anon.from('user_tickets').select('id')).error));
await check('anon can read lessons', async () => {
  const { data, error } = await anon.from('lessons').select('id'); assert.ifError(error); assert.ok(data.length >= 15);
});
await check('anon cannot write lessons', async () => denied((await anon.from('lessons').insert({ title: 'x', start_time: new Date().toISOString(), end_time: new Date().toISOString() })).error));
await check('anon cannot write announcements', async () => denied((await anon.from('announcements').insert({ title: 'x', content: 'x', target_tags: [] })).error));
await check('anon cannot write plans', async () => denied((await anon.from('plans').insert({ name: 'x' })).error));
await check('anon cannot call is_admin()', async () => denied((await anon.rpc('is_admin')).error));

// --- member -------------------------------------------------------------------
const m = member.client;
await check('member sees only own profile', async () => {
  const { data, error } = await m.from('profiles').select('id, role'); assert.ifError(error);
  assert.deepEqual(data.map((p) => p.id), [member.user.id]);
});
await check('member cannot self-promote role', async () => {
  denied((await m.from('profiles').update({ role: 'admin' }).eq('id', member.user.id)).error);
  const { data } = await service.from('profiles').select('role').eq('id', member.user.id).single();
  assert.equal(data.role, 'member');
});
await check('member cannot insert a profile', async () => denied((await m.from('profiles').insert({ id: member.user.id, role: 'admin' })).error));
await check('member is_admin() is false', async () => { const { data, error } = await m.rpc('is_admin'); assert.ifError(error); assert.equal(data, false); });
await check('member sees only own reservations', async () => {
  const { data, error } = await m.from('reservations').select('user_id'); assert.ifError(error);
  assert.ok(data.length >= 1); assert.ok(data.every((r) => r.user_id === member.user.id));
});
await check('member sees only own tickets', async () => {
  const { data, error } = await m.from('user_tickets').select('user_id'); assert.ifError(error);
  assert.ok(data.length >= 1); assert.ok(data.every((r) => r.user_id === member.user.id));
});
await check('member cannot reserve for another user', async () => denied((await m.from('reservations').insert({ user_id: other.id, lesson_id: freeLesson.id })).error));
await check('member cannot insert an attended reservation', async () => denied((await m.from('reservations').insert({ user_id: member.user.id, lesson_id: freeLesson.id, status: 'attended' })).error));
// Phase 1: no direct writes at all; reservations change only through RPCs.
await check('member cannot insert own reservation directly (RPC only)', async () => denied((await m.from('reservations').insert({ user_id: member.user.id, lesson_id: freeLesson.id, status: 'confirmed' })).error));
await check('member cannot delete reservations directly', async () => {
  denied((await m.from('reservations').delete().eq('id', otherReservation.id)).error);
  const still = await service.from('reservations').select('id').eq('id', otherReservation.id).single();
  assert.equal(still.data?.id, otherReservation.id);
});
await check('member cannot update reservations directly', async () => {
  const { data: own } = await m.from('reservations').select('id').limit(1).single();
  denied((await m.from('reservations').update({ status: 'attended' }).eq('id', own.id)).error);
});
await check('member can reserve and cancel own through RPC', async () => {
  const { data: id, error } = await m.rpc('reserve_lesson', { p_lesson_id: freeLesson.id });
  assert.ifError(error);
  const cancel = await m.rpc('cancel_reservation', { p_reservation_id: id });
  assert.ifError(cancel.error);
  const { data: row } = await service.from('reservations').select('status').eq('id', id).single();
  assert.equal(row.status, 'cancelled');
});
await check('member cannot read staff notes', async () => {
  const { data, error } = await m.from('member_admin_notes').select('*');
  assert.ifError(error); assert.equal(data.length, 0);
  const { data: me } = await m.from('profiles').select('notes').eq('id', member.user.id).single();
  assert.equal(me.notes, null);
});
await check('member cannot read reservation audit log', async () => {
  const { data, error } = await m.from('reservation_events').select('id');
  assert.ifError(error); assert.equal(data.length, 0);
});
await check('member cannot call admin / visitor RPCs', async () => {
  let r = await m.rpc('admin_reserve_lesson', { p_lesson_id: freeLesson.id, p_user_id: other.id, p_override: true });
  assert.equal(r.error?.message, 'FORBIDDEN');
  r = await m.rpc('admin_set_attendance', { p_reservation_id: otherReservation.id, p_attended: true });
  assert.equal(r.error?.message, 'FORBIDDEN');
  r = await m.rpc('admin_delete_lesson', { p_lesson_id: freeLesson.id });
  assert.equal(r.error?.message, 'FORBIDDEN');
  r = await m.rpc('visitor_reserve_lesson', { p_user_id: member.user.id, p_lesson_id: freeLesson.id });
  assert.ok(r.error, 'visitor RPC must not be callable by members');
});
await check('anon cannot call reservation RPCs', async () => {
  const r = await anon.rpc('reserve_lesson', { p_lesson_id: freeLesson.id });
  assert.ok(r.error);
});
await check('member cannot write lessons', async () => denied((await m.from('lessons').insert({ title: 'x', start_time: new Date().toISOString(), end_time: new Date().toISOString() })).error));
await check('member cannot write announcements', async () => denied((await m.from('announcements').insert({ title: 'x', content: 'x', target_tags: [] })).error));
await check('member cannot write tickets', async () => denied((await m.from('user_tickets').update({ remaining_count: 99 }).eq('user_id', member.user.id)).error));

// --- admin --------------------------------------------------------------------
const a = admin.client;
await check('admin is_admin() is true', async () => { const { data, error } = await a.rpc('is_admin'); assert.ifError(error); assert.equal(data, true); });
await check('admin sees all profiles', async () => { const { data, error } = await a.from('profiles').select('id'); assert.ifError(error); assert.equal(data.length, allProfiles.length); });
await check('admin sees all reservations', async () => {
  const { count: total } = await service.from('reservations').select('id', { count: 'exact', head: true });
  const { data, error } = await a.from('reservations').select('id'); assert.ifError(error); assert.equal(data.length, total);
});
await check('admin can check in and undo (RPC)', async () => {
  let r = await a.rpc('admin_set_attendance', { p_reservation_id: otherReservation.id, p_attended: true });
  assert.ifError(r.error); assert.equal(r.data, 'attended');
  r = await a.rpc('admin_set_attendance', { p_reservation_id: otherReservation.id, p_attended: false });
  assert.ifError(r.error); assert.equal(r.data, 'confirmed');
});
await check('admin can read staff notes and audit log', async () => {
  const notes = await a.from('member_admin_notes').select('member_id');
  assert.ifError(notes.error); assert.ok(notes.data.length >= 1);
  const events = await a.from('reservation_events').select('id');
  assert.ifError(events.error); assert.ok(events.data.length >= 1);
});
await check('admin cannot write reservations directly either', async () => denied((await a.from('reservations').update({ status: 'attended' }).eq('id', otherReservation.id)).error));
await check('admin can create / update / delete a lesson', async () => {
  const start = new Date(Date.now() + 30 * 864e5);
  const ins = await a.from('lessons').insert({ title: 'RLSテスト', start_time: start.toISOString(), end_time: new Date(start.getTime() + 36e5).toISOString() }).select('id').single();
  assert.ifError(ins.error);
  const upd = await a.from('lessons').update({ capacity: 3 }).eq('id', ins.data.id).select('capacity');
  assert.ifError(upd.error); assert.equal(upd.data[0].capacity, 3);
  const del = await a.from('lessons').delete().eq('id', ins.data.id).select('id');
  assert.ifError(del.error); assert.equal(del.data.length, 1);
});
await check('admin can create / delete an announcement', async () => {
  const ins = await a.from('announcements').insert({ title: 'RLSテスト', content: 'x', target_tags: [] }).select('id').single();
  assert.ifError(ins.error);
  const del = await a.from('announcements').delete().eq('id', ins.data.id).select('id');
  assert.ifError(del.error); assert.equal(del.data.length, 1);
});
await check('admin cannot change profiles directly either (API only)', async () => denied((await a.from('profiles').update({ notes: 'x' }).eq('id', other.id)).error));

// --- auth -----------------------------------------------------------------------
await check('wrong password is rejected', async () => {
  const c = createClient(url, anonKey, opts);
  const { data, error } = await c.auth.signInWithPassword({ email: process.env.DEV_ADMIN_EMAIL, password: 'wrong-password-for-test' });
  assert.ok(error); assert.equal(data.session, null);
});
await check('sign-out revokes the session', async () => {
  const s = await signIn(process.env.DEV_MEMBER_EMAIL, process.env.DEV_MEMBER_PASSWORD);
  const { error } = await s.client.auth.signOut({ scope: 'local' });
  assert.ifError(error);
  const c = createClient(url, anonKey, opts);
  const refreshed = await c.auth.refreshSession({ refresh_token: s.session.refresh_token });
  assert.ok(refreshed.error, 'refresh token must be revoked');
  const user = await service.auth.getUser(s.session.access_token);
  assert.ok(user.error, 'access token session must be rejected by Auth');
});

const failed = results.filter((r) => !r.ok);
for (const r of results) console.log(`${r.ok ? 'ok  ' : 'FAIL'} ${r.name}${r.ok ? '' : ` -> ${r.error}`}`);
console.log(JSON.stringify({ passed: results.length - failed.length, failed: failed.length }));
process.exit(failed.length ? 1 : 0);
