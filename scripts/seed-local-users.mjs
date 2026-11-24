// Seeds dev admin / dev member / dummy members, tickets and reservations into
// the LOCAL Supabase stack through the Auth Admin API. Idempotent: users are
// matched by email, tickets by (user, name), reservations by (user, lesson).
//
// Usage: node --env-file=.env.local scripts/seed-local-users.mjs
// Refuses to run unless the Supabase URL is a loopback address.
// Never prints passwords or keys.
import { createClient } from '@supabase/supabase-js';
import { randomBytes } from 'node:crypto';

const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const host = url ? new URL(url).hostname : '';
if (!['127.0.0.1', 'localhost', '::1'].includes(host)) {
  console.error('Refusing: Supabase URL is not local.');
  process.exit(1);
}
if (!serviceKey || !process.env.DEV_ADMIN_PASSWORD || !process.env.DEV_MEMBER_PASSWORD) {
  console.error('Missing SUPABASE_SERVICE_ROLE_KEY or DEV_*_PASSWORD in .env.local');
  process.exit(1);
}

const db = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });

const PLAN = {
  four: 'a0000000-0000-4000-8000-000000000001',
  eight: 'a0000000-0000-4000-8000-000000000002',
  unlimited: 'a0000000-0000-4000-8000-000000000003',
  ticket: 'a0000000-0000-4000-8000-000000000004',
};

const users = [
  { key: 'admin', email: process.env.DEV_ADMIN_EMAIL || 'dev-admin@example.test', password: process.env.DEV_ADMIN_PASSWORD, profile: { full_name: '開発 管理者', role: 'admin', training_status: '受講済', tags: ['スタッフ'] } },
  { key: 'member', email: process.env.DEV_MEMBER_EMAIL || 'dev-member@example.test', password: process.env.DEV_MEMBER_PASSWORD, profile: { full_name: '開発 会員', role: 'member', plan_id: PLAN.four, phone: '090-0000-0000', training_status: '未受講', tags: [] } },
  ...[
    ['青木 さくら', 'あおき さくら', PLAN.four, '未受講', []],
    ['石田 はると', 'いしだ はると', PLAN.eight, '受講中', ['養成講座']],
    ['上野 みお', 'うえの みお', PLAN.unlimited, '受講済', ['養成講座']],
    ['遠藤 そうた', 'えんどう そうた', PLAN.ticket, '未受講', []],
    ['大川 ゆい', 'おおかわ ゆい', PLAN.four, '未受講', ['ビジター']],
    ['加藤 れん', 'かとう れん', PLAN.eight, '未受講', []],
    ['木村 ひな', 'きむら ひな', PLAN.unlimited, '受講中', ['養成講座']],
    ['工藤 あおい', 'くどう あおい', PLAN.ticket, '未受講', []],
    ['小林 いつき', 'こばやし いつき', null, '未受講', ['ゲスト']],
    ['佐藤 こはる', 'さとう こはる', PLAN.four, '未受講', []],
  ].map(([full_name, full_name_kana, plan_id, training_status, tags], i) => ({
    key: `dummy${i + 1}`,
    email: `dummy-member-${String(i + 1).padStart(2, '0')}@example.test`,
    password: randomBytes(24).toString('base64url'), // not stored; dummies cannot log in
    profile: { full_name, full_name_kana, plan_id, training_status, tags, role: 'member', phone: `080-0000-${String(1000 + i)}` },
    adminNote: '開発用ダミー会員',
  })),
];

async function findUserByEmail(email) {
  for (let page = 1; ; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    const hit = data.users.find((u) => u.email?.toLowerCase() === email.toLowerCase());
    if (hit) return hit;
    if (data.users.length < 200) return null;
  }
}

