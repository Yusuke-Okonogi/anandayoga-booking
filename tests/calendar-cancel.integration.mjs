// Release A: lessons deleted in Google Calendar, end to end.
// Starts its own `next start` (run `next build` first; NEXT_DIST_DIR is honoured)
// against the LOCAL Supabase stack and a mock Google Calendar on 127.0.0.1.
//   node --env-file=.env.local tests/calendar-cancel.integration.mjs [screenshotDir]
// Creates its own users / lessons (prefix calcancel-) and removes them at the end.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { createClient } from '@supabase/supabase-js';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (!['127.0.0.1', 'localhost'].includes(new URL(url).hostname)) throw new Error('Refusing: not a local Supabase URL');
const opts = { auth: { autoRefreshToken: false, persistSession: false } };
const service = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, opts);
const anon = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, opts);
const runId = randomBytes(3).toString('hex');
const prefix = `calcancel-${runId}-`;
const mockPort = 3132;
const appPort = 3131;
const base = `http://127.0.0.1:${appPort}`;
const BEGIN = '[[ANANDA-ROSTER-BLOCK-BEGIN]]';
const END = '[[ANANDA-ROSTER-BLOCK-END]]';

let google = { status: 200, body: { items: [] } };
let googleCalls = [];
const mock = createServer((req, res) => {
  googleCalls.push({ method: req.method, url: req.url });
  const page = new URL(req.url, 'http://x').searchParams.get('pageToken');
  const reply = page && google.pages ? google.pages[page] : google;
  res.writeHead(reply.status ?? 200, { 'content-type': 'application/json' });
  res.end(typeof reply.body === 'string' ? reply.body : JSON.stringify(reply.body));
});
await new Promise((resolve) => mock.listen(mockPort, '127.0.0.1', resolve));

const app = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', String(appPort)], {
  env: {
    ...process.env, MAINTENANCE_MODE: '', GOOGLE_CALENDAR_API_BASE_URL: `http://127.0.0.1:${mockPort}`,
    GOOGLE_CALENDAR_API_KEY: 'mock-key', GOOGLE_CALENDAR_ID: 'mock-calendar',
  },
  stdio: 'ignore',
});

const userIds = [];
async function makeUser(label, role) {
  const email = `${prefix}${label}@example.test`;
  const password = randomBytes(18).toString('base64url');
  const { data, error } = await service.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: `CC ${label}` } });
  if (error) throw error;
  userIds.push(data.user.id);
  if (role) { const r = await service.from('profiles').update({ role }).eq('id', data.user.id); if (r.error) throw r.error; }
  const client = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, opts);
  const s = await client.auth.signInWithPassword({ email, password });
  if (s.error) throw s.error;
  return { id: data.user.id, client, token: s.data.session.access_token };
}

const at = (days, hour = 1) => { const d = new Date(Date.now() + days * 86400_000); d.setUTCHours(hour, 0, 0, 0); return d; };
const event = (name, { days = 5, title = name, description = '', hour = 1, ...extra } = {}) => ({
  id: prefix + name, status: 'confirmed', summary: `[★1][講師][8]${title}`, description,
  start: { dateTime: at(days, hour).toISOString() }, end: { dateTime: at(days, hour + 1).toISOString() }, ...extra,
});
const tombstone = (name, extra = {}) => ({ id: prefix + name, status: 'cancelled', updated: new Date().toISOString(), ...extra });
const row = async (name) => (await service.from('lessons').select('*').eq('google_calendar_event_id', prefix + name).single()).data;
let ip = 1;
const get = async (path, token) => (await fetch(base + path, { headers: token ? { authorization: `Bearer ${token}` } : {} })).json();
async function sync(reply, token) {
  google = { status: 200, ...reply };
  const res = await fetch(`${base}/api/sync`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'x-forwarded-for': `198.51.100.${ip++}` } });
  return { status: res.status, body: await res.json() };
}
const items = (...list) => ({ body: { items: list } });

const results = [];
async function check(name, fn) {
  try { await fn(); results.push({ name, ok: true }); }
  catch (error) { results.push({ name, ok: false, error: error.message }); }
}

