import test from 'node:test';
import assert from 'node:assert/strict';
import { partFromName, partGaps, kindFor } from '../lib/parts.js';

const saree = { category: 'Saree', fabric: 'Silk' };

test('a trailing sequence number does not hide the label', () => {
  // This is how the library is actually named, and reading only the final
  // segment found "1" on every one of them.
  assert.equal(partFromName('cream-saree-with-floral-pallu-pallu-1.jpg', saree), 'Pallu');
  assert.equal(partFromName('mustard-saree-silver-motifs-body-1.jpg', saree), 'Body');
  assert.equal(partFromName('ivory-saree-zari-border-blouse-12.jpg', saree), 'Blouse');
  // ...and a label with no number still works.
  assert.equal(partFromName('Usaya-Open Zigzag Border With Mina Buti-closeup.jpg', saree), 'Close-up');
});

test('a two-word label is read, a two-word coincidence is not', () => {
  // "close-up" splits into two segments, so one segment finds nothing and the
  // pair has to be tried.
  assert.equal(partFromName('cream-saree-floral-pallu-close-up-1.jpg', saree), 'Close-up');
  // But widening whenever it could is the bug the narrow read was guarding
  // against: the product's own description sits immediately before the label,
  // so this must be an overall shot and never a border shot.
  assert.equal(partFromName('12-red-saree-with-wide-border-overall.jpg', saree), 'Overall');
  assert.equal(partFromName('09-blouse-piece-included-saree-overall.jpg', saree), 'Overall');
});

test('a dropped folder is not part of the label', () => {
  assert.equal(partFromName('25 green silk/pallu.jpg', saree), 'Pallu');
  assert.equal(partFromName('25 green silk with zari border/IMG_001.jpg', saree), 'Unlabelled');
});

test('a name carrying no hint is Unlabelled, never guessed', () => {
  // Half the library looks like this: CDN hashes, camera defaults, WhatsApp
  // exports. No filename rule will ever label these, and inventing one would
  // be worse than admitting it.
  for (const n of ['985ea4_0c479116eee34f98ade2a815f363fd00~mv2.jpg', 'IMG_2041.JPG',
                   'DSC_0043.jpg', 'WhatsApp Image 2026-12-16 at 21.14.33.jpeg', '3.jpg']) {
    assert.equal(partFromName(n, saree), 'Unlabelled', n);
  }
});

test('the kind decides which labels exist at all', () => {
  const diamond = { category: 'Necklace', fabric: 'Diamond' };
  assert.ok(kindFor(diamond).options.includes('Centre stone'));
  assert.ok(!kindFor(diamond).options.includes('Pallu'));
  assert.equal(partFromName('necklace-centre-stone-2.jpg', diamond), 'Centre stone');
});

test('gaps name what the set is missing before anything is paid for', () => {
  const gaps = partGaps(['Pallu', 'Close-up'], saree);
  assert.ok(gaps.some((g) => /overall/i.test(g)));
  assert.ok(gaps.some((g) => /border/i.test(g)));
  assert.ok(!gaps.some((g) => /pallu/i.test(g)));
  assert.ok(partGaps(['Unlabelled', 'Pallu'], saree).some((g) => /unlabelled/i.test(g)));
});
