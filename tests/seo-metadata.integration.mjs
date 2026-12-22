// SEO / OGP metadata check against a running build (next start recommended).
//   node tests/seo-metadata.integration.mjs [baseUrl]
// Requests are sent twice where it matters: with the local Host and with
// `Host: ananda-yogaschool.com` (the official domain), to check the
// host-dependent robots.txt, X-Robots-Tag and redirects. Read-only.
import assert from 'node:assert/strict';
import http from 'node:http';

const base = new URL(process.argv[2] || 'http://127.0.0.1:3000');
if (!['127.0.0.1', 'localhost'].includes(base.hostname)) throw new Error('Refusing: not a local server');
const SITE = 'https://ananda-yogaschool.com';
const SITE_TITLE = '全米ヨガアライアンスRYT200正式認定校アナンダヨガ (Ananda yoga) 前橋店';
const HOME_DESC = 'インド政府公認の国際資格全米ヨガアライアンスRYT200を取得できます。E−RYT500リードトレーナー。インド修行でグルに師事し学んだヨーガの技法と哲学をお伝えしています。やさしいプラクティスから選べてヨガ初心者の方も安心。';
const PROGRAM_DESC = '群馬県前橋市で開催する全米ヨガアライアンスRYT200ヨガ指導者養成講座。初心者の方も基礎から学べる木曜・日曜の2コースをご用意。講座内容・受講料金・開催日程をご案内します。';

function get(path, { host, ua = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1' } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname: base.hostname, port: base.port, path, method: 'GET', headers: { 'User-Agent': ua, ...(host ? { Host: host } : {}) } }, (res) => {
      let body = ''; res.setEncoding('utf8'); res.on('data', (c) => { body += c; }); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    });
    req.on('error', reject); req.setTimeout(120000, () => req.destroy(new Error('timeout'))); req.end();
  });
}
const decode = (s) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
function parseHead(html) {
  const headEnd = html.indexOf('</head>');
  const head = html.slice(0, headEnd);
  const all = (re, src = html) => [...src.matchAll(re)].map((m) => decode(m[1]));
  return {
    titlesHead: all(/<title>([^<]*)<\/title>/g, head), titlesAll: all(/<title>([^<]*)<\/title>/g),
    meta: (key) => all(new RegExp(`<meta (?:name|property)="${key}" content="([^"]*)"`, 'g')),
    metaInBody: (key) => all(new RegExp(`<meta (?:name|property)="${key}" content="([^"]*)"`, 'g'), html.slice(headEnd)),
    links: (rel) => all(new RegExp(`<link rel="${rel}" href="([^"]*)"`, 'g')),
    jsonld: [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1])),
    text: decode(html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' '),
  };
}

const results = [];
async function check(name, fn) { try { await fn(); results.push({ name, ok: true }); } catch (e) { results.push({ name, ok: false, error: e.message }); } }
const one = (arr, label) => { assert.equal(arr.length, 1, `${label}: expected exactly one, got ${arr.length} ${JSON.stringify(arr).slice(0, 160)}`); return arr[0]; };

const publicPages = [
  { path: '/', title: SITE_TITLE, desc: HOME_DESC, canonical: SITE, image: `${SITE}/og/home.png` },
  { path: '/program', title: `養成講座 | ${SITE_TITLE}`, desc: PROGRAM_DESC, canonical: `${SITE}/program`, image: `${SITE}/og/program.png` },
  { path: '/booking', title: `レッスン予約 | ${SITE_TITLE}`, canonical: `${SITE}/booking`, image: `${SITE}/og/home.png` },
  { path: '/privacy', title: `プライバシーポリシー | ${SITE_TITLE}`, canonical: `${SITE}/privacy`, image: `${SITE}/og/home.png` },
  { path: '/terms', title: `利用規約 | ${SITE_TITLE}`, canonical: `${SITE}/terms`, image: `${SITE}/og/home.png` },
  { path: '/tokushoho', title: `特定商取引法に基づく表記 | ${SITE_TITLE}`, canonical: `${SITE}/tokushoho`, image: `${SITE}/og/home.png` },
];
const privatePages = [['/login', 'ログイン'], ['/mypage', 'マイページ'], ['/admin', '管理画面'], ['/admin/checkin', '管理画面'], ['/auth/update-password', 'パスワード再設定'], ['/visitor/cancel', 'ご予約のキャンセル']];

