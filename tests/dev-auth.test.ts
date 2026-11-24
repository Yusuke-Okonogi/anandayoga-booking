import assert from 'node:assert/strict';
import test from 'node:test';
import { isApprovedDevelopmentSupabaseUrl, isLoopbackSupabaseUrl, sameOrigin } from '../lib/shared/dev-auth.ts';

test('ローカルSupabaseのloopback HTTP URLだけを許可する', () => {
  assert.equal(isLoopbackSupabaseUrl('http://127.0.0.1:54321'), true);
  assert.equal(isLoopbackSupabaseUrl('http://localhost:54321'), true);
  assert.equal(isLoopbackSupabaseUrl('https://project.supabase.co'), false);
  assert.equal(isLoopbackSupabaseUrl('https://127.0.0.1:54321'), false);
  assert.equal(isLoopbackSupabaseUrl(undefined), false);
});

test('公開URLとサーバーURLは同一originでなければならない', () => {
  assert.equal(sameOrigin('http://127.0.0.1:54321', 'http://127.0.0.1:54321/rest/v1'), true);
  assert.equal(sameOrigin('http://127.0.0.1:54321', 'http://localhost:54321'), false);
  assert.equal(sameOrigin('http://127.0.0.1:54321', 'http://127.0.0.1:54322'), false);
});

test('リモートSupabaseはサーバー側で明示的に許可した接続先だけを許可する', () => {
  const developmentUrl = 'https://development-project.supabase.co';
  assert.equal(isApprovedDevelopmentSupabaseUrl(developmentUrl, developmentUrl), true);
  assert.equal(isApprovedDevelopmentSupabaseUrl(developmentUrl, 'https://production-project.supabase.co'), false);
  assert.equal(isApprovedDevelopmentSupabaseUrl(developmentUrl, undefined), false);
  assert.equal(isApprovedDevelopmentSupabaseUrl('http://127.0.0.1:54321', undefined), true);
});
