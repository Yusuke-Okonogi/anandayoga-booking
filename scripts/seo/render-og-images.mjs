// Renders the share images and app icons from EXISTING site assets and copy
// (no new wording) with the locally installed Chrome (DevTools Protocol).
//   node scripts/seo/render-og-images.mjs
// Outputs (overwritten):
//   public/og/home.png      1200x630  top page (fv-bg.jpg + logo + the current site title)
//   public/og/program.png   1200x630  RYT200 page (FV images and copy of /program)
//   public/apple-touch-icon.png 180x180 opaque, from public/icon.png (the old site's file of that name is an .ico)
//   public/icon.png         512x512   (was app/icon.png, 2250x2250, 750 KB)
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const pub = (p) => pathToFileURL(join(root, 'public', p)).href;
const chromePath = process.env.CHROME_PATH || ['C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(existsSync);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const FONTS = '<link href="https://fonts.googleapis.com/css2?family=Noto+Sans+JP:wght@500;700&family=Noto+Serif+JP:wght@500;600&family=Shippori+Mincho:wght@600;700&display=block" rel="stylesheet">';
const iconData = `data:image/png;base64,${readFileSync(join(root, 'public/icon.png')).toString('base64')}`;

const pages = {
  home: { w: 1200, h: 630, out: 'public/og/home.png', html: `<!doctype html><html lang="ja"><head><meta charset="utf-8">${FONTS}<style>
    *{margin:0;box-sizing:border-box} body{width:1200px;height:630px;overflow:hidden;font-family:"Noto Serif JP",serif;color:#332a22}
    .bg{position:absolute;inset:0;background:url("${pub('img/fv-bg.jpg')}") center 62%/cover}
    .card{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:760px;padding:54px 56px 50px;background:rgb(255 255 255 / 92%);border-radius:18px;text-align:center;box-shadow:0 18px 50px rgb(0 0 0 / 18%)}
    .card img{height:74px;margin:0 auto 30px;display:block}
    .t1{font-size:30px;font-weight:600;letter-spacing:.08em;line-height:1.6}
    .t2{margin-top:10px;font-size:23px;letter-spacing:.12em;color:#6b5b4b}
  </style></head><body><div class="bg"></div><div class="card"><img src="${pub('logo.png')}" alt="">
    <p class="t1">全米ヨガアライアンスRYT200正式認定校</p><p class="t2">アナンダヨガ (Ananda yoga) 前橋店</p></div></body></html>` },
  program: { w: 1200, h: 630, out: 'public/og/program.png', html: `<!doctype html><html lang="ja"><head><meta charset="utf-8">${FONTS}<style>
    *{margin:0;box-sizing:border-box} body{width:1200px;height:630px;overflow:hidden;font-family:"Shippori Mincho","Noto Serif JP",serif;color:#332a22;background:#fffdf9}
    .bg{position:absolute;inset:0;background:url("${pub('program/images/hero_bg.png')}") center/cover;opacity:.9}
    .person{position:absolute;right:-20px;top:-150px;height:860px}
    .copy{position:absolute;left:70px;top:70px;width:760px}
    .lead{font-family:"Noto Serif JP",serif;font-size:28px;letter-spacing:.12em}
    .alliance{margin-top:26px;font-size:44px;font-weight:700;letter-spacing:.06em}
    .ryt{display:flex;align-items:center;gap:22px;margin-top:-4px}
    .ryt strong{font-size:132px;line-height:1.05;color:#bf5e3c;font-weight:600}
    .ryt span{font-size:52px;font-weight:700;white-space:nowrap}
    .ryt img{width:120px}
    .badges{display:flex;gap:16px;margin-top:22px}
    .badges b{padding:10px 24px;border:2px solid #87936a;border-radius:10px;background:rgb(255 255 255 / 85%);font-family:"Noto Serif JP",serif;font-size:27px}
    .brand{position:absolute;left:70px;bottom:46px;height:52px}
  </style></head><body><div class="bg"></div><img class="person" src="${pub('program/images/hero_img.png')}" alt="">
    <div class="copy"><p class="lead">ヨガの本質を学び、自分らしい生き方へ</p><p class="alliance">全米ヨガアライアンス</p>
      <div class="ryt"><strong>RYT200</strong><span>取得</span><img src="${pub('program/images/RYT200.png')}" alt=""></div>
      <div class="badges"><b>群馬・前橋開催</b><b>初心者歓迎</b></div></div>
    <img class="brand" src="${pub('logo.png')}" alt=""></body></html>` },
  appleIcon: { w: 180, h: 180, out: 'public/apple-touch-icon.png', html: `<!doctype html><html><head><style>*{margin:0}body{width:180px;height:180px;background:#fff;display:grid;place-items:center}img{width:150px;height:150px}</style></head><body><img src="${iconData}"></body></html>` },
  icon: { w: 512, h: 512, out: 'public/icon.png', transparent: true, html: `<!doctype html><html><head><style>*{margin:0}body{width:512px;height:512px;background:transparent}img{width:512px;height:512px;display:block}</style></head><body><img src="${iconData}"></body></html>` },
};

const profileDir = mkdtempSync(join(tmpdir(), 'og-chrome-'));
const port = 9950 + Math.floor(Math.random() * 40);
const chrome = spawn(chromePath, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profileDir}`, '--no-first-run', '--hide-scrollbars', '--allow-file-access-from-files', 'about:blank'], { stdio: 'ignore' });
let ws; let seq = 0; const pending = new Map();
const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
try {
  for (let i = 0; i < 50 && !ws; i++) { try { const p = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === 'page'); if (p) ws = new WebSocket(p.webSocketDebuggerUrl); } catch { /* starting */ } if (!ws) await sleep(200); }
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); if (m.error) p.reject(new Error(m.error.message)); else p.resolve(m.result); } };
  await send('Page.enable');
  const work = mkdtempSync(join(tmpdir(), 'og-html-'));
  for (const [name, page] of Object.entries(pages)) {
    await send('Emulation.setDeviceMetricsOverride', { width: page.w, height: page.h, deviceScaleFactor: 1, mobile: false });
    await send('Emulation.setDefaultBackgroundColorOverride', page.transparent ? { color: { r: 0, g: 0, b: 0, a: 0 } } : {});
    const file = join(work, `${name}.html`); writeFileSync(file, page.html);
    await send('Page.navigate', { url: pathToFileURL(file).href });
    await sleep(2500); // images + web fonts
    const { result } = await send('Runtime.evaluate', { expression: 'document.fonts.ready.then(() => [...document.images].every((i) => i.complete && i.naturalWidth > 0))', awaitPromise: true, returnByValue: true });
    if (!result.value) throw new Error(`${name}: an image did not load`);
    const { data } = await send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: page.w, height: page.h, scale: 1 } });
    mkdirSync(join(root, page.out, '..'), { recursive: true });
    writeFileSync(join(root, page.out), Buffer.from(data, 'base64'));
    console.log(`${page.out}  ${page.w}x${page.h}  ${Buffer.from(data, 'base64').length} bytes`);
  }
  rmSync(work, { recursive: true, force: true });
} finally {
  try { ws?.close(); } catch { /* ignore */ }
  chrome.kill(); await sleep(300);
  try { rmSync(profileDir, { recursive: true, force: true }); } catch { /* locked */ }
}
