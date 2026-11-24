// App-level checks against `next dev` + LOCAL Supabase.
// Usage: node --env-file=.env.local tests/local-app.integration.mjs [baseUrl]
// Requires the dev server (default http://127.0.0.1:3000) and seeded local data.
// Mail uses SMTP_TRANSPORT_MODE=json, so nothing leaves the machine.
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';

const base = process.argv[2] || 'http://127.0.0.1:3000';
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (!['127.0.0.1', 'localhost'].includes(new URL(supabaseUrl).hostname)) throw new Error('Refusing: not a local Supabase URL');
const opts = { auth: { autoRefreshToken: false, persistSession: false } };
const service = createClient(supabaseUrl, process.env.SUPABASE_SERVICE_ROLE_KEY, opts);

const results = [];
async function check(name, fn) {
  try { await fn(); results.push({ name, ok: true }); }
  catch (error) { results.push({ name, ok: false, error: error.message }); }
}
const post = (path, body, token, extraHeaders = {}) => fetch(base + path, {
  method: 'POST',
  headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...extraHeaders },
  body: JSON.stringify(body),
});
// The dev-login limiter is per IP (5/min); give each call its own documentation-range IP.
let ipCounter = 10;
const freshIp = () => ({ 'x-forwarded-for': `198.51.100.${ipCounter++}` });

let adminToken;
let memberToken;

await check('dev admin login succeeds and returns a session', async () => {
  const res = await post('/api/dev/admin-login', { email: process.env.DEV_ADMIN_EMAIL, password: process.env.DEV_ADMIN_PASSWORD }, null, freshIp());
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.ok(body.accessToken && body.refreshToken);
  assert.equal(Object.keys(body).some((k) => /password|service/i.test(k)), false, 'no secrets in response');
  adminToken = body.accessToken;
});
await check('dev admin login rejects a member (403)', async () => {
  const res = await post('/api/dev/admin-login', { email: process.env.DEV_MEMBER_EMAIL, password: process.env.DEV_MEMBER_PASSWORD }, null, freshIp());
  assert.equal(res.status, 403);
});
await check('dev admin login rejects a wrong password (401)', async () => {
  const res = await post('/api/dev/admin-login', { email: process.env.DEV_ADMIN_EMAIL, password: 'definitely-wrong' }, null, freshIp());
  assert.equal(res.status, 401);
});
await check('dev admin one-click (empty body, localhost) signs in with .env.local credentials', async () => {
  const res = await post('/api/dev/admin-login', {}, null, freshIp());
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.ok(body.accessToken && body.refreshToken);
  const { data } = await service.auth.getUser(body.accessToken);
  assert.equal(data.user.email, process.env.DEV_ADMIN_EMAIL);
});
await check('dev admin login: only one field filled is rejected (400)', async () => {
  const res = await post('/api/dev/admin-login', { email: process.env.DEV_ADMIN_EMAIL }, null, freshIp());
  assert.equal(res.status, 400);
});
await check('dev admin one-click refuses a non-localhost Host header (403)', async () => {
  const { request } = await import('node:http');
  const status = await new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port: new URL(base).port || 80, path: '/api/dev/admin-login', method: 'POST',
      headers: { host: '192.168.0.10:3000', 'content-type': 'application/json', ...freshIp() } }, (r) => { r.resume(); resolve(r.statusCode); });
    req.on('error', reject); req.end('{}');
  });
  assert.equal(status, 403);
});
await check('dev admin one-click refuses a cross-site Origin (403)', async () => {
  const res = await post('/api/dev/admin-login', {}, null, { ...freshIp(), origin: 'https://evil.example' });
  assert.equal(res.status, 403);
});

{
  const c = createClient(supabaseUrl, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, opts);
  const { data } = await c.auth.signInWithPassword({ email: process.env.DEV_MEMBER_EMAIL, password: process.env.DEV_MEMBER_PASSWORD });
  memberToken = data.session?.access_token;
}