for (const p of publicPages) {
  await check(`${p.path}: one title/description/canonical/OGP/Twitter set, all in <head>, official URLs`, async () => {
    const r = await get(p.path, { host: 'ananda-yogaschool.com' });
    assert.equal(r.status, 200);
    const h = parseHead(r.body);
    assert.equal(one(h.titlesAll, 'title'), p.title); assert.equal(h.titlesHead.length, 1, 'title must be in <head>');
    const desc = one(h.meta('description'), 'description'); if (p.desc) assert.equal(desc, p.desc);
    assert.deepEqual(h.metaInBody('description'), [], 'description streamed into <body>');
    assert.equal(one(h.meta('keywords'), 'keywords'), '前橋,群馬,ヨガ,YOGA');
    assert.equal(one(h.links('canonical'), 'canonical'), p.canonical);
    assert.equal(one(h.meta('og:url'), 'og:url'), p.canonical);
    assert.equal(one(h.meta('og:title'), 'og:title'), p.title);
    assert.equal(one(h.meta('og:description'), 'og:description'), desc);
    assert.equal(one(h.meta('og:type'), 'og:type'), 'website');
    assert.equal(one(h.meta('og:site_name'), 'og:site_name'), 'アナンダヨガ (Ananda yoga) 前橋店');
    assert.equal(one(h.meta('og:locale'), 'og:locale'), 'ja_JP');
    assert.equal(one(h.meta('og:image'), 'og:image'), p.image);
    assert.equal(one(h.meta('og:image:width'), 'og:image:width'), '1200'); assert.equal(one(h.meta('og:image:height'), 'og:image:height'), '630');
    assert.equal(one(h.meta('twitter:card'), 'twitter:card'), 'summary_large_image');
    assert.equal(one(h.meta('twitter:image'), 'twitter:image'), p.image);
    assert.deepEqual(h.meta('robots'), [], 'public page must not carry robots noindex');
    assert.equal(r.headers['x-robots-tag'], undefined, 'official host must not get X-Robots-Tag');
  });
}

await check('icons: favicon.ico, icon.png (512) and apple-touch-icon (180, PNG) are linked and served', async () => {
  const h = parseHead((await get('/', { host: 'ananda-yogaschool.com' })).body);
  const icons = h.links('icon'); const apple = one(h.links('apple-touch-icon'), 'apple-touch-icon');
  assert.ok(icons.some((u) => u.startsWith('/favicon.ico')), `favicon link: ${icons}`);
  for (const u of [...icons, apple]) {
    const r = await get(u);
    assert.equal(r.status, 200, `${u} -> ${r.status}`);
  }
  assert.match((await get(apple)).headers['content-type'], /image\/png/);
});

for (const [path, title] of privatePages) {
  await check(`${path}: noindex,nofollow, own title, no canonical`, async () => {
    const r = await get(path, { host: 'ananda-yogaschool.com' });
    assert.equal(r.status, 200, `status ${r.status}`);
    const h = parseHead(r.body);
    assert.equal(one(h.titlesAll, 'title'), `${title} | ${SITE_TITLE}`);
    const robots = one(h.meta('robots'), 'robots'); assert.match(robots, /noindex/); assert.match(robots, /nofollow/);
    assert.deepEqual(h.links('canonical'), [], 'no canonical on private pages');
  });
}

