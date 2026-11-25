// Release A: how a cancelled lesson looks in a real (headless) Chrome.
//   node --env-file=.env.local tests/calendar-cancel.browser.mjs [baseUrl] [screenshotDir]
// Needs the app (next start / dev) and the LOCAL Supabase stack.
// Creates its own users / lessons (prefix calcancel-ui-) and removes them at the end.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createClient } from '@supabase/supabase-js';

const base = process.argv[2] || 'http://127.0.0.1:3000';
const shotDir = process.argv[3] || null;
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
for (const u of [base, url]) if (!['127.0.0.1', 'localhost'].includes(new URL(u).hostname)) throw new Error('Refusing: not local');
const chrome = process.env.CHROME_PATH || ['C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome'].find(existsSync);
if (!chrome) throw new Error('Chrome not found; set CHROME_PATH');
const opts = { auth: { autoRefreshToken: false, persistSession: false } };
const service = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, opts);
const storageKey = `sb-${new URL(url).hostname.split('.')[0]}-auth-token`;
const prefix = `calcancel-ui-${randomBytes(3).toString('hex')}-`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const userIds = [];
const lessonIds = [];

async function makeUser(label, role) {
  const email = `${prefix}${label}@example.test`;
  const password = randomBytes(18).toString('base64url');
  const { data, error } = await service.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: `表示確認 ${label}` } });
  if (error) throw error;
  userIds.push(data.user.id);
  const r = await service.from('profiles').update({ phone: '090-1111-2222', ...(role ? { role } : {}) }).eq('id', data.user.id);
  if (r.error) throw r.error;
  const client = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, opts);
  const s = await client.auth.signInWithPassword({ email, password });
  if (s.error) throw s.error;
  return { id: data.user.id, client, email, session: s.data.session };
}
async function makeLesson(title, hours) {
  const start = new Date(Date.now() + hours * 3600_000);
  const { data, error } = await service.from('lessons').insert({
    google_calendar_event_id: prefix + lessonIds.length, title, instructor_name: 'Test', capacity: 5, type: 'normal',
    start_time: start.toISOString(), end_time: new Date(start.getTime() + 3600_000).toISOString(),
  }).select('id').single();
  if (error) throw error;
  lessonIds.push(data.id);
  return data.id;
}

const results = [];
async function check(name, fn) {
  try { await fn(); results.push({ name, ok: true }); }
  catch (error) { results.push({ name, ok: false, error: error.message }); }
}

