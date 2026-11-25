import assert from 'node:assert/strict';
import test from 'node:test';
import { MEMBER_NAME_FALLBACK, memberLabel, resolveMemberName } from '../lib/shared/member-name.ts';

test('会員名：profiles.full_name を最優先にする', () => {
  assert.deepEqual(resolveMemberName('山田 花子', { full_name: '別名', display_name: '表示名' }), { name: '山田 花子', source: 'profile' });
});

test('会員名：profiles が空なら Auth の表示名（full_name → display_name → name）を使う', () => {
  assert.deepEqual(resolveMemberName(null, { display_name: 'メロンワークス開発アカウント' }), { name: 'メロンワークス開発アカウント', source: 'auth' });
  assert.deepEqual(resolveMemberName('   ', { full_name: 'メタの氏名', name: 'name' }), { name: 'メタの氏名', source: 'auth' });
  assert.deepEqual(resolveMemberName('', { name: 'ニックネーム' }), { name: 'ニックネーム', source: 'auth' });
});

test('会員名：どちらにもなければ null、表示は「会員」', () => {
  for (const [p, m] of [[null, null], [undefined, {}], ['', { full_name: '  ' }], [null, { full_name: 123 }], [null, 'not-an-object']]) {
    assert.deepEqual(resolveMemberName(p, m), { name: null, source: null });
  }
  assert.equal(memberLabel(null), MEMBER_NAME_FALLBACK);
  assert.equal(memberLabel('   '), '会員');
});

test('会員名：改行・制御文字・連続空白を整え、100文字で切る', () => {
  assert.equal(resolveMemberName('  山田\n\t花子  ', null).name, '山田 花子');
  assert.equal(resolveMemberName('あ'.repeat(150), null).name?.length, 100);
});
