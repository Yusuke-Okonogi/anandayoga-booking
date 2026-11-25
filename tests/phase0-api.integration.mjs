import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';

const mockPort = 3122;
const appPort = 3121;
const calls = [];
const uuid = {
  admin: '11111111-1111-4111-8111-111111111111',
  member: '22222222-2222-4222-8222-222222222222',
  created: '33333333-3333-4333-8333-333333333333',
  lesson: '44444444-4444-4444-8444-444444444444',
  reservation: '55555555-5555-4555-8555-555555555555',
};

function send(res, status, value) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(value === undefined ? '' : JSON.stringify(value));
}

function objectMode(req) {
  return req.headers.accept?.includes('application/vnd.pgrst.object+json');
}

const mock = createServer((req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${mockPort}`);
  calls.push({ method: req.method, path: url.pathname, query: url.search, auth: req.headers.authorization });
  if (url.pathname === '/auth/v1/user') {
    if (req.headers.authorization === 'Bearer admin-token') return send(res, 200, { id: uuid.admin, email: 'admin@example.test', aud: 'authenticated', role: 'authenticated' });
    if (req.headers.authorization === 'Bearer member-token') return send(res, 200, { id: uuid.member, email: 'member@example.test', aud: 'authenticated', role: 'authenticated' });
    return send(res, 401, { message: 'invalid token' });
  }
  if (url.pathname === '/auth/v1/admin/users' && req.method === 'POST') {
    return send(res, 200, { id: uuid.created, email: 'created@example.test', aud: 'authenticated', role: 'authenticated' });
  }
  if (url.pathname.startsWith('/auth/v1/admin/users/') && req.method === 'DELETE') return send(res, 200, {});
  if (url.pathname === '/calendar/v3/calendars/mock-calendar/events') {
    return send(res, 200, { items: [
      { id: 'active-event', status: 'confirmed', summary: '[★1][講師][10]テスト', start: { dateTime: '2026-11-20T10:00:00+09:00' }, end: { dateTime: '2026-11-20T11:00:00+09:00' } },
      { id: 'cancelled-event', status: 'cancelled', updated: '2026-11-19T00:00:00Z' },
    ] });
  }
  if (!url.pathname.startsWith('/rest/v1/')) return send(res, 404, { error: 'not found' });

  const table = url.pathname.slice('/rest/v1/'.length);
  if (table === 'profiles') {
    if (req.method === 'PATCH') return send(res, 204);
    if (url.searchParams.has('id')) {
      const isAdmin = url.searchParams.get('id') === `eq.${uuid.admin}`;
      const value = url.searchParams.get('select') === 'role'
        ? { role: isAdmin ? 'admin' : 'member' }
        : { full_name: isAdmin ? '管理者' : '一般会員', email: isAdmin ? 'admin@example.test' : 'member@example.test' };
      return send(res, 200, objectMode(req) ? value : [value]);
    }
    const email = url.searchParams.get('email');
    if (email === 'eq.existing@example.test') return send(res, 200, objectMode(req) ? { id: uuid.member } : [{ id: uuid.member }]);
    if (objectMode(req)) return send(res, 406, { code: 'PGRST116', message: '0 rows' });
    return send(res, 200, []);
  }
  if (table === 'lessons') {
    if (req.method === 'POST') return send(res, 201, []);
    // the calendar sync looks up stored lessons by event id
    if (url.searchParams.get('google_calendar_event_id') === 'in.(cancelled-event)') {
      return send(res, 200, [{
        id: uuid.created, google_calendar_event_id: 'cancelled-event', title: '別のクラス', type: 'normal', created_at: '2026-11-01T00:00:00Z',
        start_time: new Date(Date.now() + 86400_000).toISOString(), end_time: new Date(Date.now() + 90000_000).toISOString(), reservations: [],
      }]);
    }
    if (url.searchParams.has('google_calendar_event_id')) return send(res, 200, []);
    const lesson = {
      id: uuid.lesson, title: 'モックヨガ', description: '', instructor_name: '講師',
      start_time: '2026-11-20T10:00:00+09:00', end_time: '2026-11-20T11:00:00+09:00',
      capacity: 10, difficulty_level: 'やさしい', zoom_url: null, image_url: null, type: 'normal',
      reservations: [{ id: uuid.reservation, user_id: uuid.member }],
    };
    return send(res, 200, objectMode(req) ? lesson : [lesson]);
  }
  if (table === 'reservations') {
    if (req.method === 'POST') return send(res, 201, [{ id: uuid.reservation }]);
    if (url.searchParams.has('id')) {
      const reservation = {
        id: uuid.reservation, user_id: uuid.member,
        lessons: { title: 'モックヨガ', start_time: '2026-11-20T10:00:00+09:00', instructor_name: '講師' },
        profiles: { full_name: '一般会員', email: 'member@example.test' },
      };
      return send(res, 200, objectMode(req) ? reservation : [reservation]);
    }
    if (objectMode(req)) return send(res, 406, { code: 'PGRST116', message: '0 rows' });
    return send(res, 200, []);
  }
  return send(res, 404, { error: 'unknown table' });
});

await new Promise((resolve) => mock.listen(mockPort, '127.0.0.1', resolve));
const child = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', String(appPort)], {
  cwd: process.cwd(),
  env: {
    ...process.env,
    SUPABASE_URL: `http://127.0.0.1:${mockPort}`,
    SUPABASE_SERVICE_ROLE_KEY: 'mock-service-role',
    GOOGLE_CALENDAR_API_BASE_URL: `http://127.0.0.1:${mockPort}/calendar/v3`,
    GOOGLE_CALENDAR_API_KEY: 'mock-key',
    GOOGLE_CALENDAR_ID: 'mock-calendar',
    SMTP_TRANSPORT_MODE: 'json',
    SMTP_USER: 'sender@example.test',
    ADMIN_EMAIL: 'admin@example.test',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});

