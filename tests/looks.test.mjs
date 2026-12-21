import test from 'node:test';
import assert from 'node:assert/strict';
import { decorate, sortLooks, filterLooks, categoriesOf, usageLine, NO_CATEGORY }
  from '../lib/looks.js';

const RAW = [
  { look_id: 'a', look_no: 1, name: 'Smoking on the steps', use_for: 'Both', category: null },
  { look_id: 'b', look_no: 2, name: 'Ghat in late afternoon', use_for: 'Both', category: null },
  { look_id: 'c', look_no: 6, name: 'Red Silk and Stallion', use_for: 'Both',
    category: 'Editorial Fashion' },
  { look_id: 'd', look_no: 3, name: 'Alcove', use_for: 'Campaign', category: 'Editorial Fashion' },
];
// Deliberately disagreeing with any counter: 'b' was picked once and produced
// nothing, which is exactly the case the live gallery contains.
const USAGE = {
  a: { images_made: 3, products_used_on: 2, products: [{ name: 'Cream saree' }] },
  b: { images_made: 0, products_used_on: 0, products: [] },
  c: { images_made: 6, products_used_on: 4, products: [] },
};

test('used means it produced images, not that it was picked', () => {
  const d = decorate(RAW, USAGE);
  const by = Object.fromEntries(d.map((l) => [l.look_id, l]));
  assert.equal(by.a.used, true);
  assert.equal(by.b.used, false, 'picked once, produced nothing — not used');
  assert.equal(by.d.used, false, 'no usage row at all — not used');
  assert.equal(by.a.images, 3);
});

test('the default sort puts never-used first, then least used', () => {
  const order = sortLooks(decorate(RAW, USAGE)).map((l) => l.look_id);
  assert.deepEqual(order.slice(0, 2).sort(), ['b', 'd'], 'the two unused ones lead');
  assert.deepEqual(order.slice(2), ['a', 'c'], 'then fewest images first');
});

test('the other sorts do what they say', () => {
  const d = decorate(RAW, USAGE);
  assert.deepEqual(sortLooks(d, 'number').map((l) => l.look_no), [1, 2, 3, 6]);
  assert.deepEqual(sortLooks(d, 'most').map((l) => l.look_id), ['c', 'a', 'b', 'd']);
  assert.equal(sortLooks(d, 'name')[0].name, 'Alcove');
});

test('filters, including the one that finds what still needs a category', () => {
  const d = decorate(RAW, USAGE);
  assert.deepEqual(filterLooks(d, { used: 'unused' }).map((l) => l.look_id), ['b', 'd']);
  assert.deepEqual(filterLooks(d, { category: NO_CATEGORY }).map((l) => l.look_id), ['a', 'b']);
  assert.deepEqual(filterLooks(d, { category: 'Editorial Fashion' }).map((l) => l.look_id),
    ['c', 'd']);
  // 'Both' answers to either side, which is what the word means.
  assert.deepEqual(filterLooks(d, { use: 'Product' }).map((l) => l.look_id), ['a', 'b', 'c']);
  assert.deepEqual(filterLooks(d, { use: 'Campaign' }).map((l) => l.look_id).sort(),
    ['a', 'b', 'c', 'd']);
  // text reaches the pieces a look was used on, not just its own name
  assert.deepEqual(filterLooks(d, { text: 'cream saree' }).map((l) => l.look_id), ['a']);
  assert.deepEqual(filterLooks(d, { text: 'ghat' }).map((l) => l.look_id), ['b']);
});

test('categories count, with the unset ones named and last', () => {
  const cats = categoriesOf(decorate(RAW, USAGE));
  assert.deepEqual(cats, [{ name: 'Editorial Fashion', count: 2 },
                          { name: NO_CATEGORY, count: 2 }]);
});

test('the usage line says something true in every case', () => {
  const by = Object.fromEntries(decorate(RAW, USAGE).map((l) => [l.look_id, l]));
  assert.equal(usageLine(by.b), 'Never used');
  assert.equal(usageLine(by.a), '3 images on 2 pieces');
  assert.match(usageLine(by.c), /^6 images on 4 pieces$/);
});