const profileDir = mkdtempSync(join(tmpdir(), 'cc-chrome-'));
const proc = spawn(chrome, ['--headless=new', '--disable-gpu', '--no-first-run', `--user-data-dir=${profileDir}`, '--remote-debugging-port=9339', 'about:blank'], { stdio: 'ignore' });
let ws;
try {
  let target;
  for (let i = 0; i < 60 && !target; i++) {
    try { target = (await (await fetch('http://127.0.0.1:9339/json')).json()).find((t) => t.type === 'page'); } catch { await sleep(250); }
  }
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve) => { ws.onopen = resolve; });
  let seq = 0;
  const pending = new Map();
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
  const send = (method, params = {}) => new Promise((resolve) => { const id = ++seq; pending.set(id, resolve); ws.send(JSON.stringify({ id, method, params })); });
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? 'evaluate failed');
    return r.result.result.value;
  };
  const waitFor = async (expression, label = expression) => {
    for (let i = 0; i < 80; i++) { if (await evaluate(expression).catch(() => false)) return; await sleep(250); }
    throw new Error(`timeout: ${label} | ${(await evaluate('document.body.innerText')).slice(0, 200)}`);
  };
  const open = async (path, session, width = 390, height = 844) => {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 600 });
    await send('Page.navigate', { url: `${base}/robots.txt` }); await sleep(500);
    await evaluate(`localStorage.clear(); localStorage.setItem(${JSON.stringify(storageKey)}, ${JSON.stringify(JSON.stringify(session))})`);
    await send('Page.navigate', { url: base + path }); await sleep(800);
  };
  const text = () => evaluate('document.body.innerText');
  const shot = async (name) => {
    if (!shotDir) return;
    const r = await send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(shotDir, `${name}.png`), Buffer.from(r.result.data, 'base64'));
  };
  await send('Page.enable');

  const admin = await makeUser('admin', 'admin');
  const member = await makeUser('member');
  const cancelledId = await makeLesson('中止になるクラス', 30);
  const normalId = await makeLesson('通常どおりのクラス', 32);
  const staleId = await makeLesson('画面が古いクラス', 34);
  for (const id of [cancelledId, normalId]) assert.equal((await member.client.rpc('reserve_lesson', { p_lesson_id: id })).error, null);
  await service.from('lessons').update({ type: 'cancelled' }).eq('id', cancelledId);

  await check('my page marks only the cancelled lesson and offers no cancel button for it', async () => {
    await open('/mypage', member.session);
    await waitFor(`document.body.innerText.includes('中止になるクラス')`);
    const rows = await evaluate(`[...document.querySelectorAll('.list-row')].map((r) => ({ t: r.innerText, b: r.querySelectorAll('button').length }))`);
    const cancelled = rows.find((r) => r.t.includes('中止になるクラス'));
    const normal = rows.find((r) => r.t.includes('通常どおりのクラス'));
    assert.ok(cancelled.t.includes('開催中止') && cancelled.b === 0, JSON.stringify(cancelled));
    assert.ok(!normal.t.includes('開催中止') && normal.b === 1, JSON.stringify(normal));
    await evaluate(`[...document.querySelectorAll('.list-row')].find((r) => r.innerText.includes('中止になるクラス')).scrollIntoView({ block: 'center' })`);
    assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true, 'no horizontal overflow');
    await shot('mypage-390');
  });

  await check('booking page does not list the cancelled lesson', async () => {
    const r = await (await fetch(`${base}/api/lessons?start=${new Date().toISOString()}&end=${new Date(Date.now() + 3 * 86400_000).toISOString()}`)).json();
    assert.equal(r.lessons.some((l) => l.id === cancelledId), false);
    assert.equal(r.lessons.some((l) => l.id === normalId), true);
  });

  await check('admin dashboard asks to contact the members', async () => {
    await open('/admin', admin.session, 1366, 900);
    await waitFor(`document.body.innerText.includes('ご連絡ください')`);
    const t = await text();
    assert.ok(t.includes('中止になるクラス（1名）'), t.slice(0, 300));
    await shot('admin-dashboard-1366');
  });

  await check('admin lesson detail: contact shown, no booking form, attendance disabled', async () => {
    await evaluate(`[...document.querySelectorAll('.notice button')].find((b) => b.innerText.includes('中止になるクラス')).click()`);
    await waitFor(`document.body.innerText.includes('予約者一覧')`);
    const t = await text();
    assert.ok(t.includes('090-1111-2222') && t.includes(member.email) && t.includes('要連絡'), 'contact');
    assert.equal(t.includes('予約を追加'), false, 'no booking form');
    assert.equal(await evaluate(`[...document.querySelectorAll('button')].find((b) => b.innerText === '出席にする').disabled`), true);
    await shot('admin-detail-1366');
  });

  await check('stale admin screen: proxy booking refused when the lesson was cancelled meanwhile', async () => {
    await open('/admin?tab=lessons', admin.session, 1366, 900);
    await waitFor(`document.body.innerText.includes('画面が古いクラス')`);
    await evaluate(`[...document.querySelectorAll('tr')].find((r) => r.innerText.includes('画面が古いクラス')).querySelector('button').click()`);
    await waitFor(`document.body.innerText.includes('予約を追加')`);
    await service.from('lessons').update({ type: 'cancelled' }).eq('id', staleId);
    await evaluate(`(() => { const s = [...document.querySelectorAll('select')].find((x) => x.getAttribute('aria-label') === '会員を選択'); s.value = ${JSON.stringify(member.id)}; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await sleep(300);
    await evaluate(`[...document.querySelectorAll('button')].find((b) => b.innerText === '追加').click()`);
    await waitFor(`document.body.innerText.includes('開催中止のレッスンには予約を追加できません')`);
    const { count } = await service.from('reservations').select('id', { count: 'exact', head: true }).eq('lesson_id', staleId);
    assert.equal(count, 0);
  });

  await check('check-in page does not list the cancelled lesson', async () => {
    await open('/admin/checkin', admin.session, 1366, 900);
    await sleep(2500);
    assert.equal((await text()).includes('中止になるクラス'), false);
  });

  await check('reservations were not changed', async () => {
    const { data } = await service.from('reservations').select('status').eq('user_id', member.id);
    assert.deepEqual(data.map((r) => r.status), ['confirmed', 'confirmed']);
  });
} finally {
  ws?.close();
  proc.kill();
  if (lessonIds.length) {
    await service.from('reservations').delete().in('lesson_id', lessonIds);
    await service.from('lessons').delete().in('id', lessonIds);
  }
  for (const id of userIds) { await service.from('profiles').delete().eq('id', id); await service.auth.admin.deleteUser(id); }
  await sleep(500);
  try { rmSync(profileDir, { recursive: true, force: true }); } catch { /* Chrome still closing */ }
}
for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.error ? `  [${r.error}]` : ''}`);
console.log(`${results.filter((r) => r.ok).length}/${results.length}`);
process.exit(results.length === 7 && results.every((r) => r.ok) ? 0 : 1);
