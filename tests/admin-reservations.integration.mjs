// Exercise the real route/security code against an in-memory legacy database.
// No production records or external services are touched.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { createHash } from 'node:crypto';
import ts from 'typescript';
import { NextResponse } from 'next/server.js';
import * as utils from '../lib/shared/security-utils.ts';
import * as errors from '../lib/shared/reservation-errors.ts';

const lessonId = '44444444-4444-4444-8444-444444444444';
const userId = '55555555-5555-4555-8555-555555555555';
const reservationId = '66666666-6666-4666-8666-666666666666';
const future = new Date(Date.now() + 86400_000).toISOString();
const source = (file) => ts.transpileModule(readFileSync(new URL(file, import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const routeSource = source('../app/api/admin/reservations/route.ts');
const securitySource = source('../lib/server/security.ts');

function harness({ role = 'admin', rpcError = { code: 'PGRST202' }, status = 'confirmed', type = 'normal', capacity = 5, start = future, reservations = [], ticket = null, maintenance = false, dbError = null } = {}) {
  const writes = [], logs = [], rpcCalls = [];
  const lesson = { id: lessonId, type, capacity, start_time: start };
  const rows = {
    lessons: [lesson], profiles: [{ id: userId, role }],
    reservations: reservations.map((r) => ({ status, used_ticket_id: ticket, user_id: userId, lesson_id: lessonId, ...r })),
  };
  const db = {
    auth: { getUser: async (token) => ({ data: { user: token === 'valid-token' ? { id: userId } : null } }) },
    from(table) {
      let operation = 'select', values, fields = '', filters = [];
      const query = {
        select(s) { fields = s; return query; },
        eq(k, v) { filters.push((row) => row[k] === v); return query; },
        is(k, v) { filters.push((row) => row[k] === v); return query; },
        insert(v) { operation = 'insert'; values = v; return query; },
        update(v) { operation = 'update'; values = v; return query; },
        async maybeSingle() { return execute(); },
        async single() { return execute(); },
      };
      function execute() {
        if (dbError && table !== 'profiles') return { error: dbError };
        let selected = rows[table].filter((row) => filters.every((f) => f(row)));
        if (operation === 'insert') {
          if (rows[table].some((r) => r.id === values.id)) return { error: { code: '23505' } };
          selected = [{ ...values }]; rows[table].push(...selected);
        }
        if (operation === 'update') selected.forEach((row) => Object.assign(row, values));
        if (operation !== 'select') writes.push({ table, operation, values });
        let data = selected[0] ? { ...selected[0] } : null;
        if (data && table === 'lessons' && fields.includes('reservations')) data.reservations = rows.reservations.filter((r) => r.lesson_id === lessonId).map((r) => ({ ...r }));
        if (data && table === 'reservations' && fields.includes('lessons')) data.lessons = { start_time: start };
        return { data, error: null };
      }
      return query;
    },
  };
  const modules = {
    'server-only': {}, 'next/server': { NextResponse }, 'node:crypto': { createHash },
    './supabase-admin': { createSupabaseAdmin: () => db },
    '@/lib/shared/security-utils': utils,
    '@/lib/shared/reservation-errors': errors,
    '@/lib/server/maintenance': { rejectIfMaintenance: () => maintenance ? NextResponse.json({}, { status: 503 }) : null },
    '@supabase/supabase-js': { createClient: (_url, _key, options) => ({ rpc: async (...args) => { rpcCalls.push({ args, options }); return { error: rpcError }; } }) },
  };
  const load = (code) => {
    const exports = {};
    vm.runInNewContext(code, {
      exports, Date, Number, process: { env: { NEXT_PUBLIC_SUPABASE_URL: 'http://localhost', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'public-test-key' } },
      console: { info: (...args) => logs.push(args), error: () => {} },
      require: (name) => { assert.ok(name in modules, name); return modules[name]; },
    });
    return exports;
  };
  modules['@/lib/server/security'] = load(securitySource);
  const route = load(routeSource);
  const submit = async (body, token = 'valid-token') => {
    const response = await route.POST(new Request('http://localhost/api/admin/reservations', {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    }));
    return { status: response.status, body: await response.json() };
  };
  return { submit, writes, logs, rpcCalls, rows };
}
const reserve = { action: 'reserve', lessonId, userId, override: false };
const cancel = { action: 'cancel', reservationId, override: false };

test('anonymous, invalid token and members cannot make admin adjustments', async () => {
  for (const [role, token, expected] of [['admin', null, 401], ['admin', 'bad-token', 401], ['member', 'valid-token', 403]]) {
    for (const body of [reserve, cancel, { action: 'attendance', reservationId, attended: true }, { action: 'deleteLesson', lessonId }]) {
      const h = harness({ role });
      assert.equal((await h.submit(body, token)).status, expected);
      assert.equal(h.writes.length, 0); assert.equal(h.rpcCalls.length, 0);
    }
  }
});
test('maintenance and invalid input fail before mutations', async () => {
  assert.equal((await harness({ maintenance: true }).submit(reserve)).status, 503);
  for (const body of [{ ...reserve, override: 'true' }, { ...reserve, userId: 'bad' }, { action: 'attendance', reservationId }, { action: 'unknown' }]) {
    const h = harness(); assert.equal((await h.submit(body)).status, 400); assert.equal(h.writes.length, 0);
  }
});
test('installed RPC retains caller identity; only missing RPC allows fallback', async () => {
  const h = harness({ rpcError: null });
  assert.equal((await h.submit(reserve)).status, 200); assert.equal(h.writes.length, 0);
  assert.equal(h.rpcCalls[0].options.global.headers.Authorization, 'Bearer valid-token');
  for (const rpcError of [{ code: '42501' }, { code: 'P0001', message: 'LESSON_FULL' }, { code: 'XX000' }]) {
    const h = harness({ rpcError });
    assert.notEqual((await h.submit(reserve)).status, 200); assert.equal(h.writes.length, 0);
  }
});
test('legacy add, duplicate rejection, cancel and rebook preserve history', async () => {
  const h = harness();
  assert.equal((await h.submit(reserve)).status, 200);
  const firstId = h.rows.reservations[0].id;
  assert.ok(utils.isUuid(firstId));
  assert.equal((await h.submit({ ...reserve, override: true })).body.code, 'ALREADY_RESERVED');
  assert.equal((await h.submit({ ...cancel, reservationId: firstId })).status, 200);
  assert.equal(h.rows.reservations[0].status, 'cancelled');
  assert.equal((await h.submit(reserve)).status, 200);
  assert.equal(h.rows.reservations.length, 2);
  assert.notEqual(h.rows.reservations[1].id, firstId);
  assert.equal(h.logs.length, 3);
});
test('concurrent admin submissions for the same member have one winner', async () => {
  const h = harness();
  const responses = await Promise.all([h.submit(reserve), h.submit(reserve)]);
  assert.deepEqual(responses.map((r) => r.status).sort(), [200, 409]);
  assert.equal(h.rows.reservations.length, 1);
});
test('capacity and deadline require explicit override', async () => {
  for (const [options, code] of [[{ capacity: 0 }, 'LESSON_FULL'], [{ start: '2000-01-01T00:00:00Z' }, 'DEADLINE_PASSED']]) {
    const h = harness(options);
    assert.equal((await h.submit(reserve)).body.code, code); assert.equal(h.writes.length, 0);
    assert.equal((await h.submit({ ...reserve, override: true })).status, 200);
  }
});
test('cancelled/training lessons reject even overrides before RPC', async () => {
  for (const type of ['cancelled', 'training']) {
    const h = harness({ type, rpcError: null });
    assert.equal((await h.submit({ ...reserve, override: true })).body.code, 'NOT_RESERVABLE');
    assert.equal(h.rpcCalls.length, 0); assert.equal(h.writes.length, 0);
  }
});
test('late and attended cancellations require confirmation; ticket usage fails closed', async () => {
  for (const [options, code] of [[{ start: '2000-01-01T00:00:00Z' }, 'CANCEL_DEADLINE_PASSED'], [{ status: 'attended' }, 'ALREADY_ATTENDED']]) {
    const h = harness({ ...options, reservations: [{ id: reservationId }] });
    assert.equal((await h.submit(cancel)).body.code, code);
    assert.equal((await h.submit({ ...cancel, override: true })).status, 200);
  }
  const h = harness({ ticket: 'ticket-id', reservations: [{ id: reservationId }] });
  assert.equal((await h.submit({ ...cancel, override: true })).status, 409); assert.equal(h.writes.length, 0);
});
test('attendance toggles without consuming tickets; cancelled rows cannot be checked in', async () => {
  const h = harness({ reservations: [{ id: reservationId }] });
  assert.equal((await h.submit({ action: 'attendance', reservationId, attended: true })).status, 200);
  assert.equal(h.rows.reservations[0].status, 'attended');
  assert.equal((await h.submit({ action: 'attendance', reservationId, attended: false })).status, 200);
  assert.equal(h.rows.reservations[0].status, 'confirmed');
  await h.submit(cancel);
  assert.equal((await h.submit({ action: 'attendance', reservationId, attended: true })).body.code, 'RESERVATION_CANCELLED');
});
test('lesson deletion refuses active bookings and keeps cancelled history', async () => {
  const h = harness({ reservations: [{ id: reservationId }] });
  assert.equal((await h.submit({ action: 'deleteLesson', lessonId })).body.code, 'LESSON_HAS_RESERVATIONS');
  await h.submit(cancel);
  assert.equal((await h.submit({ action: 'deleteLesson', lessonId })).status, 200);
  assert.equal(h.rows.lessons[0].type, 'cancelled'); assert.equal(h.rows.reservations.length, 1);
});
test('database failures do not report success or write audit success', async () => {
  const h = harness({ dbError: { code: 'XX000' } });
  assert.equal((await h.submit(reserve)).status, 502); assert.equal(h.logs.length, 0); assert.equal(h.writes.length, 0);
});
