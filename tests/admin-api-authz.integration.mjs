// Authorization matrix for every admin / service-role API route.
// Runs against `next dev` and the LOCAL Supabase stack only.
//   node --env-file=.env.local tests/admin-api-authz.integration.mjs [baseUrl]
// Callers: no token, malformed token, forged (unsigned) JWT, member, member who tried to
// promote itself, admin. Proves that the admin role is checked on the server (profiles.role
// via service role), not trusted from the client. Creates its own users (prefix authz-) and
// removes them at the end.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const base = process.argv[2] || 'http://127.0.0.1:3000';
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (!['127.0.0.1', 'localhost'].includes(new URL(url).hostname)) throw new Error('Refusing: not a local Supabase URL');
if (!['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) throw new Error('Refusing: not a local app URL');
const opts = { auth: { autoRefreshToken: false, persistSession: false } };
const service = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, opts);
const runId = randomBytes(3).toString('hex');
const createdUserIds = [];
let ip = Math.floor(Math.random() * 60000);
const freshIp = () => ({ 'x-forwarded-for': `198.19.${Math.floor(ip / 250) % 250}.${(ip++ % 250) + 1}` });

async function call(method, path, token, body) {
  const headers = { ...freshIp() };
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  let json = null; try { json = await res.json(); } catch { /* not json */ }
  return { status: res.status, json };
}

async function signIn(email, password) {
  const c = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, opts);
  const { data, error } = await c.auth.signInWithPassword({ email, password });
  if (error) throw new Error(`sign-in failed for ${email.split('@')[0]}`);
  return { client: c, token: data.session.access_token, id: data.user.id };
}

async function makeMember(label) {
  const email = `authz-${runId}-${label}@example.test`;
  const password = randomBytes(18).toString('base64url');
  const { data, error } = await service.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: `AZ ${label}` } });
  if (error) throw error;
  createdUserIds.push(data.user.id);
  return signIn(email, password);
}

const results = [];
async function check(name, fn) {
  try { await fn(); results.push({ name, ok: true }); }
  catch (error) { results.push({ name, ok: false, error: error.message }); }
}