await check('JSON-LD on the top page matches the access section / footer of the page', async () => {
  const h = parseHead((await get('/', { host: 'ananda-yogaschool.com' })).body);
  const ld = one(h.jsonld, 'json-ld');
  const biz = ld['@graph'].find((n) => n['@type'] === 'LocalBusiness');
  assert.ok(biz, 'LocalBusiness');
  assert.ok(h.text.includes(`〒${biz.address.postalCode}`), 'postal code shown on page');
  assert.ok(h.text.includes(`${biz.address.addressRegion}${biz.address.addressLocality}${biz.address.streetAddress}`), 'street address shown on page');
  assert.ok(h.text.includes(biz.email), 'e-mail shown on page');
  assert.equal(biz.url, `${SITE}/`);
});

await check('JSON-LD on /program matches the course, schedule and fee printed on the page', async () => {
  const h = parseHead((await get('/program', { host: 'ananda-yogaschool.com' })).body);
  const c = one(h.jsonld, 'json-ld');
  assert.equal(c['@type'], 'Course');
  assert.ok(h.text.includes('全米ヨガアライアンス') && h.text.includes('RYT200'));
  assert.ok(h.text.includes(c.description), 'description is the FAQ answer printed on the page');
  assert.ok(new RegExp(`税込\\s*[￥¥]${c.offers.price.toLocaleString('en-US')}`).test(h.text), 'tax-included fee printed');
  const fmt = (d) => { const [y, m, dd] = d.split('-').map(Number); return `${y}年${m}月${dd}日`; };
  for (const inst of c.hasCourseInstance) {
    assert.ok(h.text.includes(inst.name), `course name ${inst.name}`);
    assert.ok(h.text.includes(fmt(inst.startDate)) && h.text.includes(fmt(inst.endDate)), `dates of ${inst.name}`);
    assert.ok(h.text.includes(inst.description), `time of ${inst.name}`);
  }
});

