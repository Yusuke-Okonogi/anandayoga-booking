// "Confirm email" (mailer_autoconfirm = false) behaviour, against a LOCAL stack
// whose Auth runs with confirmations ON, the app server, and Mailpit.
//   node --env-file=<env> tests/email-confirmation.integration.mjs <appBaseUrl>
// Uses only users it creates (prefix emailconf-) and removes them at the end.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const base = process.argv[2] || 'http://127.0.0.1:3000';
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const mailpit = process.env.MAILPIT_URL || 'http://127.0.0.1:54324';
for (const u of [url, base, mailpit]) if (!['127.0.0.1', 'localhost'].includes(new URL(u).hostname)) throw new Error('Refusing: not local');
const opts = { auth: { autoRefreshToken: false, persistSession: false } };
const service = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, opts);
const runId = randomBytes(3).toString('hex');
const emailOf = (label) => `emailconf-${runId}-${label}@example.test`;
const anon = () => createClient(url, anonKey, opts);

const settings = await (await fetch(`${url}/auth/v1/settings`, { headers: { apikey: anonKey } })).json();
if (settings.mailer_autoconfirm !== false) { console.error('Refusing: Auth autoconfirm is not off (confirmations disabled)'); process.exit(2); }

async function mails(to, min = 1) {
  for (let i = 0; i < 60; i++) {
    const d = await (await fetch(`${mailpit}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`)).json();
    if ((d.messages || []).length >= min) return Promise.all(d.messages.map(async (m) => (await fetch(`${mailpit}/api/v1/message/${m.ID}`)).json()));
    await new Promise((r) => setTimeout(r, 200));
  }
  return [];
}
const linkIn = (msg) => (String(msg.HTML || msg.Text).match(/https?:\/\/[^\s"'<>]+\/auth\/v1\/verify[^\s"'<>]*/) || [])[0]?.replace(/&amp;/g, '&');

const results = [];
async function check(name, fn) {
  try { await fn(); results.push({ name, ok: true }); }
  catch (error) { results.push({ name, ok: false, error: error.message }); }
}
const password = randomBytes(15).toString('base64url');
const futureLesson = (await service.from('lessons').select('id').eq('type', 'normal')
  .gt('start_time', new Date(Date.now() + 3 * 3600_000).toISOString()).order('start_time').limit(5)).data;

try {
  await check('existing confirmed member still signs in (no impact on current users)', async () => {
    const r = await anon().auth.signInWithPassword({ email: process.env.DEV_MEMBER_EMAIL, password: process.env.DEV_MEMBER_PASSWORD });
    assert.ifError(r.error);
  });

  let newUserId;
  await check('sign-up: no session, account unconfirmed, confirmation mail delivered', async () => {
    const r = await anon().auth.signUp({ email: emailOf('a'), password, options: { data: { full_name: 'EC A' }, emailRedirectTo: `${base}/mypage` } });
    assert.ifError(r.error);
    assert.equal(r.data.session, null, 'no session before confirmation');
    newUserId = r.data.user.id;
    const u = (await service.auth.admin.getUserById(newUserId)).data.user;
    assert.equal(u.email_confirmed_at ?? null, null);
    const m = await mails(emailOf('a'));
    assert.equal(m.length, 1, 'one confirmation mail');
    assert.ok(linkIn(m[0]), 'mail contains a verify link');
  });

  await check('unconfirmed: a profile row already exists (auth trigger runs at sign-up)', async () => {
    const p = await service.from('profiles').select('id, role').eq('id', newUserId);
    assert.equal(p.data.length, 1); assert.equal(p.data[0].role, 'member');
  });

  await check('unconfirmed: sign-in refused (email_not_confirmed), so no token for any API', async () => {
    const r = await anon().auth.signInWithPassword({ email: emailOf('a'), password });
    assert.ok(r.error); assert.equal(r.data.session, null);
    assert.match(String(r.error.code || r.error.message), /email_not_confirmed|Email not confirmed/);
  });

  await check('unconfirmed / anonymous: reserve_lesson and the app APIs refuse without a session', async () => {
    assert.ok(futureLesson?.length, 'needs a future normal lesson');
    const r = await anon().rpc('reserve_lesson', { p_lesson_id: futureLesson[0].id });
    assert.ok(r.error, 'anonymous RPC must fail');
    assert.equal((await fetch(`${base}/api/me`)).status, 401);
    const rows = await service.from('reservations').select('id').eq('user_id', newUserId);
    assert.equal(rows.data.length, 0);
  });

  await check('signing up again with the same unconfirmed address re-sends the confirmation mail', async () => {
    await new Promise((r) => setTimeout(r, 1200)); // local max_frequency is 1s
    // the login page always passes emailRedirectTo, so the re-sent mail does too
    const r = await anon().auth.signUp({ email: emailOf('a'), password, options: { data: { full_name: 'EC A' }, emailRedirectTo: `${base}/mypage` } });
    assert.ifError(r.error);
    assert.equal(r.data.session, null);
    assert.equal((await mails(emailOf('a'), 2)).length, 2, 'second mail');
  });

  await check('opening the link confirms the address and redirects to the app with a session', async () => {
    const m = await mails(emailOf('a'), 2);
    // Mailpit lists newest first; re-sending replaced the token, so only the latest link is valid
    const latest = [...m].sort((x, y) => Date.parse(y.Date) - Date.parse(x.Date))[0];
    const link = linkIn(latest);
    const res = await fetch(link, { redirect: 'manual' });
    assert.ok([302, 303].includes(res.status), `verify answered ${res.status}`);
    const loc = res.headers.get('location') || '';
    assert.ok(loc.startsWith(`${base}/mypage`), 'redirect goes to the app');
    assert.match(loc, /access_token=/, 'session handed to the app');
    const u = (await service.auth.admin.getUserById(newUserId)).data.user;
    assert.ok(u.email_confirmed_at, 'confirmed');
  });

  await check('confirmed: sign-in works and the member can reserve and cancel', async () => {
    const c = anon();
    const s = await c.auth.signInWithPassword({ email: emailOf('a'), password });
    assert.ifError(s.error);
    const r = await c.rpc('reserve_lesson', { p_lesson_id: futureLesson[futureLesson.length - 1].id });
    assert.ifError(r.error);
    assert.ifError((await c.rpc('cancel_reservation', { p_reservation_id: r.data })).error);
  });

  await check('visitor booking with an UNCONFIRMED member address: treated as a member (login notice mail), no reservation', async () => {
    const s = await anon().auth.signUp({ email: emailOf('b'), password, options: { data: { full_name: 'EC B' } } });
    assert.ifError(s.error);
    await mails(emailOf('b'), 1);
    const res = await fetch(`${base}/api/visitor/verification`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': `198.21.${runId.length}.${Math.floor(Math.random() * 250) + 1}` }, body: JSON.stringify({ fullName: 'EC B', email: emailOf('b'), lessonId: futureLesson[0].id }) });
    assert.equal(res.status, 200, 'same response as for a new visitor (no account enumeration)');
    const m = await mails(emailOf('b'), 2);
    assert.equal(m.length, 2, 'confirmation mail + member notice mail');
    assert.ok(m.some((x) => /ログインのご案内/.test(x.Subject)), 'member notice (login) instead of a code');
    const uid = (await service.from('profiles').select('id').eq('email', emailOf('b')).single()).data?.id;
    if (uid) assert.equal((await service.from('reservations').select('id').eq('user_id', uid)).data.length, 0);
  });

  await check('visitor booking with a NEW address still gets a verification code (separate flow, unaffected)', async () => {
    const res = await fetch(`${base}/api/visitor/verification`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': `198.22.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250) + 1}` }, body: JSON.stringify({ fullName: 'EC V', email: emailOf('visitor'), lessonId: futureLesson[0].id }) });
    assert.equal(res.status, 200);
    const m = await mails(emailOf('visitor'), 1);
    assert.equal(m.length, 1); assert.match(String(m[0].Text || m[0].HTML), /\d{6}/, 'six-digit code');
  });

  await check('admin-created member is confirmed at creation (no mail needed)', async () => {
    const adminClient = anon();
    const s = await adminClient.auth.signInWithPassword({ email: process.env.DEV_ADMIN_EMAIL, password: process.env.DEV_ADMIN_PASSWORD });
    assert.ifError(s.error);
    const res = await fetch(`${base}/api/admin/users`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${s.data.session.access_token}`, 'x-forwarded-for': '198.23.1.1' }, body: JSON.stringify({ full_name: 'EC Admin-made', email: emailOf('adminmade') }) });
    const body = await res.json();
    assert.equal(res.status, 200, JSON.stringify(body));
    const u = (await service.auth.admin.getUserById(body.user.id)).data.user;
    assert.ok(u.email_confirmed_at);
    assert.ifError((await anon().auth.signInWithPassword({ email: emailOf('adminmade'), password: body.tempPassword })).error);
  });

  await check('password reset mail is delivered for a confirmed member', async () => {
    assert.ifError((await anon().auth.resetPasswordForEmail(emailOf('a'), { redirectTo: `${base}/auth/update-password` })).error);
    const m = await mails(emailOf('a'), 3);
    assert.equal(m.length, 3);
  });
} finally {
  const { data } = await service.auth.admin.listUsers({ perPage: 1000 });
  for (const u of data?.users ?? []) {
    if (!u.email?.startsWith(`emailconf-${runId}-`)) continue;
    await service.from('reservations').delete().eq('user_id', u.id);
    await service.from('profiles').delete().eq('id', u.id);
    await service.auth.admin.deleteUser(u.id).catch(() => {});
  }
}

for (const r of results) console.log(`${r.ok ? 'ok  ' : 'FAIL'} ${r.name}${r.ok ? '' : ` -> ${r.error}`}`);
const failed = results.filter((r) => !r.ok);
console.log(JSON.stringify({ passed: results.length - failed.length, failed: failed.length }));
process.exit(failed.length ? 1 : 0);