// a syntactically valid JWT that is not signed by the project secret
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const forged = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: '00000000-0000-4000-8000-000000000001', role: 'authenticated', aud: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600, app_metadata: { role: 'admin' }, user_metadata: { role: 'admin' } })}.${randomBytes(32).toString('base64url')}`;

const admin = await signIn(process.env.DEV_ADMIN_EMAIL, process.env.DEV_ADMIN_PASSWORD);
const member = await makeMember('member');
const victim = await makeMember('victim');
const victimBefore = (await service.from('profiles').select('full_name, email, phone, tags').eq('id', victim.id).single()).data;
const nonAdmins = [['no token', null, 401], ['malformed token', 'not-a-jwt', 401], ['forged JWT', forged, 401], ['member', member.token, 403]];

try {
  await check('member cannot promote itself to admin (profiles.role is not writable from the browser)', async () => {
    const r = await member.client.from('profiles').update({ role: 'admin' }).eq('id', member.id).select('role');
    assert.ok(r.error || (r.data ?? []).length === 0, 'update must be refused or affect no row');
    const role = (await service.from('profiles').select('role').eq('id', member.id).single()).data.role;
    assert.notEqual(role, 'admin');
  });

  await check('POST /api/admin/users: non-admins refused, nothing created', async () => {
    const before = (await service.auth.admin.listUsers({ perPage: 1000 })).data.users.length;
    for (const [who, token, want] of nonAdmins) {
      const r = await call('POST', '/api/admin/users', token, { full_name: `AZ intruder ${who}`, email: `authz-${runId}-intruder@example.test` });
      assert.equal(r.status, want, `${who}: expected ${want}, got ${r.status}`);
      assert.equal(r.json?.tempPassword, undefined, `${who}: must not receive a password`);
    }
    const after = (await service.auth.admin.listUsers({ perPage: 1000 })).data.users.length;
    assert.equal(after, before, 'no auth user may be created by a non-admin');
  });

  await check('PUT /api/admin/users: non-admins refused, victim unchanged (no e-mail takeover)', async () => {
    for (const [who, token, want] of nonAdmins) {
      const r = await call('PUT', '/api/admin/users', token, { id: victim.id, full_name: 'pwned', email: `authz-${runId}-attacker@example.test`, phone: '000', tags: ['x'] });
      assert.equal(r.status, want, `${who}: expected ${want}, got ${r.status}`);
    }
    const now = (await service.from('profiles').select('full_name, email, phone, tags').eq('id', victim.id).single()).data;
    assert.deepEqual(now, victimBefore);
    const authEmail = (await service.auth.admin.getUserById(victim.id)).data.user.email;
    assert.ok(!authEmail.includes('attacker'), 'auth e-mail must not change');
  });

  await check('DELETE /api/admin/users: non-admins refused, victim still exists', async () => {
    for (const [who, token, want] of nonAdmins) {
      const r = await call('DELETE', `/api/admin/users?id=${victim.id}`, token);
      assert.equal(r.status, want, `${who}: expected ${want}, got ${r.status}`);
    }
    assert.ok((await service.auth.admin.getUserById(victim.id)).data.user, 'victim auth user must remain');
    assert.equal((await service.from('profiles').select('id').eq('id', victim.id)).data.length, 1);
  });

  await check('POST /api/sync: non-admins refused before any calendar / DB work', async () => {
    for (const [who, token, want] of nonAdmins) {
      const r = await call('POST', '/api/sync', token);
      assert.equal(r.status, want, `${who}: expected ${want}, got ${r.status}`);
    }
  });

  await check('GET /api/me: anonymous 401; is_admin comes from the server for member / admin', async () => {
    assert.equal((await call('GET', '/api/me', null)).status, 401);
    assert.equal((await call('GET', '/api/me', forged)).status, 401);
    const m = await call('GET', '/api/me', member.token);
    assert.equal(m.status, 200); assert.equal(m.json.profile.is_admin, false);
    const a = await call('GET', '/api/me', admin.token);
    assert.equal(a.status, 200); assert.equal(a.json.profile.is_admin, true);
  });

  await check('POST /api/send-email (reservation): anonymous refused, other members\' reservations not usable', async () => {
    assert.equal((await call('POST', '/api/send-email', null, { type: 'reservation', reservationId: '00000000-0000-4000-8000-000000000000' })).status, 401);
    const other = (await service.from('reservations').select('id').neq('user_id', member.id).limit(1)).data?.[0];
    if (other) assert.equal((await call('POST', '/api/send-email', member.token, { type: 'reservation', reservationId: other.id })).status, 404);
  });

  await check('admin: create -> update -> delete a user through the API', async () => {
    const c = await call('POST', '/api/admin/users', admin.token, { full_name: 'AZ created', email: `authz-${runId}-created@example.test`, tags: ['test'] });
    assert.equal(c.status, 200, JSON.stringify(c.json));
    const id = c.json.user.id; createdUserIds.push(id);
    const u = await call('PUT', '/api/admin/users', admin.token, { id, full_name: 'AZ updated', email: `authz-${runId}-created@example.test`, tags: ['test'] });
    assert.equal(u.status, 200, JSON.stringify(u.json));
    assert.equal((await service.from('profiles').select('full_name').eq('id', id).single()).data.full_name, 'AZ updated');
    const d = await call('DELETE', `/api/admin/users?id=${id}`, admin.token);
    assert.equal(d.status, 200, JSON.stringify(d.json));
    assert.equal((await service.from('profiles').select('id').eq('id', id)).data.length, 0);
  });

  await check('admin cannot delete its own account; malformed ids rejected', async () => {
    // Uses a throwaway admin, never the shared dev admin: against a vulnerable route this
    // request WOULD delete the caller, so only test-owned data may be at stake.
    const temp = await makeMember('temp-admin');
    const promoted = await service.from('profiles').update({ role: 'admin' }).eq('id', temp.id);
    assert.ifError(promoted.error);
    assert.equal((await call('DELETE', `/api/admin/users?id=${temp.id}`, temp.token)).status, 400);
    assert.ok((await service.auth.admin.getUserById(temp.id)).data.user, 'admin must still exist');
    assert.equal((await call('DELETE', '/api/admin/users?id=not-a-uuid', admin.token)).status, 400);
    assert.equal((await call('PUT', '/api/admin/users', admin.token, { id: 'not-a-uuid', full_name: 'x' })).status, 400);
  });

  await check('admin: /api/sync passes authorization (calendar config may be absent locally)', async () => {
    const r = await call('POST', '/api/sync', admin.token);
    assert.ok(![401, 403].includes(r.status), `admin got ${r.status}`);
  });
} finally {
  for (const id of createdUserIds) {
    await service.from('reservations').delete().eq('user_id', id);
    await service.from('profiles').delete().eq('id', id);
    await service.auth.admin.deleteUser(id).catch(() => {});
  }
  await service.from('profiles').delete().like('email', `authz-${runId}-%`);
  // users a vulnerable route might have created (e.g. "intruder"), found by e-mail prefix
  const { data: list } = await service.auth.admin.listUsers({ perPage: 1000 });
  for (const u of list?.users ?? []) {
    if (!u.email?.startsWith(`authz-${runId}-`)) continue;
    await service.from('reservations').delete().eq('user_id', u.id);
    await service.from('profiles').delete().eq('id', u.id);
    await service.auth.admin.deleteUser(u.id).catch(() => {});
  }
}

for (const r of results) console.log(`${r.ok ? 'ok  ' : 'FAIL'} ${r.name}${r.ok ? '' : ` -> ${r.error}`}`);
const failed = results.filter((r) => !r.ok);
console.log(JSON.stringify({ passed: results.length - failed.length, failed: failed.length }));
process.exit(failed.length ? 1 : 0);
