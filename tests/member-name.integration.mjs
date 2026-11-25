// Member display name via GET /api/me, against `next dev` and the LOCAL stack.
//   node --env-file=.env.local tests/member-name.integration.mjs [baseUrl]
// Creates and deletes its own users only (prefix membername-); the shared dev
// accounts are only signed in to (read-only).
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const base = process.argv[2] || 'http://127.0.0.1:3000';
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
for (const u of [base, url]) if (!['127.0.0.1', 'localhost'].includes(new URL(u).hostname)) throw new Error('Refusing: not local');
const opts = { auth: { autoRefreshToken: false, persistSession: false } };
const service = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, opts);
const anon = () => createClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, opts);
const runId = randomBytes(3).toString('hex');
const emailOf = (l) => `membername-${runId}-${l}@example.test`;
let ip = Math.floor(Math.random() * 60000);
const hdr = (token) => ({ 'x-forwarded-for': `198.24.${Math.floor(ip / 250) % 250}.${(ip++ % 250) + 1}`, ...(token ? { authorization: `Bearer ${token}` } : {}) });
const me = async (token, query = '') => { const r = await fetch(`${base}/api/me${query}`, { headers: hdr(token) }); return { status: r.status, body: await r.json().catch(() => null) }; };

async function createUser(label, metadata) {
  const password = randomBytes(15).toString('base64url');
  const { data, error } = await service.auth.admin.createUser({ email: emailOf(label), password, email_confirm: true, ...(metadata ? { user_metadata: metadata } : {}) });
  if (error) throw error;
  return { id: data.user.id, password };
}
async function signIn(email, password) {
  const { data, error } = await anon().auth.signInWithPassword({ email, password });
  if (error) throw new Error(`sign-in failed (${email.split('@')[0]})`);
  return data.session.access_token;
}

const results = [];
async function check(name, fn) {
  try { await fn(); results.push({ name, ok: true }); }
  catch (error) { results.push({ name, ok: false, error: error.message }); }
}

try {
  // created like a dashboard "Add user": no metadata -> profiles.full_name stays empty
  const a = await createUser('nometa', null);
  const tokenA = await signIn(emailOf('nometa'), a.password);

  await check('no name anywhere: display_name null (UI shows 「会員」), profile still returned', async () => {
    const r = await me(tokenA);
    assert.equal(r.status, 200);
    assert.equal(r.body.profile.id, a.id);
    assert.equal(r.body.profile.full_name, null);
    assert.equal(r.body.profile.display_name, null);
    assert.equal(r.body.profile.display_name_source, null);
  });

  await check('Auth "Display name" set later (metadata only, profiles empty): used as fallback', async () => {
    const u = await service.auth.admin.updateUserById(a.id, { user_metadata: { display_name: 'メロンワークス開発アカウント' } });
    assert.ifError(u.error);
    const p = (await service.from('profiles').select('full_name').eq('id', a.id).single()).data;
    assert.equal(p.full_name, null, 'the trigger does not copy later metadata changes (root cause)');
    const r = await me(tokenA);
    assert.equal(r.body.profile.display_name, 'メロンワークス開発アカウント');
    assert.equal(r.body.profile.display_name_source, 'auth');
  });

  await check('profiles.full_name wins over the Auth display name once it is set', async () => {
    assert.ifError((await service.from('profiles').update({ full_name: '山田 花子' }).eq('id', a.id)).error);
    const r = await me(tokenA);
    assert.equal(r.body.profile.display_name, '山田 花子');
    assert.equal(r.body.profile.display_name_source, 'profile');
  });

  await check("another member's data is never returned (id comes only from the token)", async () => {
    const b = await createUser('other', { full_name: '他人 次郎' });
    const tokenB = await signIn(emailOf('other'), b.password);
    const r = await me(tokenB, `?id=${a.id}&user_id=${a.id}`);
    assert.equal(r.body.profile.id, b.id);
    assert.equal(r.body.profile.display_name, '他人 次郎');
    assert.ok(!JSON.stringify(r.body).includes('山田'), 'no data of member A');
    assert.equal((await me(null)).status, 401);
    assert.equal((await me('not-a-token')).status, 401);
  });

  await check('sign-up from the login form (options.data.full_name) stores the name in profiles', async () => {
    const password = randomBytes(15).toString('base64url');
    const s = await anon().auth.signUp({ email: emailOf('signup'), password, options: { data: { full_name: '新規 太郎' } } });
    assert.ifError(s.error);
    const p = (await service.from('profiles').select('full_name').eq('id', s.data.user.id).single()).data;
    assert.equal(p.full_name, '新規 太郎');
    if (s.data.session) {
      const r = await me(s.data.session.access_token);
      assert.equal(r.body.profile.display_name, '新規 太郎'); assert.equal(r.body.profile.display_name_source, 'profile');
    }
  });

  await check('member created by an admin (POST /api/admin/users) has the name in profiles and /api/me', async () => {
    const adminToken = await signIn(process.env.DEV_ADMIN_EMAIL, process.env.DEV_ADMIN_PASSWORD);
    const res = await fetch(`${base}/api/admin/users`, { method: 'POST', headers: { ...hdr(adminToken), 'content-type': 'application/json' }, body: JSON.stringify({ full_name: '管理者 作成', email: emailOf('admincreated') }) });
    const body = await res.json();
    assert.equal(res.status, 200, JSON.stringify(body).slice(0, 120));
    const p = (await service.from('profiles').select('full_name').eq('id', body.user.id).single()).data;
    assert.equal(p.full_name, '管理者 作成');
    const r = await me(await signIn(emailOf('admincreated'), body.tempPassword));
    assert.equal(r.body.profile.display_name, '管理者 作成');
    assert.equal(r.body.profile.is_admin, false);
  });

  await check('admin account: own name shown, admin flag unchanged by the name logic', async () => {
    const r = await me(await signIn(process.env.DEV_ADMIN_EMAIL, process.env.DEV_ADMIN_PASSWORD));
    assert.equal(r.status, 200);
    assert.equal(r.body.profile.is_admin, true);
    assert.ok(r.body.profile.display_name, 'admin has a display name');
  });
} finally {
  const { data } = await service.auth.admin.listUsers({ perPage: 1000 });
  for (const u of data?.users ?? []) {
    if (!u.email?.startsWith(`membername-${runId}-`)) continue;
    await service.from('reservations').delete().eq('user_id', u.id);
    await service.from('profiles').delete().eq('id', u.id);
    await service.auth.admin.deleteUser(u.id).catch(() => {});
  }
}

for (const r of results) console.log(`${r.ok ? 'ok  ' : 'FAIL'} ${r.name}${r.ok ? '' : ` -> ${r.error}`}`);
const failed = results.filter((r) => !r.ok);
console.log(JSON.stringify({ passed: results.length - failed.length, failed: failed.length }));
process.exit(failed.length ? 1 : 0);
