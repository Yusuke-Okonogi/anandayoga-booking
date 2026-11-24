import assert from 'node:assert/strict';
import test from 'node:test';
import { defaultBrand } from '../lib/ui/brand.ts';

test('Anandaの通常UIではQRチェックイン導線と会員QRカードを無効にする', () => {
  assert.equal(defaultBrand.features.enableQrCheckin, false);
  assert.equal(defaultBrand.features.enableMemberQrCard, false);
});
