import assert from 'node:assert/strict';
import test from 'node:test';
import { decideMaintenance, parseMaintenanceMode } from '../lib/shared/maintenance.ts';

test('MAINTENANCE_MODE: off / writes / full と別名を解釈する', () => {
  for (const v of [undefined, null, '', 'off', 'OFF', ' false ', '0', 'no']) assert.deepEqual(parseMaintenanceMode(v), { mode: 'off', recognized: true });
  for (const v of ['writes', 'read-only', 'READONLY']) assert.deepEqual(parseMaintenanceMode(v), { mode: 'writes', recognized: true });
  for (const v of ['full', 'on', 'true', '1', 'yes']) assert.deepEqual(parseMaintenanceMode(v), { mode: 'full', recognized: true });
});

test('MAINTENANCE_MODE: 不明な値は安全側（full）に倒す', () => {
  for (const v of ['maintenance', 'of', 'write', 'enabled']) assert.deepEqual(parseMaintenanceMode(v), { mode: 'full', recognized: false });
});

test('off: すべて通す', () => {
  for (const [m, p] of [['POST', '/api/admin/users'], ['GET', '/booking'], ['DELETE', '/api/admin/users']]) {
    assert.equal(decideMaintenance('off', m, p).action, 'allow');
  }
});

test('writes: APIの書き込みはすべて拒否、読み取りと画面は通す', () => {
  for (const p of ['/api/admin/users', '/api/sync', '/api/send-email', '/api/visitor/verification', '/api/visitor/verification/confirm',
    '/api/visitor/verification/resend', '/api/visitor/cancel', '/api/visitor-reserve', '/api/unknown-future-route']) {
    for (const m of ['POST', 'PUT', 'PATCH', 'DELETE', 'post']) assert.equal(decideMaintenance('writes', m, p).action, 'reject-api', `${m} ${p}`);
  }
  for (const p of ['/api/lessons', '/api/me', '/api/schedules', '/api/maintenance']) assert.equal(decideMaintenance('writes', 'GET', p).action, 'allow', p);
  for (const p of ['/', '/booking', '/mypage', '/admin', '/admin/checkin', '/login', '/visitor/cancel']) assert.equal(decideMaintenance('writes', 'GET', p).action, 'allow', p);
  assert.equal(decideMaintenance('writes', 'POST', '/booking').action, 'reject-api', 'non-read request to a page');
});

test('full: アプリ画面はメンテナンス表示、DBを読むAPIも止める', () => {
  for (const p of ['/booking', '/mypage', '/admin', '/admin/', '/admin/checkin', '/visitor/cancel', '/login', '/auth/update-password']) {
    assert.equal(decideMaintenance('full', 'GET', p).action, 'maintenance-page', p);
  }
  for (const p of ['/', '/program', '/privacy', '/terms', '/tokushoho', '/news/abc']) assert.equal(decideMaintenance('full', 'GET', p).action, 'allow', p);
  for (const p of ['/api/lessons', '/api/me']) assert.equal(decideMaintenance('full', 'GET', p).action, 'reject-api', p);
  for (const p of ['/api/maintenance', '/api/schedules', '/api/instagram']) assert.equal(decideMaintenance('full', 'GET', p).action, 'allow', p);
  assert.equal(decideMaintenance('full', 'POST', '/api/maintenance').action, 'allow', 'status endpoint has GET only; Next answers 405');
  assert.equal(decideMaintenance('full', 'POST', '/api/sync').action, 'reject-api');
});

test('似た名前のパスを誤って止めない（/bookingx は /booking ではない）', () => {
  assert.equal(decideMaintenance('full', 'GET', '/bookingx').action, 'allow');
  assert.equal(decideMaintenance('full', 'GET', '/administrator-guide').action, 'allow');
});
