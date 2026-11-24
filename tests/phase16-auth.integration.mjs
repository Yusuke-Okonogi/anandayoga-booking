// Phase 1.6: account-enumeration resistance, visitor -> member conversion,
// and local-only mail delivery. Runs against `next dev`, the LOCAL Supabase
// stack and Mailpit on 127.0.0.1.
// Usage: node --env-file=.env.local tests/phase16-auth.integration.mjs [baseUrl]
import assert from 'node:assert/strict';
import net from 'node:net';
import os from 'node:os';
import { randomBytes } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const base = process.argv[2] || 'http://127.0.0.1:3000';
const mailpit = process.env.MAILPIT_URL || 'http://127.0.0.1:54324';
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (!['127.0.0.1', 'localhost'].includes(new URL(url).hostname)) throw new Error('Refusing: not a local Supabase URL');
if (process.env.SMTP_TRANSPORT_MODE !== 'local-smtp') throw new Error('Refusing: SMTP_TRANSPORT_MODE must be local-smtp');
const opts = { auth: { autoRefreshToken: false, persistSession: false } };
const service = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, opts);
const runId = randomBytes(3).toString('hex');
const emailOf = (label) => `phase16-${runId}-${label}@example.test`;
const lessonIds = [];
let ip = 1;
const freshIp = () => ({ 'x-forwarded-for': `198.18.${Math.floor(ip / 250)}.${(ip++ % 250) + 1}` });

async function post(path, body) {
  const t0 = performance.now();
  const res = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', ...freshIp() }, body: JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, body: JSON.parse(text || '{}'), raw: text, ms: performance.now() - t0, headers: Object.fromEntries(res.headers) };
}
async function mails(to, min = 1) {
  for (let i = 0; i < 40; i++) {
    const d = await (await fetch(`${mailpit}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`)).json();
    if ((d.messages || []).length >= min) return Promise.all(d.messages.map(async (m) => (await fetch(`${mailpit}/api/v1/message/${m.ID}`)).json()));
    await new Promise((r) => setTimeout(r, 150));
  }
  return [];
}
async function makeLesson(label, capacity = 20) {
  const s = new Date(Date.now() + 4 * 864e5);
  const { data, error } = await service.from('lessons').insert({ google_calendar_event_id: `phase16-test-${runId}-${label}`, title: `P16 ${label}`, instructor_name: 'Test', capacity, type: 'normal', start_time: s.toISOString(), end_time: new Date(s.getTime() + 36e5).toISOString() }).select('id').single();
  if (error) throw error;
  lessonIds.push(data.id);
  return data.id;
}
async function makeAccount(label, tags = []) {
  const email = emailOf(label);
  const { data, error } = await service.auth.admin.createUser({ email, password: randomBytes(18).toString('base64url'), email_confirm: true, user_metadata: { full_name: `P16 ${label}` } });
  if (error) throw error;
  if (tags.length) await service.from('profiles').update({ tags }).eq('id', data.user.id);
  return { id: data.user.id, email };
}
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
const shape = (r) => ({ status: r.status, keys: Object.keys(r.body).sort().join(','), cache: r.headers['cache-control'] });

const results = [];
async function check(name, fn) {
  try { await fn(); results.push({ name, ok: true }); }
  catch (error) { results.push({ name, ok: false, error: error.message }); }
}

const admin = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, opts);
await admin.auth.signInWithPassword({ email: process.env.DEV_ADMIN_EMAIL, password: process.env.DEV_ADMIN_PASSWORD });
const member = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, opts);
await member.auth.signInWithPassword({ email: process.env.DEV_MEMBER_EMAIL, password: process.env.DEV_MEMBER_PASSWORD });