try {
  for (let i = 0; ; i++) {
    try { if ((await fetch(`${base}/api/maintenance`)).ok) break; } catch { /* starting */ }
    if (i > 80) throw new Error('app did not start');
    await new Promise((r) => setTimeout(r, 250));
  }
  const admin = await makeUser('admin', 'admin');
  const member = await makeUser('member');
  const other = await makeUser('other');
  const keep = event('keep', { days: 6 });
  const booked = event('booked', { description: `一般向けの説明\n持ち物: マット\n\n${BEGIN}\n予約1名: 山田花子\n${END}` });
  const empty = event('empty', { days: 7 });
  let reservationId;
  const listLessons = async (token) => (await get(`/api/lessons?start=${at(0).toISOString()}&end=${at(30).toISOString()}`, token)).lessons.filter((l) => l.title);
  const find = (list, id) => list.find((lesson) => lesson.id === id);

  await check('import: public description kept, roster text stored nowhere and not served', async () => {
    const r = await sync(items(keep, booked, empty), admin.token);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const stored = await row('booked');
    assert.equal(stored.description, '一般向けの説明\n持ち物: マット');
    const { data } = await anon.from('lessons').select('description').eq('id', stored.id).single();
    assert.equal(data.description.includes('山田'), false);
    assert.equal(find(await listLessons(), stored.id).description, '一般向けの説明\n持ち物: マット');
  });

  await check('public API strips roster text even if it is already in the DB', async () => {
    const stored = await row('empty');
    await service.from('lessons').update({ description: `案内\n${BEGIN}\n佐藤` }).eq('id', stored.id);
    assert.equal(find(await listLessons(), stored.id).description, '案内');
  });

  await check('member books through the RPC', async () => {
    const { data, error } = await member.client.rpc('reserve_lesson', { p_lesson_id: (await row('booked')).id });
    assert.equal(error, null);
    reservationId = data;
  });

  for (const [name, reply] of [
    ['HTTP 500', { status: 500, body: {} }],
    ['HTTP 403', { status: 403, body: { error: { message: 'x' } } }],
    ['error body with 200', { body: { error: { message: 'x' }, items: [] } }],
    ['no items', { body: {} }],
    ['not JSON', { body: '<html>' }],
    ['second page fails', { body: { items: [keep, tombstone('booked')], nextPageToken: 'p2' }, pages: { p2: { status: 500, body: {} } } }],
  ]) {
    await check(`Google failure never changes a lesson: ${name}`, async () => {
      const before = [await row('booked'), await row('keep')];
      const r = await sync(reply, admin.token);
      assert.equal(r.status, 502);
      assert.deepEqual([await row('booked'), await row('keep')], before);
    });
  }

  await check('an event that is merely absent is not cancelled', async () => {
    const r = await sync(items(keep), admin.token);
    assert.equal(r.status, 200);
    assert.equal((await row('booked')).type, 'normal');
  });

  for (const [name, list] of [
    ['no active event at all', [tombstone('booked')]],
    ['event without id', [keep, tombstone('booked'), { status: 'confirmed' }]],
    ['event without date', [keep, tombstone('booked'), { id: `${prefix}bad`, status: 'confirmed', summary: 'x' }]],
    ['same id active and deleted', [keep, booked, tombstone('booked')]],
  ]) {
    await check(`irregular answer holds the cancellation: ${name}`, async () => {
      const r = await sync(items(...list), admin.token);
      assert.equal(r.status, 200);
      assert.equal(r.body.cancelledCount, 0);
      assert.equal(r.body.needsReview.length, 1);
      assert.equal((await row('booked')).type, 'normal');
    });
  }

  await check('re-created event (new id) holds the cancellation, also on the next sync', async () => {
    const replaced = event('booked-new', { title: 'booked', hour: 3 });
    const deleted = tombstone('booked');
    for (let i = 0; i < 2; i++) {
      const r = await sync(items(keep, replaced, deleted), admin.token);
      assert.equal(r.body.cancelledCount, 0);
      assert.equal(r.body.needsReview.length, 1);
    }
    assert.equal((await row('booked')).type, 'normal');
    await service.from('lessons').delete().eq('google_calendar_event_id', prefix + 'booked-new');
  });

  await check('explicit deletion: lesson cancelled, row and reservation kept', async () => {
    const before = (await service.from('reservations').select('*').eq('id', reservationId).single()).data;
    const r = await sync(items(keep, tombstone('booked'), tombstone('empty')), admin.token);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.cancelledCount, 2);
    assert.deepEqual(r.body.contactRequired.map((c) => [c.title, c.reservations]), [['booked', 1]]);
    assert.equal((await row('booked')).type, 'cancelled');
    assert.deepEqual((await service.from('reservations').select('*').eq('id', reservationId).single()).data, before);
    const again = await sync(items(keep, tombstone('booked'), tombstone('empty')), admin.token);
    assert.equal(again.body.cancelledCount, 0, 'idempotent');
  });

  await check('public list hides it; my page still returns it as cancelled', async () => {
    const id = (await row('booked')).id;
    assert.equal(find(await listLessons(), id), undefined);
    const mine = await get('/api/mypage', member.token);
    assert.deepEqual(mine.reservations.map((r) => [r.status, r.lessons.type]), [['confirmed', 'cancelled']]);
  });

  await check('admin sees the booked one with its member, not the empty one', async () => {
    const { lessons } = await get('/api/admin/dashboard?resource=lessons', admin.token);
    const bookedRow = lessons.find((l) => l.google_calendar_event_id === prefix + 'booked');
    assert.equal(bookedRow.type, 'cancelled');
    assert.equal(bookedRow.reservations[0].user_id, member.id);
    assert.equal(lessons.some((l) => l.google_calendar_event_id === prefix + 'empty'), false);
  });

  await check('new member booking of a cancelled lesson is refused by the DB', async () => {
    const { error } = await other.client.rpc('reserve_lesson', { p_lesson_id: (await row('booked')).id });
    assert.equal(error?.message, 'NOT_RESERVABLE');
  });

  await check('new visitor booking of a cancelled lesson is refused', async () => {
    const r = await fetch(`${base}/api/visitor/verification`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': `198.51.100.${ip++}` },
      body: JSON.stringify({ lessonId: (await row('booked')).id, email: `${prefix}v@example.test`, fullName: 'V', phone: '09000000000' }),
    });
    const body = await r.json();
    assert.equal(body.code, 'NOT_RESERVABLE', `${r.status} ${JSON.stringify(body)}`);
  });

  await check('a restored event becomes a normal lesson again, reservation intact', async () => {
    const r = await sync(items(keep, booked), admin.token);
    assert.equal(r.status, 200);
    assert.equal((await row('booked')).type, 'normal');
    const mine = await get('/api/mypage', member.token);
    assert.deepEqual(mine.reservations.map((x) => [x.status, x.lessons.type]), [['confirmed', 'normal']]);
  });

  await check('a lesson that already ended keeps its history', async () => {
    const past = event('past', { days: -1 });
    past.start.dateTime = new Date(Date.now() - 3 * 3600_000).toISOString();
    past.end.dateTime = new Date(Date.now() - 2 * 3600_000).toISOString();
    await sync(items(keep, past), admin.token);
    await sync(items(keep, tombstone('past')), admin.token);
    assert.equal((await row('past')).type, 'normal');
  });

  await check('a lesson with NULL type stays in the public list', async () => {
    const id = (await row('keep')).id;
    await service.from('lessons').update({ type: null }).eq('id', id);
    assert.ok(find(await listLessons(), id));
  });

  await check('nothing was written to Google; member cannot sync', async () => {
    assert.equal(googleCalls.every((call) => call.method === 'GET'), true);
    assert.equal((await sync(items(keep), member.token)).status, 403);
  });
} finally {
  app.kill('SIGTERM');
  mock.close();
  const ids = ((await service.from('lessons').select('id').like('google_calendar_event_id', `${prefix}%`)).data ?? []).map((l) => l.id);
  if (ids.length) {
    await service.from('visitor_verifications').delete().in('lesson_id', ids);
    await service.from('reservations').delete().in('lesson_id', ids);
    await service.from('lessons').delete().in('id', ids);
  }
  for (const id of userIds) {
    await service.from('profiles').delete().eq('id', id);
    await service.auth.admin.deleteUser(id);
  }
}
for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.error ? `  [${r.error}]` : ''}`);
console.log(`${results.filter((r) => r.ok).length}/${results.length}`);
process.exit(results.every((r) => r.ok) ? 0 : 1);