const ids = {};
let createdUsers = 0;
for (const u of users) {
  let authUser = await findUserByEmail(u.email);
  const isLoginUser = u.key === 'admin' || u.key === 'member';
  if (!authUser) {
    const { data, error } = await db.auth.admin.createUser({
      email: u.email, password: u.password, email_confirm: true, user_metadata: { full_name: u.profile.full_name },
    });
    if (error) throw error;
    authUser = data.user;
    createdUsers++;
  } else if (isLoginUser) {
    // keep the login password in sync with .env.local
    const { error } = await db.auth.admin.updateUserById(authUser.id, { password: u.password });
    if (error) throw error;
  }
  ids[u.key] = authUser.id;
  // handle_new_user() creates the row; upsert keeps this robust if it does not.
  const { error } = await db.from('profiles').upsert({ id: authUser.id, email: u.email, ...u.profile }, { onConflict: 'id' });
  if (error) throw error;
  // Phase 1: staff notes are admin-only (member_admin_notes), never on profiles.
  if (u.adminNote) {
    const { error: noteError } = await db.from('member_admin_notes').upsert({ member_id: authUser.id, notes: u.adminNote }, { onConflict: 'member_id' });
    if (noteError) throw noteError;
  }
}

// Tickets -------------------------------------------------------------------
const in90 = new Date(Date.now() + 90 * 864e5).toISOString();
const tickets = [
  ['member', '5回回数券', 3, in90],
  ['dummy4', '10回回数券', 7, in90],
  ['dummy8', '5回回数券', 1, in90],
  ['dummy8', '体験チケット', 1, null],
  ['dummy2', '養成講座 振替チケット', 2, in90],
];
let createdTickets = 0;
for (const [who, ticket_name, remaining_count, expires_at] of tickets) {
  const { data: existing, error } = await db.from('user_tickets').select('id').eq('user_id', ids[who]).eq('ticket_name', ticket_name).maybeSingle();
  if (error) throw error;
  if (!existing) {
    const { error: insertError } = await db.from('user_tickets').insert({ user_id: ids[who], ticket_name, remaining_count, expires_at, is_active: true });
    if (insertError) throw insertError;
    createdTickets++;
  }
}

// Reservations --------------------------------------------------------------
const { data: lessons, error: lessonError } = await db.from('lessons').select('id, google_calendar_event_id').like('google_calendar_event_id', 'local-seed-%');
if (lessonError) throw lessonError;
const lessonId = Object.fromEntries(lessons.map((l) => [l.google_calendar_event_id, l.id]));
const reservations = [
  ['member', 'local-seed-01'], ['member', 'local-seed-03'], ['member', 'local-seed-07'],
  ['dummy1', 'local-seed-01'], ['dummy2', 'local-seed-01'], ['dummy3', 'local-seed-01'],
  ['dummy4', 'local-seed-02'], ['dummy5', 'local-seed-02'],
  ['dummy1', 'local-seed-04'], ['dummy2', 'local-seed-04'], ['dummy6', 'local-seed-04'], ['dummy7', 'local-seed-04'], // 4/4 = full
  ['dummy3', 'local-seed-05'], ['dummy6', 'local-seed-05'],
  ['dummy7', 'local-seed-06'], ['dummy8', 'local-seed-08'], ['dummy9', 'local-seed-08'],
  ['dummy10', 'local-seed-09'], ['dummy5', 'local-seed-11'], ['dummy4', 'local-seed-12'],
  ['dummy9', 'local-seed-13'],
];
// Phase 1: reservations can only be created through the RPCs, so the seed
// signs in as the dev admin. p_override lets seed data exist for lessons that
// already passed the 1-hour deadline today; the audit log records an override
// only when a rule was actually bypassed.
const adminClient = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { autoRefreshToken: false, persistSession: false } });
{
  const { error } = await adminClient.auth.signInWithPassword({ email: users[0].email, password: users[0].password });
  if (error) throw new Error('dev admin sign-in failed');
}
let createdReservations = 0;
for (const [who, event] of reservations) {
  const lesson_id = lessonId[event];
  if (!lesson_id) throw new Error(`lesson ${event} missing; run supabase db reset or seed.sql first`);
  const { data: existing, error } = await db.from('reservations').select('id').eq('user_id', ids[who]).eq('lesson_id', lesson_id).neq('status', 'cancelled').maybeSingle();
  if (error) throw error;
  if (!existing) {
    const { error: rpcError } = await adminClient.rpc('admin_reserve_lesson', { p_lesson_id: lesson_id, p_user_id: ids[who], p_override: true });
    if (rpcError) throw new Error(`admin_reserve_lesson failed: ${rpcError.message}`);
    createdReservations++;
  }
}
await adminClient.auth.signOut();

console.log(JSON.stringify({
  users: users.length, createdUsers,
  tickets: tickets.length, createdTickets,
  reservations: reservations.length, createdReservations,
}));
