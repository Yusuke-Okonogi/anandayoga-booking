// Maintenance mode (A-3) against a running app in maintenance.
//   node --env-file=<env> tests/maintenance.integration.mjs <baseUrl> [--db-layer]
// Requires MAINTENANCE_MODE=writes or full on the server (refuses to run when off).
// --db-layer: additionally expects supabase/maintenance/maintenance_on.sql to be active,
//             i.e. direct Supabase writes with a member / admin token must fail (42501).
// Every write attempt uses a payload that is a no-op even if it were executed
// (invalid input or random ids), and the data fingerprint must not change.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const base = process.argv[2] || 'http://127.0.0.1:3000';
const dbLayer = process.argv.includes('--db-layer');
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
for (const u of [url, base]) if (!['127.0.0.1', 'localhost'].includes(new URL(u).hostname)) throw new Error('Refusing: not local');
const opts = { auth: { autoRefreshToken: false, persistSession: false } };
const service = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, opts);

const status = await (await fetch(`${base}/api/maintenance`, { cache: 'no-store' })).json();
if (!['writes', 'full'].includes(status.mode)) { console.error(`Refusing: server reports mode=${status.mode}; start it with MAINTENANCE_MODE=writes|full`); process.exit(2); }
const mode = status.mode;
console.log(`server mode: ${mode}${dbLayer ? ' + DB layer' : ''}`);

async function signIn(email, password) {
  const c = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, opts);
  const { data, error } = await c.auth.signInWithPassword({ email, password });
  if (error) return null;
  return { client: c, token: data.session.access_token, id: data.user.id };
}
const admin = await signIn(process.env.DEV_ADMIN_EMAIL, process.env.DEV_ADMIN_PASSWORD);
const member = await signIn(process.env.DEV_MEMBER_EMAIL, process.env.DEV_MEMBER_PASSWORD);

async function fingerprint() {
  const out = {};
  for (const t of ['profiles', 'reservations', 'lessons', 'announcements', 'user_tickets', 'plans']) {
    const { count, error } = await service.from(t).select('*', { count: 'exact', head: true });
    out[t] = error ? `error:${error.code}` : count;
  }
  out.auth_users = (await service.auth.admin.listUsers({ perPage: 1000 })).data?.users.length ?? 'error';
  const { data: r } = await service.from('reservations').select('id,status').order('id');
  out.reservation_status = JSON.stringify(r ?? []);
  return out;
}

const results = [];
async function check(name, fn) {
  try { await fn(); results.push({ name, ok: true }); }
  catch (error) { results.push({ name, ok: false, error: error.message }); }
}
async function call(method, path, token, body) {
  const headers = { 'x-forwarded-for': `198.20.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250) + 1}` };
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' });
  const text = await res.text(); let json = null; try { json = JSON.parse(text); } catch { /* html */ }
  return { status: res.status, json, text, header: res.headers.get('x-maintenance-mode') };
}

const before = await fingerprint();
const writes = [
  ['POST', '/api/admin/users', { full_name: '', email: 'not-an-email' }],
  ['PUT', '/api/admin/users', { id: randomUUID(), full_name: '' }],
  ['DELETE', `/api/admin/users?id=${randomUUID()}`, undefined],
  ['POST', '/api/sync', undefined],
  ['POST', '/api/send-email', { type: 'invalid' }],
  ['POST', '/api/visitor/verification', { fullName: '', email: 'x' }],
  ['POST', '/api/visitor/verification/resend', { verificationId: randomUUID() }],
  ['POST', '/api/visitor/verification/confirm', { verificationId: randomUUID(), code: '000000' }],
  ['POST', '/api/visitor/cancel', { token: 'x', action: 'preview' }],
  ['POST', '/api/visitor-reserve', {}],
  ['PATCH', '/api/me', {}],
  ['POST', '/booking', {}],
];