await check('admin API: anonymous is 401', async () => {
  assert.equal((await post('/api/admin/users', { full_name: 'x' })).status, 401);
});
await check('admin API: member is 403', async () => {
  assert.equal((await post('/api/admin/users', { full_name: 'x' }, memberToken)).status, 403);
});
await check('sync API: member is 403', async () => {
  const res = await fetch(base + '/api/sync', { method: 'POST', headers: { authorization: `Bearer ${memberToken}` } });
  assert.equal(res.status, 403);
});
await check('admin API: admin can create, update and delete a member', async () => {
  const email = `app-test-${Date.now()}@example.test`;
  let res = await post('/api/admin/users', { full_name: 'API テスト会員', email, tags: ['テスト'] }, adminToken);
  assert.equal(res.status, 200, await res.clone().text());
  const created = await res.json();
  const id = created.user.id;
  const { data: profile } = await service.from('profiles').select('full_name, role, tags, member_number').eq('id', id).single();
  assert.equal(profile.full_name, 'API テスト会員'); assert.equal(profile.role, 'member'); assert.ok(profile.member_number >= 10001);
  res = await fetch(base + '/api/admin/users', { method: 'PUT', headers: { 'content-type': 'application/json', authorization: `Bearer ${adminToken}` }, body: JSON.stringify({ id, full_name: 'API テスト会員（更新）', email }) });
  assert.equal(res.status, 200, await res.clone().text());
  res = await fetch(`${base}/api/admin/users?id=${id}`, { method: 'DELETE', headers: { authorization: `Bearer ${adminToken}` } });
  assert.equal(res.status, 200, await res.clone().text());
  const { data: gone } = await service.from('profiles').select('id').eq('id', id).maybeSingle();
  assert.equal(gone, null);
});

