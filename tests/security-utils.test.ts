import assert from 'node:assert/strict';
import test from 'node:test';
import { cleanSingleLine, cleanText, escapeHtml, isEmail, isUuid } from '../lib/shared/security-utils.ts';

test('escapeHtml escapes text and attribute metacharacters', () => {
  assert.equal(escapeHtml(`<a href="x">Tom & O'Reilly</a>`), '&lt;a href=&quot;x&quot;&gt;Tom &amp; O&#39;Reilly&lt;/a&gt;');
});

test('validators reject malformed or oversized values', () => {
  assert.equal(isEmail('member@example.com'), true);
  assert.equal(isEmail('invalid-address'), false);
  assert.equal(isUuid('550e8400-e29b-41d4-a716-446655440000'), true);
  assert.equal(isUuid('not-a-uuid'), false);
  assert.equal(cleanText('  yoga  ', 10), 'yoga');
  assert.equal(cleanText('too long', 3), null);
  assert.equal(cleanSingleLine('subject\r\nBcc: attacker@example.com', 100), null);
});