try {
  const lesson = await makeLesson('main');

  await check('registered vs unregistered address: identical status, body shape and headers', async () => {
    const m = await makeAccount('reg');
    const regResp = await post('/api/visitor/verification', { fullName: '試験', email: m.email, lessonId: lesson });
    const newResp = await post('/api/visitor/verification', { fullName: '試験', email: emailOf('new'), lessonId: lesson });
    assert.deepEqual(shape(regResp), shape(newResp));
    assert.equal(regResp.status, 200);
    assert.match(regResp.body.verificationId, /^[0-9a-f-]{36}$/);
  });

  await check('registered address: login notice mailed, never a code; confirm/resend look like a normal flow', async () => {
    const m = await makeAccount('notice');
    const r =await post('/api/visitor/verification', { fullName: '試験', email: m.email, lessonId: lesson });
    const list = await mails(m.email, 1);
    assert.equal(list.length, 1);
    assert.match(list[0].Subject, /ログインのご案内/);
    assert.ok(!/letter-spacing:6px">\d{6}</.test(list[0].HTML), 'no code in the notice');
    const { data: row } = await service.from('visitor_verifications').select('purpose, code_hash').eq('id', r.body.verificationId).single();
    assert.equal(row.purpose, 'member_notice'); assert.match(row.code_hash, /^[0-9a-f]{64}$/);
    // any code is "wrong" with the same response as a real verification
    const fresh = await post('/api/visitor/verification', { fullName: '試験', email: emailOf('control'), lessonId: lesson });
    const wrongMember = await post('/api/visitor/verification/confirm', { verificationId: r.body.verificationId, code: '123456' });
    const wrongFresh = await post('/api/visitor/verification/confirm', { verificationId: fresh.body.verificationId, code: '123456' });
    assert.deepEqual([wrongMember.status, wrongMember.body], [wrongFresh.status, wrongFresh.body]);
    const statuses = [];
    for (let i = 0; i < 4; i++) statuses.push((await post('/api/visitor/verification/confirm', { verificationId: r.body.verificationId, code: String(200000 + i) })).status);
    assert.deepEqual(statuses, [400, 400, 400, 429], 'locks after 5 like a normal verification');
    assert.equal((await service.from('profiles').select('id').eq('email', m.email)).data.length, 1, 'no second account');
  });

  await check('resend on a registered address: same response; notice re-sent, still no code', async () => {
    const m = await makeAccount('resend');
    const r = await post('/api/visitor/verification', { fullName: '試験', email: m.email, lessonId: lesson });
    const f = await post('/api/visitor/verification', { fullName: '試験', email: emailOf('resendnew'), lessonId: lesson });
    const tooSoonM = await post('/api/visitor/verification/resend', { verificationId: r.body.verificationId });
    const tooSoonF = await post('/api/visitor/verification/resend', { verificationId: f.body.verificationId });
    assert.deepEqual([tooSoonM.status, tooSoonM.body], [tooSoonF.status, tooSoonF.body]);
    assert.ok((await mails(m.email, 1)).every((x) => !/letter-spacing:6px">\d{6}</.test(x.HTML)));
  });

  await check('per-address start limit applies equally to registered and unregistered addresses', async () => {
    const m = await makeAccount('limit');
    const reg = []; const unreg = [];
    for (let i = 0; i < 4; i++) {
      reg.push((await post('/api/visitor/verification', { fullName: '試験', email: m.email, lessonId: lesson })).status);
      unreg.push((await post('/api/visitor/verification', { fullName: '試験', email: emailOf('limitnew'), lessonId: lesson })).status);
    }
    assert.deepEqual(reg, [200, 200, 200, 429]);
    assert.deepEqual(unreg, reg);
  });

  await check('response timing: registered vs unregistered medians within 150 ms (padded >= 700 ms)', async () => {
    const regTimes = []; const newTimes = [];
    for (let i = 0; i < 5; i++) {
      const m = await makeAccount(`t${i}`);
      regTimes.push((await post('/api/visitor/verification', { fullName: '試験', email: m.email, lessonId: lesson })).ms);
      newTimes.push((await post('/api/visitor/verification', { fullName: '試験', email: emailOf(`tn${i}`), lessonId: lesson })).ms);
    }
    const diff = Math.abs(median(regTimes) - median(newTimes));
    assert.ok(Math.min(...regTimes, ...newTimes) >= 690, `min ${Math.min(...regTimes, ...newTimes)}`);
    assert.ok(diff < 150, `median diff ${diff.toFixed(0)} ms (reg ${median(regTimes).toFixed(0)}, new ${median(newTimes).toFixed(0)})`);
  });

  await check('visitor -> member: only the ビジター tag is removed; reservations/history kept; audited', async () => {
    const own = await makeLesson('convert');
    const v = await makeAccount('convert', ['ビジター', '体験', 'キャンペーン']);
    const { data: resId, error } = await admin.rpc('admin_reserve_lesson', { p_lesson_id: own, p_user_id: v.id });
    assert.ifError(error);
    const before = (await service.from('reservation_events').select('id').eq('reservation_id', resId)).data.length;
    const r = await admin.rpc('admin_convert_visitor_to_member', { p_user_id: v.id });
    assert.ifError(r.error);
    assert.deepEqual(r.data, ['体験', 'キャンペーン']);
    const { data: prof } = await service.from('profiles').select('tags, role').eq('id', v.id).single();
    assert.deepEqual(prof.tags, ['体験', 'キャンペーン']); assert.equal(prof.role, 'member');
    const { data: res } = await service.from('reservations').select('status').eq('id', resId).single();
    assert.equal(res.status, 'confirmed');
    assert.equal((await service.from('reservation_events').select('id').eq('reservation_id', resId)).data.length, before);
    const { data: ev } = await service.from('member_events').select('event, detail').eq('member_id', v.id);
    assert.equal(ev.length, 1); assert.equal(ev[0].event, 'converted_to_member');
    assert.equal(code(await admin.rpc('admin_convert_visitor_to_member', { p_user_id: v.id })), 'NOT_A_VISITOR');
  });

  await check('conversion opens no verification bypass: converted address gets only the login notice', async () => {
    const v = await makeAccount('bypass', ['ビジター']);
    // verification started while still a visitor (code mailed)
    const pre = await post('/api/visitor/verification', { fullName: '試験', email: v.email, lessonId: lesson });
    const code = (await mails(v.email, 1))[0].HTML.match(/letter-spacing:6px">(\d{6})</)[1];
    assert.ifError((await admin.rpc('admin_convert_visitor_to_member', { p_user_id: v.id })).error);
    // the old code cannot be used to book as the now-member account
    const c = await post('/api/visitor/verification/confirm', { verificationId: pre.body.verificationId, code });
    assert.equal(c.status, 409); assert.equal(c.body.code, 'MEMBER_EXISTS');
    const after = await post('/api/visitor/verification', { fullName: '試験', email: v.email, lessonId: lesson });
    assert.equal(after.status, 200);
    const { data: row } = await service.from('visitor_verifications').select('purpose').eq('id', after.body.verificationId).single();
    assert.equal(row.purpose, 'member_notice');
    const { count } = await service.from('reservations').select('id', { count: 'exact', head: true }).eq('user_id', v.id);
    assert.equal(count, 0);
  });

  await check('conversion is admin-only (member / anon refused)', async () => {
    const v = await makeAccount('perm', ['ビジター']);
    assert.equal(code(await member.rpc('admin_convert_visitor_to_member', { p_user_id: v.id })), 'FORBIDDEN');
    const anon = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, opts);
    assert.ok((await anon.rpc('admin_convert_visitor_to_member', { p_user_id: v.id })).error);
    assert.ok((await member.from('member_events').select('id')).data.length === 0);
    const { data: prof } = await service.from('profiles').select('tags').eq('id', v.id).single();
    assert.deepEqual(prof.tags, ['ビジター']);
  });

  await check('admin API permissions: anon 401, member 403 on user management', async () => {
    const memberToken = (await member.auth.getSession()).data.session.access_token;
    let res = await fetch(base + '/api/admin/users', { method: 'POST', headers: { 'content-type': 'application/json', ...freshIp() }, body: '{"full_name":"x"}' });
    assert.equal(res.status, 401);
    res = await fetch(base + '/api/admin/users', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${memberToken}`, ...freshIp() }, body: '{"full_name":"x"}' });
    assert.equal(res.status, 403);
  });

  await check('Mailpit: app mail delivered over 127.0.0.1 SMTP; ports not reachable via LAN addresses', async () => {
    const r = await post('/api/visitor/verification', { fullName: '試験', email: emailOf('mail'), lessonId: lesson });
    assert.equal(r.status, 200);
    assert.equal((await mails(emailOf('mail'), 1)).length, 1);
    const probe = (host, port) => new Promise((resolve) => {
      const s = net.connect({ host, port, timeout: 1200 }, () => { s.destroy(); resolve(true); });
      s.on('error', () => resolve(false)); s.on('timeout', () => { s.destroy(); resolve(false); });
    });
    assert.equal(await probe('127.0.0.1', 54325), true);
    const lan = Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => i.address);
    for (const host of lan) for (const port of [54324, 54325]) assert.equal(await probe(host, port), false, `${port} reachable on a LAN address`);
  });
} finally {
  const { data: profiles } = await service.from('profiles').select('id').like('email', `phase16-${runId}-%`);
  for (const p of profiles || []) {
    await service.from('reservations').delete().eq('user_id', p.id);
    await service.from('profiles').delete().eq('id', p.id);
    await service.auth.admin.deleteUser(p.id);
  }
  if (lessonIds.length) {
    await service.from('reservations').delete().in('lesson_id', lessonIds);
    await service.from('lessons').delete().in('id', lessonIds);
  }
  await admin.auth.signOut(); await member.auth.signOut();
}

function code(r) { return r.error?.message; }
for (const r of results) console.log(`${r.ok ? 'ok  ' : 'FAIL'} ${r.name}${r.ok ? '' : ` -> ${r.error}`}`);
const failed = results.filter((r) => !r.ok);
console.log(JSON.stringify({ passed: results.length - failed.length, failed: failed.length }));
process.exit(failed.length ? 1 : 0);
