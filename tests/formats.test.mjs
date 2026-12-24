import test from 'node:test';
import assert from 'node:assert/strict';
import { FORMATS, formatOf, formatsOf, framesFor, planFor, missingFor, countImages, cropBox, fileName } from '../lib/formats.mjs';

// Published by Google for the image model in use.
const OFFERED = ['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9'];
test('every format is made at a ratio the model accepts', () => {
  for (const f of Object.values(FORMATS)) assert.ok(OFFERED.includes(f.aspect), f.label);
});
test('a post without a format is read from where it goes', () => {
  const says = { Feed: 'feed', Stories: 'story', Reels: 'reel', Carousel: 'carousel' };
  for (const [placement, want] of Object.entries(says)) assert.equal(formatOf({ channel: 'Instagram', placement }), want);
  assert.equal(formatOf({ channel: 'Email' }), 'wide');
  assert.equal(formatOf({ channel: 'Website' }), 'banner');
  assert.equal(formatOf({ channel: 'WhatsApp' }), 'square');
  assert.equal(formatOf({ format: 'nonsense', channel: 'Instagram' }), 'feed');
});
test('turning every size off means no images, not the default one', () => {
  assert.deepEqual(formatsOf({ formats: [], channel: 'Instagram' }), []);
  assert.deepEqual(planFor({ formats: [] }), []);
});
test('a carousel makes one image per slide, and never more than six', () => {
  const slides = Array.from({ length: 9 }, (_, i) => ({ headline: `S${i}`, shot: 'Detail' }));
  assert.equal(framesFor({ slides }, 'carousel').length, 6);
  assert.equal(framesFor({ title: 'x' }, 'carousel').length, 3);
  assert.equal(framesFor({ slides, title: 'x' }, 'story').length, 1);
});
test('an unknown shot falls back to one the shoot knows', () =>
  assert.equal(framesFor({ shot: 'Drone' }, 'feed')[0].shot, 'Model'));
test('only what is missing is made again', () => {
  const post = { product_id: 'p', formats: ['feed', 'carousel'], slides: [{}, {}, {}] };
  const left = missingFor(post, [{ format: 'feed', slide_no: 1 }, { format: 'carousel', slide_no: 2 }]);
  assert.deepEqual(left.map((f) => `${f.format}${f.slide_no}`), ['carousel1', 'carousel3']);
});
test('posts with no piece are not counted, because they cannot be made', () => {
  const n = countImages([{ product_id: 'p', formats: ['feed', 'story'] }, { formats: ['feed'] }]);
  assert.deepEqual(n, { images: 2, shapes: 2 });
});
test('a crop has the shape asked for and stays inside the picture', () => {
  for (const f of Object.values(FORMATS)) {
    const b = cropBox(2048, 1536, f.w, f.h);
    assert.ok(Math.abs(b.w / b.h - f.w / f.h) < 1e-9);
    assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.w <= 2048.001 && b.y + b.h <= 1536.001);
  }
});
test('file names say the format, the slide and the size', () =>
  assert.equal(fileName({ title: 'The Shikargah, up close' }, { format: 'carousel', slide_no: 2 }), 'the-shikargah-up-close-carousel-2-1080x1350.jpg'));
