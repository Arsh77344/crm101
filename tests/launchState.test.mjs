import test from 'node:test';
import assert from 'node:assert/strict';
import { launchState, campaignTarget } from '../lib/launchState.mjs';

const full = { description: 'x', retail_price: 5, cost_price: 2, status: 'Review' };
test('a complete piece at review can be published', () =>
  assert.equal(launchState({ stage: 'Review', products: full }).ready, true));
test('what is missing is named, and blocks publishing', () => {
  const s = launchState({ stage: 'Review', products: { ...full, retail_price: null, cost_price: 0 } });
  assert.deepEqual(s.missing, ['a price', 'a cost']); assert.ok(!s.ready);
});
test('a queued bulk job is not offered for publishing', () =>
  assert.equal(launchState({ stage: 'Copy', queue_state: 'Queued', products: full }).label, 'Queued'));
test('a published piece is done', () =>
  assert.equal(launchState({ stage: 'Review', products: { ...full, status: 'Published' } }).done, true));
test('campaign links use the shop, then WhatsApp, then nothing', () => {
  assert.deepEqual(campaignTarget({ shop: 'https://a.example/', slug: 'w' }), { kind: 'url', target: 'https://a.example/collections/w' });
  assert.match(campaignTarget({ number: '+91 98', name: 'W' }).target, /^https:\/\/wa\.me\/9198\?text=/);
  assert.equal(campaignTarget({ shop: '', number: '' }), null);
});