try {
  for (const [who, token] of [['anonymous', null], ['member', member?.token], ['admin', admin?.token]]) {
    if (who !== 'anonymous' && !token) { results.push({ name: `${who} sign-in`, ok: false, error: 'sign-in failed' }); continue; }
    await check(`${who}: every write API answers 503 MAINTENANCE (proxy) before auth or input checks`, async () => {
      for (const [m, p, body] of writes) {
        const r = await call(m, p, token, body);
        assert.equal(r.status, 503, `${m} ${p}: ${r.status}`);
        assert.equal(r.json?.code, 'MAINTENANCE', `${m} ${p}: code`);
        assert.equal(r.header, mode, `${m} ${p}: header`);
      }
    });
  }

  await check('status endpoint and external-content APIs stay available', async () => {
    assert.equal((await call('GET', '/api/maintenance')).status, 200);
    assert.notEqual((await call('GET', '/api/schedules')).status, 503);
  });

  if (mode === 'full') {
    await check('full: app screens return the self-contained maintenance page (503)', async () => {
      for (const p of ['/booking', '/mypage', '/admin', '/admin/checkin', '/login', '/visitor/cancel?token=x', '/auth/update-password']) {
        const r = await call('GET', p);
        assert.equal(r.status, 503, p); assert.ok(r.text.includes('メンテナンス中'), `${p}: maintenance text`);
      }
    });
    await check('full: database read APIs answer 503', async () => {
      assert.equal((await call('GET', '/api/lessons?start=2026-01-01T00:00:00Z&end=2027-01-01T00:00:00Z')).status, 503);
      assert.equal((await call('GET', '/api/me', member?.token)).status, 503);
    });
    await check('full: public pages still render', async () => {
      for (const p of ['/', '/program', '/privacy']) assert.equal((await call('GET', p)).status, 200, p);
    });
  } else {
    await check('writes: screens and read APIs stay available', async () => {
      for (const p of ['/booking', '/mypage', '/admin', '/login']) {
        const r = await call('GET', p); assert.equal(r.status, 200, p); assert.equal(r.header, 'writes', `${p}: header`);
      }
      const lessons = await call('GET', '/api/lessons?start=2026-01-01T00:00:00Z&end=2027-12-31T00:00:00Z', member?.token);
      assert.equal(lessons.status, 200, 'lessons list');
      assert.equal((await call('GET', '/api/me', member?.token)).status, 200, '/api/me');
    });
  }

  if (dbLayer) {
    await check('DB layer: direct Supabase writes with member / admin tokens are refused (42501)', async () => {
      const lesson = (await service.from('lessons').select('id').gt('start_time', new Date(Date.now() + 2 * 3600_000).toISOString()).limit(1)).data?.[0];
      assert.ok(lesson, 'a future lesson is needed for this check');
      const r1 = await member.client.rpc('reserve_lesson', { p_lesson_id: lesson.id });
      assert.equal(r1.error?.code, '42501', `member reserve_lesson: ${r1.error?.code ?? 'succeeded!'}`);
      const r2 = await admin.client.rpc('admin_reserve_lesson', { p_lesson_id: lesson.id, p_user_id: member.id, p_override: true });
      assert.equal(r2.error?.code, '42501', `admin_reserve_lesson: ${r2.error?.code ?? 'succeeded!'}`);
      const r3 = await admin.client.from('announcements').insert({ title: 'maintenance-test', content: 'x' });
      assert.equal(r3.error?.code, '42501', `admin insert announcement: ${r3.error?.code ?? 'succeeded!'}`);
      const r4 = await admin.client.from('lessons').update({ title: 'x' }).eq('id', lesson.id);
      assert.equal(r4.error?.code, '42501', `admin update lesson: ${r4.error?.code ?? 'succeeded!'}`);
      const read = await member.client.from('lessons').select('id').limit(1);
      assert.ifError(read.error); // reads stay available
    });
  }

  await check('data fingerprint unchanged by all attempts', async () => {
    assert.deepEqual(await fingerprint(), before);
  });
} finally {
  await service.from('announcements').delete().eq('title', 'maintenance-test');
}

for (const r of results) console.log(`${r.ok ? 'ok  ' : 'FAIL'} ${r.name}${r.ok ? '' : ` -> ${r.error}`}`);
const failed = results.filter((r) => !r.ok);
console.log(JSON.stringify({ mode, passed: results.length - failed.length, failed: failed.length }));
process.exit(failed.length ? 1 : 0);