await check('robots.txt: official host allows crawling + sitemap; any other host disallows everything', async () => {
  const off = await get('/robots.txt', { host: 'ananda-yogaschool.com' });
  assert.equal(off.status, 200); assert.match(off.body, /^User-agent: \*\nAllow: \/\nDisallow: \/api\//); assert.match(off.body, /Sitemap: https:\/\/ananda-yogaschool\.com\/sitemap\.xml/);
  for (const host of [undefined, 'anandayoga-booking-2025.vercel.app', 'anandayoga-booking-2025-git-release-x.vercel.app']) {
    const r = await get('/robots.txt', { host });
    assert.match(r.body, /User-agent: \*\nDisallow: \/\n/, `host ${host ?? 'local'}`);
  }
});

await check('sitemap.xml lists exactly the public pages on the official domain', async () => {
  const r = await get('/sitemap.xml');
  assert.equal(r.status, 200); assert.match(r.headers['content-type'], /xml/);
  const locs = [...r.body.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.deepEqual(locs, [`${SITE}/`, `${SITE}/program`, `${SITE}/booking`, `${SITE}/terms`, `${SITE}/privacy`, `${SITE}/tokushoho`]);
});

await check('X-Robots-Tag noindex on every non-official host (pages, images, robots), never on the official host', async () => {
  for (const path of ['/', '/program', '/og/home.png', '/program/images/hero_img.png']) {
    assert.equal((await get(path)).headers['x-robots-tag'], 'noindex, nofollow', `local ${path}`);
    assert.equal((await get(path, { host: 'anandayoga-booking-2025.vercel.app' })).headers['x-robots-tag'], 'noindex, nofollow', `vercel ${path}`);
    assert.equal((await get(path, { host: 'ananda-yogaschool.com' })).headers['x-robots-tag'], undefined, `official ${path}`);
  }
});

await check('temporary Vercel host advertises locally served OGP images while canonical stays official', async () => {
  const host = 'anandayoga-booking-2025.vercel.app';
  for (const [path, image] of [['/', '/og/home.png'], ['/program', '/og/program.png']]) {
    const r = await get(path, { host });
    const h = parseHead(r.body);
    assert.equal(one(h.meta('og:image'), 'og:image'), `https://${host}${image}`);
    assert.equal(one(h.meta('twitter:image'), 'twitter:image'), `https://${host}${image}`);
    assert.ok(one(h.links('canonical'), 'canonical').startsWith(SITE));
    assert.equal((await get(image, { host })).status, 200);
  }
});

await check('old URLs redirect permanently in one hop (www, /index.php, /program/, /cms/*)', async () => {
  const cases = [
    ['/program/', '/program'], ['/index.php', '/'], ['/cms/reserve/', '/booking'], ['/cms/reserve', '/booking'], ['/cms/booking-form/', '/booking'],
    ['/cms/privacy/', '/privacy'], ['/cms/teachers_training/', '/program'], [`/cms/${encodeURIComponent('養成講座')}/`, '/program'],
    [`/cms/category/${encodeURIComponent('養成講座')}/`, '/program'], ['/cms/trial/', '/#trial'], ['/cms/price/', '/#price'], ['/cms/access/', '/#access'],
    ['/cms/instructor/', '/#instructor'], ['/cms/lesson/', '/#class'],
  ];
  for (const [from, to] of cases) {
    const r = await get(from, { host: 'ananda-yogaschool.com' });
    assert.ok([301, 308].includes(r.status), `${from}: status ${r.status}`);
    const loc = new URL(r.headers.location, SITE);
    assert.equal(`${loc.pathname}${loc.hash}`, to, `${from} -> ${r.headers.location}`);
  }
  const www = await get('/program', { host: 'www.ananda-yogaschool.com' });
  assert.ok([301, 308].includes(www.status)); assert.equal(www.headers.location, `${SITE}/program`);
});

await check('unmapped legacy CMS articles, categories and the CMS root redirect home', async () => {
  for (const path of [`/cms/article/${encodeURIComponent('1100-陰ヨガ')}`, '/cms/category/blog', '/cms', '/cms/', '/cms/old-post/', '/cms/wp-content/uploads/missing.jpg']) {
    const r = await get(path, { host: 'ananda-yogaschool.com' });
    assert.equal(r.status, 308, `${path}: ${r.status}`);
    assert.equal(new URL(r.headers.location, SITE).pathname, '/');
  }
});

await check('share images are served as 1200x630 PNG', async () => {
  for (const p of ['/og/home.png', '/og/program.png']) {
    const r = await new Promise((resolve, reject) => http.get({ hostname: base.hostname, port: base.port, path: p }, (res) => { const chunks = []; res.on('data', (c) => chunks.push(c)); res.on('end', () => resolve({ status: res.statusCode, type: res.headers['content-type'], buf: Buffer.concat(chunks) })); }).on('error', reject));
    assert.equal(r.status, 200); assert.match(r.type, /image\/png/);
    assert.equal(r.buf.readUInt32BE(16), 1200); assert.equal(r.buf.readUInt32BE(20), 630);
  }
});

await check('unknown pages and missing news articles redirect home', async () => {
  for (const path of ['/this-page-does-not-exist', '/old/nested/page']) {
    const r = await get(path, { host: 'ananda-yogaschool.com' });
    assert.equal(r.status, 307, `${path}: ${r.status}`);
    assert.equal(new URL(r.headers.location, SITE).pathname, '/');
  }
  const missingNews = await get('/news/missing-renewal-test-article', { host: 'ananda-yogaschool.com' });
  if (missingNews.status === 307) {
    assert.equal(new URL(missingNews.headers.location, SITE).pathname, '/');
  } else {
    // Next.js uses a refresh redirect after a dynamic page has started streaming.
    assert.equal(missingNews.status, 200);
    assert.match(missingNews.body, /<meta[^>]+http-equiv="refresh"[^>]+content="\d+;url=\/"/);
  }
  assert.equal((await get('/', { host: 'ananda-yogaschool.com' })).status, 200, 'home must not redirect in a loop');
});

for (const r of results) console.log(`${r.ok ? 'ok  ' : 'FAIL'} ${r.name}${r.ok ? '' : ` -> ${r.error}`}`);
const failed = results.filter((r) => !r.ok);
console.log(JSON.stringify({ passed: results.length - failed.length, failed: failed.length }));
process.exit(failed.length ? 1 : 0);
