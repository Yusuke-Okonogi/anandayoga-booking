// Exercise the real mail route and template with in-memory auth, DB and SMTP.
// No requests or emails are sent to external services.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import { NextResponse } from 'next/server.js';
import * as securityUtils from '../lib/shared/security-utils.ts';
import * as bookingWindow from '../lib/shared/booking-window.ts';
import { personalRequestEmail } from '../lib/server/personal-request-email.ts';

const lessonId = '44444444-4444-4444-8444-444444444444';
const routeSource = ts.transpileModule(readFileSync(new URL('../app/api/send-email/route.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

async function submit(overrides = {}, { member = false, profileEmail = 'member@example.test', lessonType = 'personal', lessonStart } = {}) {
  const deliveries = [];
  const deferred = [];
  const start = lessonStart || new Date(bookingWindow.bookingWindow().start.getTime() + 86400_000).toISOString();
  const fixtures = {
    lessons: { start_time: start, type: lessonType },
    profiles: { full_name: '会員 花子', email: profileEmail },
  };
  const modules = {
    'next/server': { NextResponse, after: (callback) => deferred.push(callback) },
    '@/lib/server/security': {
      ...securityUtils,
      enforceRateLimit: () => null,
      requireUser: async () => member ? { id: 'member-id' } : null,
    },
    '@/lib/server/supabase-admin': {
      createSupabaseAdmin: () => ({
        from: (table) => {
          const query = {
            select: () => query,
            eq: () => query,
            single: async () => ({ data: fixtures[table] }),
            maybeSingle: async () => ({ data: fixtures[table] }),
          };
          return query;
        },
      }),
    },
    '@/lib/server/mailer': {
      createMailTransport: () => ({ sendMail: async (mail) => { deliveries.push(mail); } }),
      mailFrom: () => 'Ananda Yoga <sender@example.test>',
    },
    '@/lib/server/maintenance': { rejectIfMaintenance: () => null },
    '@/lib/shared/booking-window': bookingWindow,
    '@/lib/server/personal-request-email': { personalRequestEmail },
  };
  const exports = {};
  vm.runInNewContext(routeSource, {
    exports, console,
    require: (name) => {
      assert.ok(name in modules, `Unexpected dependency: ${name}`);
      return modules[name];
    },
  });
  const response = await exports.POST(new Request('http://localhost/api/send-email', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      type: 'contact', personalRequest: true, lessonId,
      userName: '生徒 太郎', userEmail: 'visitor@example.test',
      contactSubject: 'パーソナル予約希望', contactBody: '希望時間のご相談',
      personalInput: { time1: '10:00', time2: '14:00', remarks: '初めて参加します。\nよろしくお願いします。' },
      ...overrides,
    }),
  }));
  await Promise.all(deferred.map((callback) => callback()));
  return { response, deliveries, start };
}

test('member personal request sends the requested acknowledgement to the profile address and not the supplied address', async () => {
  const { response, deliveries, start } = await submit({}, { member: true });
  assert.equal(response.status, 202);
  assert.equal(deliveries.length, 2);
  assert.equal(deliveries[0].to, 'reserve@ananda-yogaschool.com');
  const mail = deliveries[1];
  assert.equal(mail.to, 'member@example.test');
  assert.equal(mail.subject, '【Ananda Yoga】パーソナル予約リクエスト受付のお知らせ');
  assert.ok(mail.text.startsWith('会員 花子様\n'));
  const date = new Date(start).toLocaleDateString('ja-JP', { timeZone: 'Asia/Tokyo', month: 'long', day: 'numeric' });
  for (const expected of [
    'お名前：会員 花子様', 'レッスン：パーソナル',
    `第一希望：${date} 10:00`, `第二希望：${date} 14:00`,
    '備考：初めて参加します。\nよろしくお願いします。',
    'ご希望の日時を確認のうえ、担当者より追ってご連絡させていただきます。',
    'なお、現時点ではご予約は確定しておりませんので、今しばらくお待ちくださいますようお願いいたします。',
    '※こちらのメールは、予約リクエストの送信に伴い自動配信されております。',
  ]) assert.ok(mail.text.includes(expected), expected);
  assert.ok(mail.html.includes('よろしくお願いします。<br>'));
});

test('visitor personal request also sends an acknowledgement; optional fields can be omitted', async () => {
  const { response, deliveries } = await submit({ personalInput: { time1: '10:00〜' } });
  assert.equal(response.status, 202);
  assert.equal(deliveries.length, 2);
  const mail = deliveries[1];
  assert.equal(mail.to, 'visitor@example.test');
  assert.ok(mail.text.startsWith('生徒 太郎様\n'));
  assert.ok(mail.text.includes('第二希望：なし\n備考：なし'));
});

test('template uses the selected lesson date in Japan time and escapes user content in HTML', () => {
  const mail = personalRequestEmail({
    userName: '<生徒&花子>', lessonStart: '2026-12-31T15:00:00Z',
    time1: '10:00', time2: null, remarks: '<img src=x onerror=alert(1)>\n2行目',
  });
  assert.ok(mail.text.includes('第一希望：1月1日 10:00'));
  assert.ok(mail.html.includes('&lt;生徒&amp;花子&gt;様'));
  assert.ok(mail.html.includes('&lt;img src=x onerror=alert(1)&gt;<br>2行目'));
  assert.equal(mail.html.includes('<img'), false);
});

test('invalid requests do not queue any mail', async () => {
  for (const [overrides, options, status] of [
    [{ personalInput: {} }, {}, 400],
    [{ personalInput: { time1: '10:00\ninvalid' } }, {}, 400],
    [{ personalInput: { time1: '10:00', time2: 'x'.repeat(101) } }, {}, 400],
    [{ userEmail: 'invalid' }, {}, 400],
    [{ lessonId: 'invalid' }, {}, 400],
    [{}, { lessonType: 'normal' }, 404],
    [{}, { lessonStart: '2000-01-01T00:00:00Z' }, 409],
    [{}, { member: true, profileEmail: null }, 409],
  ]) {
    const { response, deliveries } = await submit(overrides, options);
    assert.equal(response.status, status);
    assert.equal(deliveries.length, 0);
  }
});

test('ordinary contacts retain their existing destinations and templates', async () => {
  const visitor = await submit({ personalRequest: false });
  assert.equal(visitor.response.status, 202);
  assert.equal(visitor.deliveries.length, 1);
  assert.equal(visitor.deliveries[0].to, 'info@ananda-yogaschool.com');
  const member = await submit({ personalRequest: false }, { member: true });
  assert.equal(member.deliveries.length, 2);
  assert.equal(member.deliveries[1].subject, '【Ananda Yoga】お問い合わせを受け付けました');
});
