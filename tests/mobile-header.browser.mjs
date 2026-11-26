// Sticky mobile header check in a real (headless) Chrome via the DevTools Protocol.
// No extra packages: Node 22's global WebSocket + the locally installed Chrome.
//   node --env-file=.env.local tests/mobile-header.browser.mjs [baseUrl] [screenshotDir]
// Needs `next dev` (or start) on baseUrl and the LOCAL Supabase stack.
// Signs in only as DEV_MEMBER (read-only use: login / logout, no data changes).
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createClient } from '@supabase/supabase-js';

const base = process.argv[2] || 'http://127.0.0.1:3000';
const shotDir = process.argv[3] || null;
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
for (const u of [base, supabaseUrl]) if (!['127.0.0.1', 'localhost'].includes(new URL(u).hostname)) throw new Error('Refusing: not local');
const chromePath = process.env.CHROME_PATH || ['C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(existsSync);
if (!chromePath) throw new Error('Chrome not found; set CHROME_PATH');
const storageKey = `sb-${new URL(supabaseUrl).hostname.split('.')[0]}-auth-token`;
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const ANDROID_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- Chrome + CDP -------------------------------------------------------------
const profileDir = mkdtempSync(join(tmpdir(), 'mh-chrome-'));
const port = 9300 + Math.floor(Math.random() * 500);
const chrome = spawn(chromePath, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profileDir}`, '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', 'about:blank'], { stdio: 'ignore' });
let ws; let seq = 0; const pending = new Map(); const listeners = [];
async function connect() {
  for (let i = 0; i < 50; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const page = list.find((t) => t.type === 'page');
      if (page) { ws = new WebSocket(page.webSocketDebuggerUrl); break; }
    } catch { /* not up yet */ }
    await sleep(200);
  }
  if (!ws) throw new Error('could not connect to Chrome');
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) { const { resolve, reject } = pending.get(msg.id); pending.delete(msg.id); if (msg.error) reject(new Error(msg.error.message)); else resolve(msg.result); }
    else if (msg.method) for (const l of listeners) l(msg);
  };
}
const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
async function evaluate(expression) {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
}
async function goto(path) {
  const loaded = new Promise((res) => { const l = (m) => { if (m.method === 'Page.loadEventFired') { listeners.splice(listeners.indexOf(l), 1); res(); } }; listeners.push(l); });
  await send('Page.navigate', { url: base + path });
  await Promise.race([loaded, sleep(30000)]);
}
async function waitFor(expression, timeout = 20000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) { if (await evaluate(expression).catch(() => false)) return true; await sleep(150); }
  throw new Error(`timeout waiting for: ${expression.slice(0, 80)}`);
}
async function setDevice(width, ua) {
  await send('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 2, mobile: width < 1024 });
  await send('Emulation.setTouchEmulationEnabled', { enabled: width < 1024, maxTouchPoints: 5 });
  await send('Network.setUserAgentOverride', { userAgent: width < 1024 ? ua : 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36' });
}
async function shot(name) {
  if (!shotDir) return;
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(shotDir, `${name}.png`), Buffer.from(data, 'base64'));
}

// header geometry and stacking at the current scroll position
const PROBE = `(() => {
  const h = document.querySelector('[data-global-mobile-header]');
  if (!h) return { exists: false };
  const cs = getComputedStyle(h); const r = h.getBoundingClientRect();
  const logo = h.querySelector('a[href="/"]')?.getBoundingClientRect();
  const acct = h.lastElementChild?.getBoundingClientRect();
  const hit = document.elementFromPoint(Math.min(innerWidth - 24, r.right - 24), r.top + r.height / 2);
  const fab = document.querySelector('.mobile-menu-fab');
  return {
    exists: true, display: cs.display, position: cs.position, top: Math.round(r.top), height: Math.round(r.height), width: Math.round(r.width),
    bg: cs.backgroundColor, state: h.dataset.accountState, scrollY: Math.round(scrollY), maxScroll: Math.round(document.documentElement.scrollHeight - innerHeight),
    onTop: !!hit && h.contains(hit), logoRight: logo ? Math.round(logo.right) : null, acctLeft: acct ? Math.round(acct.left) : null, acctRight: acct ? Math.round(acct.right) : null,
    text: h.innerText.replace(/\\s+/g, ' ').trim(),
    loginColor: h.querySelector('.mh-login') ? getComputedStyle(h.querySelector('.mh-login')).color : null,
    nameColor: h.querySelector('.mh-chip-name') ? getComputedStyle(h.querySelector('.mh-chip-name')).color : null,
    bodyOverflowX: getComputedStyle(document.body).overflowX, vw: innerWidth,
    fab: fab ? (() => { const f = fab.getBoundingClientRect(); return { visible: getComputedStyle(fab).display !== 'none', centerX: Math.round(f.left + f.width / 2), bottomGap: Math.round(innerHeight - f.bottom) }; })() : null,
    bar: (() => { const n = document.querySelector('.program-mobile-cta'); if (!n) return null; const b = n.getBoundingClientRect(); return { display: getComputedStyle(n).display, bottomGap: Math.round(innerHeight - b.bottom), width: Math.round(b.width), sideGap: Math.round(b.left), radius: parseFloat(getComputedStyle(n).borderTopLeftRadius), hrefs: [...n.querySelectorAll('a')].map((a) => a.getAttribute('href')), hasFab: !!n.querySelector('.mobile-menu-fab') }; })(),
  };
})()`;

const results = [];
async function check(name, fn) {
  if (process.env.ONLY && !new RegExp(process.env.ONLY).test(name)) return; // ONLY=<regex> runs a subset
  try { await fn(); results.push({ name, ok: true }); }
  catch (error) { results.push({ name, ok: false, error: error.message }); }
}
async function probe() { return evaluate(PROBE); }
function assertSticky(p, label) {
  assert.ok(p.exists, `${label}: header missing`);
  assert.equal(p.display, 'flex', `${label}: display ${p.display}`);
  assert.equal(p.position, 'sticky', `${label}: position ${p.position}`);
  assert.ok(Math.abs(p.top) <= 1, `${label}: header top ${p.top}px at scrollY ${p.scrollY} (should stay at 0)`);
  assert.equal(p.height, 56, `${label}: height ${p.height}`);
  assert.equal(p.bg, 'rgb(255, 255, 255)', `${label}: background ${p.bg}`);
  assert.ok(p.onTop, `${label}: something covers the header`);
  assert.ok(p.logoRight < p.acctLeft, `${label}: logo (${p.logoRight}) overlaps account (${p.acctLeft})`);
  assert.ok(p.acctRight <= p.vw, `${label}: account area overflows the viewport`);
  assert.notEqual(p.bodyOverflowX, 'hidden', `${label}: body overflow-x hidden breaks sticky`);
  // readable on every page, including the app screens whose link colours inherit
  if (p.state === 'signed-out') assert.equal(p.loginColor, 'rgb(255, 255, 255)', `${label}: login button text colour ${p.loginColor}`);
  if (p.state === 'signed-in') assert.equal(p.nameColor, 'rgb(41, 37, 36)', `${label}: member name colour ${p.nameColor}`);
}
async function scrollChecks(label) {
  await evaluate('window.scrollTo(0, 0)'); await sleep(150);
  assertSticky(await probe(), `${label} @top`);
  const max = await evaluate('document.documentElement.scrollHeight - innerHeight');
  assert.ok(max > 200, `${label}: page too short to scroll (${max}px)`);
  for (const f of [0.35, 0.7, 1]) {
    await evaluate(`window.scrollTo(0, ${Math.round(max * f)})`); await sleep(200);
    const p = await probe();
    assert.ok(p.scrollY > 0, `${label}: did not scroll`);
    assertSticky(p, `${label} @${Math.round(f * 100)}%`);
  }
  const p = await probe();
  // 2026-11-26: every page has the floating bottom bar 体験レッスン | MENU | WEB予約 (capsule, 12px+ side
  // margins, max 420px, 10px above the bottom edge) with the MENU button in its centre
  assert.ok(p.fab?.visible && Math.abs(p.fab.centerX - p.vw / 2) <= 2 && p.fab.bottomGap >= 8, `${label}: MENU button not at bottom centre`);
  assert.ok(p.bar && p.bar.display === 'grid' && p.bar.bottomGap === 10 && p.bar.sideGap >= 12 && p.bar.width <= 420 && p.bar.radius >= 18 && p.bar.hasFab && JSON.stringify(p.bar.hrefs) === '["/#trial","/booking"]', `${label}: bottom bar missing or wrong ${JSON.stringify(p.bar)}`);
}

// ---- sessions --------------------------------------------------------------------
async function memberSession() {
  const c = createClient(supabaseUrl, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data, error } = await c.auth.signInWithPassword({ email: process.env.DEV_MEMBER_EMAIL, password: process.env.DEV_MEMBER_PASSWORD });
  if (error) throw new Error('member sign-in failed');
  return data.session;
}
// a member with NO name anywhere (test-owned; deleted at the end)
const nameless = { email: `browser-nameless-${Date.now().toString(36)}@example.test`, password: `Nl-${Math.random().toString(36).slice(2)}-${Date.now()}`, id: null };
async function namelessSession() {
  const service = createClient(supabaseUrl, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data, error } = await service.auth.admin.createUser({ email: nameless.email, password: nameless.password, email_confirm: true });
  if (error) throw error;
  nameless.id = data.user.id;
  const c = createClient(supabaseUrl, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { autoRefreshToken: false, persistSession: false } });
  return (await c.auth.signInWithPassword({ email: nameless.email, password: nameless.password })).data.session;
}
async function deleteNameless() {
  if (!nameless.id) return;
  const service = createClient(supabaseUrl, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { autoRefreshToken: false, persistSession: false } });
  await service.from('profiles').delete().eq('id', nameless.id);
  await service.auth.admin.deleteUser(nameless.id).catch(() => {});
}
// the same name in the three places: my page card, mobile header chip, PC sidebar
const NAMES = `(() => ({
  mypage: document.querySelector('.member-name')?.textContent.trim() ?? null,
  mobile: document.querySelector('[data-global-mobile-header] .mh-chip-name')?.textContent.trim() ?? null,
  sidebar: document.querySelector('[data-sidebar-account] .sidebar-account-name')?.textContent.trim() ?? null,
}))()`;

async function setSession(session) {
  await goto('/privacy');
  await evaluate(session ? `localStorage.setItem(${JSON.stringify(storageKey)}, ${JSON.stringify(JSON.stringify(session))})` : `localStorage.removeItem(${JSON.stringify(storageKey)})`);
}

try {
  await connect();
  await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
  let session = await memberSession();
  const memberName = (await (await fetch(`${base}/api/me`, { headers: { authorization: `Bearer ${session.access_token}` } })).json()).profile?.display_name;
  assert.ok(memberName, 'dev member has a display name');
  const namelessSess = await namelessSession();

  for (const [width, ua, uaName] of [[375, IPHONE_UA, 'ios'], [390, IPHONE_UA, 'ios'], [430, ANDROID_UA, 'android'], [1280, '', 'pc']]) {
    const label = width === 1280 ? 'sidebar' : 'mobile';
    await check(`${width}px ${uaName}: same member name on my page and in the ${label === 'sidebar' ? 'PC sidebar' : 'mobile header'}; nameless member shows 「会員」`, async () => {
      await setDevice(width, ua);
      for (const [sess, expected] of [[session, memberName], [namelessSess, '会員']]) {
        await setSession(sess); await goto('/mypage');
        await waitFor(`!!document.querySelector('.member-name') && !!${label === 'sidebar' ? `document.querySelector('[data-sidebar-account] .sidebar-account-name')` : `document.querySelector('[data-global-mobile-header] .mh-chip-name')`}`);
        await sleep(300);
        const n = await evaluate(NAMES);
        assert.equal(n.mypage, `${expected} 様`, `my page: ${JSON.stringify(n)}`);
        assert.equal(label === 'sidebar' ? n.sidebar : n.mobile, `${expected}さん`, `${label}: ${JSON.stringify(n)}`);
        if (width < 1024) assertSticky(await probe(), `mypage ${expected}`);
        await shot(`${width}-name-${expected === '会員' ? 'nameless' : 'member'}`);
      }
    });
  }
  await check('PC sidebar: login / logout switch the account line', async () => {
    await setDevice(1280, ''); await setSession(session); await goto('/');
    await waitFor(`!!document.querySelector('[data-sidebar-account]')`);
    await evaluate(`[...document.querySelectorAll('aside button, nav button, div button')].find((b) => b.closest('[data-sidebar-account]') === null && b.parentElement?.querySelector('a[href="/mypage"]') && b.querySelector('svg'))?.click()`);
    await waitFor(`!document.querySelector('[data-sidebar-account]') && [...document.querySelectorAll('a[href="/login"]')].some((a) => a.offsetParent !== null)`);
  });
  // sign-out revokes every session of the dev member: take a fresh one for the remaining checks
  session = await memberSession();

  for (const [width, ua, uaName] of [[375, IPHONE_UA, 'ios'], [390, IPHONE_UA, 'ios'], [430, ANDROID_UA, 'android']]) {
    await setDevice(width, ua);
    for (const signedIn of [false, true]) {
      const who = signedIn ? 'signed-in' : 'signed-out';
      await setSession(signedIn ? session : null);

      await check(`${width}px ${uaName} ${who}: top page - header follows the whole long page`, async () => {
        await goto('/');
        await waitFor(`document.querySelector('[data-global-mobile-header]')?.dataset.accountState === '${who}'`);
        const p = await probe();
        if (signedIn) { assert.match(p.text, /ログイン中/); assert.ok(p.text.includes(`${memberName}さん`), `name shown: ${p.text}`); }
        else assert.match(p.text, /ログイン/);
        await scrollChecks('top page');
        await shot(`${width}-${who}-top-scrolled`);
      });

      await check(`${width}px ${uaName} ${who}: anchors (#price, #access) land below the header`, async () => {
        for (const id of ['price', 'access', 'news']) {
          await evaluate(`document.getElementById('${id}').scrollIntoView()`); await sleep(250);
          const gap = await evaluate(`document.getElementById('${id}').getBoundingClientRect().top - document.querySelector('[data-global-mobile-header]').getBoundingClientRect().bottom`);
          assert.ok(gap >= 0, `#${id} hidden ${-gap}px under the header`);
        }
      });

      await check(`${width}px ${uaName} ${who}: booking page - day / week / month views`, async () => {
        await goto('/booking');
        await waitFor(`document.querySelectorAll('button.segment').length === 3 && document.querySelector('[data-global-mobile-header]')?.dataset.accountState === '${who}'`);
        for (const [i, mode] of [[0, 'day'], [1, 'week'], [2, 'month']]) {
          await evaluate(`document.querySelectorAll('button.segment')[${i}].click()`); await sleep(500);
          const max = await evaluate('document.documentElement.scrollHeight - innerHeight');
          await evaluate('window.scrollTo(0, 0)'); await sleep(100);
          assertSticky(await probe(), `booking ${mode} @top`);
          if (max > 40) { await evaluate(`window.scrollTo(0, ${max})`); await sleep(200); assertSticky(await probe(), `booking ${mode} @bottom`); }
          await shot(`${width}-${who}-booking-${mode}`);
        }
      });

      if (signedIn) {
        await check(`${width}px ${uaName} signed-in: my page`, async () => {
          await goto('/mypage');
          await waitFor(`location.pathname === '/mypage' && document.querySelector('[data-global-mobile-header]')?.dataset.accountState === 'signed-in'`);
          await sleep(800);
          const max = await evaluate('document.documentElement.scrollHeight - innerHeight');
          await evaluate('window.scrollTo(0, 0)'); assertSticky(await probe(), 'mypage @top');
          if (max > 40) { await evaluate(`window.scrollTo(0, ${max})`); await sleep(200); assertSticky(await probe(), 'mypage @bottom'); }
          await shot(`${width}-signed-in-mypage`);
        });
        await check(`${width}px ${uaName} signed-in: tapping the member chip opens my page`, async () => {
          await goto('/');
          await waitFor(`document.querySelector('[data-global-mobile-header]')?.dataset.accountState === 'signed-in'`);
          await evaluate(`document.querySelector('[data-global-mobile-header] a[href="/mypage"]').click()`);
          await waitFor(`location.pathname === '/mypage'`);
        });
      }
    }

    await check(`${width}px: menu anchor 講師紹介 / 料金 from another page (/booking, /privacy) lands on the section`, async () => {
      for (const [start, label, id] of [['/booking', '講師紹介', 'instructor'], ['/privacy', '講師紹介', 'instructor'], ['/booking', '料金', 'price']]) {
        await goto(start); await waitFor(`!!document.querySelector('.mobile-menu-fab')`); await sleep(500);
        await evaluate(`document.querySelector('.mobile-menu-fab').click()`); await sleep(350);
        await evaluate(`[...document.querySelectorAll('#public-mobile-drawer a')].find((a) => a.textContent.trim() === ${JSON.stringify(label)}).click()`);
        await waitFor(`location.pathname === '/' && !!document.getElementById('${id}')`);
        await sleep(2000);
        const r = await evaluate(`(() => { const t = document.getElementById('${id}'); const h = document.querySelector('[data-global-mobile-header]').getBoundingClientRect(); const b = t.getBoundingClientRect(); return { gap: Math.round(b.top - h.bottom), hash: location.hash, scrollY: Math.round(scrollY) }; })()`);
        assert.ok(r.gap >= 0 && r.gap <= 24, `${start} -> ${label} (#${id}): ${JSON.stringify(r)}`);
      }
    });

    await check(`${width}px: very long member name is truncated, never overlaps the logo`, async () => {
      await setSession(session); await goto('/');
      await waitFor(`document.querySelector('[data-global-mobile-header]')?.dataset.accountState === 'signed-in'`);
      await evaluate(`(() => { const s = document.querySelector('[data-global-mobile-header] a[href="/mypage"] .truncate'); s.textContent = 'とても長いお名前のテスト会員さまアナンダヨガスタジオ会員さん'; })()`);
      await sleep(100);
      const p = await probe();
      assert.ok(p.logoRight < p.acctLeft && p.acctRight <= p.vw, `overlap: logo ${p.logoRight} / account ${p.acctLeft}-${p.acctRight} / vw ${p.vw}`);
      assert.ok(await evaluate(`(() => { const s = document.querySelector('[data-global-mobile-header] .truncate'); return s.scrollWidth > s.clientWidth && getComputedStyle(s).textOverflow === 'ellipsis'; })()`), 'not truncated with ellipsis');
      assert.equal(p.height, 56);
      await shot(`${width}-long-name`);
    });

    await check(`${width}px: every menu anchor (クラス, 体験, 料金, 講師紹介, アクセス, お知らせ) scrolls its section to just below the header`, async () => {
      const report = [];
      for (const [label, id] of [['クラス', 'class'], ['体験レッスン', 'trial'], ['料金', 'price'], ['講師紹介', 'instructor'], ['アクセス', 'access'], ['お知らせ', 'news']]) {
        await goto('/'); await waitFor(`!!document.querySelector('.mobile-menu-fab') && !!document.getElementById('${id}')`);
        await sleep(400);
        await evaluate(`document.querySelector('.mobile-menu-fab').click()`); await sleep(350);
        await evaluate(`[...document.querySelectorAll('#public-mobile-drawer a')].find((a) => a.textContent.trim() === ${JSON.stringify(label)}).click()`);
        await sleep(1200);
        const r = await evaluate(`(() => { const t = document.getElementById('${id}'); const h = document.querySelector('[data-global-mobile-header]').getBoundingClientRect(); const b = t.getBoundingClientRect(); return { gap: Math.round(b.top - h.bottom), hash: location.hash, scrollY: Math.round(scrollY), inView: b.top < innerHeight && b.bottom > h.bottom }; })()`);
        report.push(`${label}:${JSON.stringify(r)}`);
        assert.ok(r.inView && r.gap >= 0 && r.gap <= 24, `${label} (#${id}) not shown below the header: ${JSON.stringify(r)}`);
      }
    });

    await check(`${width}px: menu drawer covers the header; MENU button stays above the drawer`, async () => {
      await goto('/');
      // the header leaves 'loading' once React has hydrated it, so the tap is not lost before hydration
      await waitFor(`!!document.querySelector('.mobile-menu-fab') && document.querySelector('[data-global-mobile-header]')?.dataset.accountState !== 'loading'`);
      await evaluate(`document.querySelector('.mobile-menu-fab').click()`); await sleep(350);
      const z = await evaluate(`(() => { const d = document.getElementById('public-mobile-drawer'); const f = document.querySelector('.mobile-menu-fab'); const h = document.querySelector('[data-global-mobile-header]').getBoundingClientRect(); const hit = document.elementFromPoint(20, h.top + 20); return { drawerVisible: getComputedStyle(d).visibility === 'visible', topHitInDrawer: d.contains(hit), fabZ: +getComputedStyle(f).zIndex, drawerZ: +getComputedStyle(d).zIndex }; })()`);
      assert.ok(z.drawerVisible && z.topHitInDrawer && z.fabZ > z.drawerZ, JSON.stringify(z));
      await evaluate(`document.querySelector('.mobile-menu-fab').click()`); await sleep(300);
    });
  }

  await check('login and logout update the header immediately (real login form, 390px)', async () => {
    await setDevice(390, IPHONE_UA); await setSession(null);
    await goto('/login');
    // wait until React has hydrated the form; values typed before that are lost
    await waitFor(`(() => { const el = document.querySelector('input[type=email]'); return !!el && !!document.querySelector('input[type=password]') && Object.keys(el).some((k) => k.startsWith('__reactProps')); })()`);
    await evaluate(`(() => { const set = (el, v) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); };
      set(document.querySelector('input[type=email]'), ${JSON.stringify(process.env.DEV_MEMBER_EMAIL)}); set(document.querySelector('input[type=password]'), ${JSON.stringify(process.env.DEV_MEMBER_PASSWORD)}); })()`);
    await sleep(300); // let React commit the controlled inputs before submitting
    assert.ok(await evaluate(`document.querySelector('input[type=email]').value.length > 0 && document.querySelector('input[type=password]').form.checkValidity()`), 'login form not filled');
    await evaluate(`document.querySelector('input[type=password]').form.requestSubmit()`);
    try {
      await waitFor(`location.pathname === '/booking' && document.querySelector('[data-global-mobile-header]')?.dataset.accountState === 'signed-in'`);
    } catch (e) {
      const state = await evaluate(`JSON.stringify({ path: location.pathname, header: document.querySelector('[data-global-mobile-header]')?.dataset.accountState ?? null, message: (document.querySelector('.form-message, [role=alert], [role=status]')?.textContent || '').slice(0, 80) })`).catch(() => 'n/a');
      throw new Error(`${e.message} | page: ${state}`);
    }
    await evaluate(`document.querySelector('.mobile-menu-fab').click()`); await sleep(300);
    // the drawer's Logout button (signOut -> SIGNED_OUT -> header flips before the redirect lands)
    await evaluate(`[...document.querySelectorAll('#public-mobile-drawer button')].find((b) => /logout/i.test(b.textContent)).click()`);
    await waitFor(`document.querySelector('[data-global-mobile-header]')?.dataset.accountState === 'signed-out'`);
  });

  await check('PC layout (1280px): mobile header not shown', async () => {
    await setDevice(1280, ''); await setSession(null); await goto('/');
    await sleep(500);
    const p = await probe();
    assert.equal(p.display, 'none');
  });

  await check('admin screens keep their own header (no member header on /admin)', async () => {
    await setDevice(390, IPHONE_UA); await goto('/admin'); await sleep(800);
    assert.equal(await evaluate(`!!document.querySelector('[data-global-mobile-header]')`), false);
  });
} finally {
  await deleteNameless().catch(() => {});
  try { ws?.close(); } catch { /* ignore */ }
  chrome.kill();
  await sleep(500);
  try { rmSync(profileDir, { recursive: true, force: true }); } catch { /* locked files on Windows */ }
}

for (const r of results) console.log(`${r.ok ? 'ok  ' : 'FAIL'} ${r.name}${r.ok ? '' : ` -> ${r.error}`}`);
const failed = results.filter((r) => !r.ok);
console.log(JSON.stringify({ passed: results.length - failed.length, failed: failed.length }));
process.exit(failed.length ? 1 : 0);