await check('lessons API: anonymous gets counts but no reservation identities', async () => {
  const start = new Date(Date.now() - 864e5).toISOString();
  const end = new Date(Date.now() + 14 * 864e5).toISOString();
  const res = await fetch(`${base}/api/lessons?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`);
  assert.equal(res.status, 200);
  const { lessons } = await res.json();
  assert.ok(lessons.length >= 14);
  assert.ok(lessons.some((l) => l.reservation_count > 0));
  assert.ok(lessons.every((l) => l.reservations.length === 0));
});
await check('lessons API: member sees only own reservation markers', async () => {
  const start = new Date(Date.now() - 864e5).toISOString();
  const end = new Date(Date.now() + 14 * 864e5).toISOString();
  const res = await fetch(`${base}/api/lessons?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`, { headers: { authorization: `Bearer ${memberToken}` } });
  const { lessons } = await res.json();
  const mine = lessons.flatMap((l) => l.reservations);
  assert.ok(mine.length >= 1);
  const { data: me } = await service.auth.getUser(memberToken);
  assert.ok(mine.every((r) => r.user_id === me.user.id));
});
await check('reservation email renders locally (JSON transport) for own reservation', async () => {
  const { data: me } = await service.auth.getUser(memberToken);
  const { data: r } = await service.from('reservations').select('id').eq('user_id', me.user.id).limit(1).single();
  const res = await post('/api/send-email', { type: 'reservation', reservationId: r.id }, memberToken, freshIp());
  assert.equal(res.status, 200, await res.clone().text());
});
await check("reservation email refuses another member's reservation", async () => {
  const { data: me } = await service.auth.getUser(memberToken);
  const { data: r } = await service.from('reservations').select('id').neq('user_id', me.user.id).limit(1).single();
  const res = await post('/api/send-email', { type: 'reservation', reservationId: r.id }, memberToken, freshIp());
  assert.ok([403, 404].includes(res.status), `status ${res.status}`);
});
await check('visitor flow on a member address: same 200 response, no code, no account change', async () => {
  const { data: lesson } = await service.from('lessons').select('id').eq('google_calendar_event_id', 'local-seed-14').single();
  const email = `app-member-${Date.now()}@example.test`;
  const { data: created } = await service.auth.admin.createUser({ email, password: `pw-${Date.now()}-x9!`, email_confirm: true });
  try {
    const res = await post('/api/visitor/verification', { fullName: '名乗る人', email, lessonId: lesson.id }, null, freshIp());
    assert.equal(res.status, 200);
    assert.deepEqual(Object.keys(await res.json()).sort(), ['expiresAt', 'verificationId']);
  } finally {
    await service.from('profiles').delete().eq('id', created.user.id);
    await service.auth.admin.deleteUser(created.user.id);
  }
});
// --- Phase 1 -------------------------------------------------------------------
await check('admin notes are stored admin-only and survive an edit without notes', async () => {
  const email = `notes-${Date.now()}@example.test`;
  const put = (body) => fetch(base + '/api/admin/users', { method: 'PUT', headers: { 'content-type': 'application/json', authorization: `Bearer ${adminToken}` }, body: JSON.stringify(body) });
  let res = await post('/api/admin/users', { full_name: 'メモ テスト', email, notes: '腰痛あり' }, adminToken);
  assert.equal(res.status, 200, await res.clone().text());
  const id = (await res.json()).user.id;
  try {
    const { data: profile } = await service.from('profiles').select('notes').eq('id', id).single();
    assert.equal(profile.notes, null, 'profiles.notes stays empty');
    let { data: note } = await service.from('member_admin_notes').select('notes, updated_by').eq('member_id', id).single();
    assert.equal(note.notes, '腰痛あり'); assert.ok(note.updated_by);
    assert.equal((await put({ id, full_name: 'メモ テスト', email })).status, 200);
    ({ data: note } = await service.from('member_admin_notes').select('notes').eq('member_id', id).single());
    assert.equal(note.notes, '腰痛あり', 'edit without notes keeps the note');
    assert.equal((await put({ id, full_name: 'メモ テスト', email, notes: '' })).status, 200);
    ({ data: note } = await service.from('member_admin_notes').select('notes').eq('member_id', id).maybeSingle());
    assert.equal(note, null, 'explicit empty notes clears it');
  } finally {
    await fetch(`${base}/api/admin/users?id=${id}`, { method: 'DELETE', headers: { authorization: `Bearer ${adminToken}` } });
  }
});
await check('legacy unverified visitor endpoint is retired (410)', async () => {
  const { data: lesson } = await service.from('lessons').select('id').eq('google_calendar_event_id', 'local-seed-13').single();
  const res = await post('/api/visitor-reserve', { fullName: 'テスト', email: `legacy-${Date.now()}@example.test`, lessonId: lesson.id }, null, freshIp());
  assert.equal(res.status, 410);
});
await check('cancellation email only for own, actually cancelled reservation', async () => {
  const member = createClient(supabaseUrl, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { ...opts, global: { headers: { Authorization: `Bearer ${memberToken}` } } });
  const { data: lesson } = await service.from('lessons').select('id').eq('google_calendar_event_id', 'local-seed-12').single();
  const { data: id, error } = await member.rpc('reserve_lesson', { p_lesson_id: lesson.id });
  assert.ifError(error);
  let res = await post('/api/send-email', { type: 'cancellation', reservationId: id }, memberToken, freshIp());
  assert.equal(res.status, 404, 'not cancelled yet');
  assert.ifError((await member.rpc('cancel_reservation', { p_reservation_id: id })).error);
  res = await post('/api/send-email', { type: 'cancellation', reservationId: id }, memberToken, freshIp());
  assert.equal(res.status, 200, await res.clone().text());
  res = await post('/api/send-email', { type: 'reservation', reservationId: id }, memberToken, freshIp());
  assert.equal(res.status, 404, 'no booking mail for a cancelled reservation');
});
await check('lessons API ignores cancelled reservations in counts', async () => {
  const { data: lesson } = await service.from('lessons').select('id, start_time').eq('google_calendar_event_id', 'local-seed-12').single();
  const { count } = await service.from('reservations').select('id', { count: 'exact', head: true }).eq('lesson_id', lesson.id).neq('status', 'cancelled');
  const start = new Date(new Date(lesson.start_time).getTime() - 60_000).toISOString();
  const end = new Date(new Date(lesson.start_time).getTime() + 60_000).toISOString();
  const res = await fetch(`${base}/api/lessons?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`);
  const { lessons } = await res.json();
  assert.equal(lessons.find((l) => l.id === lesson.id).reservation_count, count);
});

await check('LINE auth is disabled locally (503)', async () => {
  const res = await fetch(base + '/api/auth/line', { redirect: 'manual' });
  assert.equal(res.status, 503);
});

const pages = ['/', '/booking', '/login', '/mypage', '/admin', '/admin/checkin', '/ui-preview/booking', '/ui-preview/admin', '/ui-preview/members'];
for (const path of pages) {
  await check(`page ${path} renders (200)`, async () => {
    const res = await fetch(base + path);
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.equal(/Unhandled Runtime Error|Application error/i.test(html), false);
  });
}

for (const r of results) console.log(`${r.ok ? 'ok  ' : 'FAIL'} ${r.name}${r.ok ? '' : ` -> ${r.error}`}`);
const failed = results.filter((r) => !r.ok);
console.log(JSON.stringify({ passed: results.length - failed.length, failed: failed.length }));
process.exit(failed.length ? 1 : 0);