async function waitForApp() {
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(`http://127.0.0.1:${appPort}/api/auth/line`); if (r.status === 503) return; } catch {}
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error('Next server did not start');
}

async function api(path, options = {}) {
  return fetch(`http://127.0.0.1:${appPort}${path}`, options);
}

const jsonHeaders = (token) => ({ 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) });

try {
  await waitForApp();

  let response = await api('/api/admin/users', { method: 'POST', headers: jsonHeaders('admin-token'), body: JSON.stringify({ full_name: '作成ユーザー', email: 'created@example.test' }) });
  assert.equal(response.status, 200, 'admin can create a user against the mock');

  response = await api('/api/admin/users', { method: 'PUT', headers: jsonHeaders('admin-token'), body: JSON.stringify({ id: uuid.created, full_name: '更新ユーザー' }) });
  assert.equal(response.status, 200, 'admin can update a user against the mock');

  response = await api(`/api/admin/users?id=${uuid.created}`, { method: 'DELETE', headers: { authorization: 'Bearer admin-token' } });
  assert.equal(response.status, 200, 'admin can delete a user against the mock');

  response = await api('/api/admin/users', { method: 'POST', headers: jsonHeaders('member-token'), body: JSON.stringify({ full_name: '拒否対象' }) });
  assert.equal(response.status, 403, 'member is forbidden from admin API');

  response = await api('/api/sync', { method: 'POST', headers: { authorization: 'Bearer admin-token' } });
  assert.equal(response.status, 200, 'admin calendar sync succeeds against mock Calendar');
  const syncResult = await response.json();
  assert.equal(syncResult.skippedCancelledCount, 1);
  assert.equal(calls.some((call) => call.method === 'DELETE' && call.path === '/rest/v1/lessons'), false, 'sync never deletes lessons');
  const patches = calls.filter((call) => call.method === 'PATCH' && call.path === '/rest/v1/lessons');
  assert.equal(patches.length, 1, 'only the explicitly deleted event is cancelled');
  assert.equal(patches[0].query.includes(`id=eq.${uuid.created}`), true);
  assert.equal(syncResult.cancelledCount, 1);

  response = await api('/api/send-email', { method: 'POST', headers: jsonHeaders('member-token'), body: JSON.stringify({ type: 'reservation', reservationId: uuid.reservation }) });
  assert.equal(response.status, 200, 'reservation email succeeds with JSON transport');

  response = await api('/api/send-email', { method: 'POST', headers: jsonHeaders(), body: JSON.stringify({ type: 'contact', userName: '匿名', userEmail: 'visitor@example.test', contactSubject: '質問', contactBody: '本文' }) });
  assert.equal(response.status, 200, 'anonymous contact sends only through JSON transport');

  // Phase 1.5: unverified visitor booking is retired; see tests/phase15-visitor.integration.mjs.
  response = await api('/api/visitor-reserve', { method: 'POST', headers: jsonHeaders(), body: JSON.stringify({ fullName: '新規ビジター', email: 'new@example.test', lessonId: uuid.lesson }) });
  assert.equal(response.status, 410, 'legacy unverified visitor endpoint is gone');

  response = await api('/api/visitor-reserve', { method: 'POST', headers: jsonHeaders(), body: JSON.stringify({ fullName: '既存会員を名乗る人', email: 'existing@example.test', lessonId: uuid.lesson }) });
  assert.equal(response.status, 410, 'legacy endpoint never books, even for existing emails');

  const query = new URLSearchParams({ start: '2026-11-01T00:00:00.000Z', end: '2026-12-01T00:00:00.000Z' });
  response = await api(`/api/lessons?${query}`);
  assert.equal(response.status, 200);
  const publicLessons = await response.json();
  assert.equal(publicLessons.lessons[0].reservation_count, 1);
  assert.deepEqual(publicLessons.lessons[0].reservations, [], 'anonymous response hides reservation identities');

  response = await api(`/api/lessons?${query}`, { headers: { authorization: 'Bearer member-token' } });
  const memberLessons = await response.json();
  assert.equal(memberLessons.lessons[0].reservations[0].user_id, uuid.member, 'member sees only own reservation marker');

  response = await api('/api/sync', { method: 'POST', headers: { authorization: 'Bearer member-token' } });
  assert.equal(response.status, 403);

  let rateLimited = false;
  for (let i = 0; i < 8; i++) {
    response = await api('/api/send-email', { method: 'POST', headers: jsonHeaders(), body: JSON.stringify({ type: 'invalid' }) });
    if (response.status === 429) { rateLimited = true; break; }
  }
  assert.equal(rateLimited, true, 'single-process limiter returns 429');
  response = await api('/api/send-email', { method: 'POST', headers: { ...jsonHeaders(), 'x-forwarded-for': '203.0.113.99' }, body: JSON.stringify({ type: 'invalid' }) });
  assert.equal(response.status, 400, 'a different forwarded IP has an independent bucket');

  console.log(JSON.stringify({ passed: 15, externalEmail: false, externalCalendar: false, productionDatabase: false, singleProcessRateLimit: true }));
} finally {
  child.kill('SIGTERM');
  await new Promise((resolve) => mock.close(resolve));
}
