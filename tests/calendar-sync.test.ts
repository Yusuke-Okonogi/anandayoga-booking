import assert from 'node:assert/strict';
import test from 'node:test';
import { MANAGED_BLOCK_BEGIN as B, MANAGED_BLOCK_END as E, publicDescription } from '../lib/shared/calendar-description.ts';
import { classifyEvents, parseLesson, suspectedIdChange, type CalendarEvent, type StoredLesson } from '../lib/shared/calendar-sync.ts';

const ev = (id: string, summary: string, start: string, extra: Partial<CalendarEvent> = {}): CalendarEvent => ({
  id, status: 'confirmed', summary, start: { dateTime: start }, end: { dateTime: start.replace('T10', 'T11') }, ...extra,
});

test('public description: ordinary text is returned unchanged', () => {
  for (const text of ['', 'やさしいクラスです\n持ち物: マット ', '<b>太字</b><br>Ananda booking', 'https://anandayoga-booking-2025.vercel.app/booking']) {
    assert.equal(publicDescription(text), text);
  }
  assert.equal(publicDescription(null), '');
});

test('public description: the managed block is removed, the surrounding text kept', () => {
  assert.equal(publicDescription(`紹介文\n\n${B}\n予約2名: 山田花子\n${E}`), '紹介文');
  assert.equal(publicDescription(`紹介文<br>${B}<br>山田花子<br>${E}<br>追記`), '紹介文<br><br>追記');
  assert.equal(publicDescription(`${B}山田${E}A${B}佐藤${E}`), 'A');
});

test('public description: damaged markers fail closed', () => {
  const secret = '山田花子';
  for (const text of [
    `紹介\n${B}\n${secret}`, `${secret}\n${E}\n紹介`, `${E}${secret}${B}`, `${B}${B}${secret}${E}`,
    `紹介 [[ANANDA-<b>ROSTER</b>-BLOCK-BEGIN]] ${secret} ${E}`, `${B.toLowerCase()} ${secret} ${E.toLowerCase()}`,
    `［［ＡＮＡＮＤＡ－ＲＯＳＴＥＲ－ＢＬＯＣＫ－ＢＥＧＩＮ］］ ${secret}`, `[[ANANDA ROSTER BLOCK BEGIN ${secret}`,
  ]) assert.equal(publicDescription(text).includes(secret), false, text);
  assert.equal(publicDescription(`紹介\n${B}\n${secret}`), '紹介');
});

test('parseLesson keeps the existing title rules and strips private text', () => {
  const full = parseLesson(ev('a', '［★1］［講師］［8］朝ヨガ', '2026-12-01T10:00:00+09:00', { description: `紹介${B}山田${E}` }))!;
  assert.deepEqual([full.difficulty_level, full.instructor_name, full.capacity, full.title, full.type, full.description],
    ['オールレベルのやさしいクラス', '講師', 8, '朝ヨガ', 'normal', '紹介']);
  assert.equal(parseLesson(ev('a', '[★2][講師]朝ヨガ', '2026-12-01T10:00:00+09:00'))!.capacity, 5);
  assert.equal(parseLesson(ev('a', '[講師]RYT200養成講座', '2026-12-01T10:00:00+09:00'))!.type, 'training');
  const personal = parseLesson({ id: 'p', summary: '[講師]パーソナル', start: { date: '2026-12-01' }, end: { date: '2026-12-02' } })!;
  assert.deepEqual([personal.type, personal.capacity, personal.start_time], ['personal', 1, '2026-12-01T00:00:00']);
  assert.equal(parseLesson({ id: 'x', summary: 'x' }), null);
});

test('classifyEvents: an irregular answer is flagged', () => {
  const ok = ev('a', '[講師]朝ヨガ', '2026-12-01T10:00:00+09:00');
  assert.deepEqual(classifyEvents([ok, { id: 'd', status: 'cancelled' }]).anomalies, []);
  assert.equal(classifyEvents([{ id: 'd', status: 'cancelled' }]).anomalies.length, 1, 'no active event at all');
  assert.equal(classifyEvents([ok, { id: 'a', status: 'cancelled' }]).anomalies.length, 1, 'same id twice');
  assert.equal(classifyEvents([ok, { status: 'cancelled' }]).anomalies.length, 1, 'no id');
  assert.equal(classifyEvents([ok, { ...ok, id: 'b', status: undefined }]).anomalies.length, 1, 'no status');
  assert.equal(classifyEvents([ok, { id: 'b', status: 'confirmed' }]).anomalies.length, 1, 'no date');
});

test('suspectedIdChange', () => {
  const stored: StoredLesson = {
    id: '1', google_calendar_event_id: 'old', title: '朝ヨガ', type: 'normal', created_at: '2026-11-01T00:00:00Z',
    start_time: '2026-12-01T01:00:00Z', end_time: '2026-12-01T02:00:00Z',
  };
  const deleted: CalendarEvent = { id: 'old', status: 'cancelled', updated: '2026-11-20T00:00:00Z', recurringEventId: 'series' };
  const run = (event: CalendarEvent, createdAt: string | null, d = deleted) => {
    const lesson = parseLesson(event)!;
    const known = new Map<string, StoredLesson>();
    if (createdAt) known.set(event.id as string, { ...stored, id: '2', google_calendar_event_id: event.id as string, created_at: createdAt });
    return suspectedIdChange(d, stored, [{ event, lesson }], known);
  };
  const sameDay = ev('new', '[講師]朝ヨガ', '2026-12-01T10:00:00+09:00');
  assert.equal(run(sameDay, '2026-11-21T00:00:00Z'), true, 're-created after the deletion');
  assert.equal(run(sameDay, null), true, 'not stored yet');
  assert.equal(run(sameDay, '2026-11-01T00:00:00Z'), false, 'a second class that already existed');
  assert.equal(run(sameDay, '2026-11-01T00:00:00Z', { ...deleted, updated: undefined }), true, 'unknown deletion time');
  assert.equal(run(ev('new', '[講師]夜ヨガ', '2026-12-01T10:00:00+09:00'), '2026-11-21T00:00:00Z'), false, 'another class');
  assert.equal(run(ev('new', '[講師]朝ヨガ', '2026-12-08T10:00:00+09:00'), '2026-11-21T00:00:00Z'), false, 'next week');
  assert.equal(run(ev('new', '[講師]改名', '2026-12-03T10:00:00+09:00', { recurringEventId: 'series_R20261201T010000' }), '2026-11-21T00:00:00Z'), true, 'split series on another weekday');
});
