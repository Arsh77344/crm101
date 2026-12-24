import test from 'node:test';
import assert from 'node:assert/strict';
import { postGaps, campaignGaps, sellable } from '../lib/postReview.mjs';

const live = { product_id: 'p', status: 'Published', availability: 'In stock', public_product_name: 'Blue' };
const post = { post_id: 'x', title: 'T', body: 'b', cta: 'c', scheduled_for: '2027-01-01', product_id: 'p', formats: ['feed'], products: live };
test('a complete post has nothing in its way', () =>
  assert.deepEqual(postGaps(post, [{ format: 'feed', slide_no: 1 }]), []));
test('each missing part is named', () => {
  assert.match(postGaps({ ...post, body: ' ' }, [{ format: 'feed' }])[0], /caption/);
  assert.match(postGaps(post, [])[0], /1 image is still/);
  assert.match(postGaps(post, [{ format: 'feed', check_result: { match: false } }])[0], /does not match/);
});
test('a post cannot sell a piece nobody can buy', () => {
  assert.equal(sellable({ ...live, status: 'Review' }), false);
  assert.equal(sellable({ ...live, availability: 'Reserved' }), false);
  assert.match(postGaps({ ...post, products: { ...live, status: 'Review' } }, [{ format: 'feed' }])[0], /not published/);
});
test('a words-only post needs no piece and no image', () =>
  assert.deepEqual(postGaps({ ...post, product_id: null, formats: [] }, []), []));

const draft = { key_line: 'k', channel_plan: [{ channel: 'Instagram feed' }, { channel: 'Email' }, { channel: 'Parcel insert' }],
  pieces: [{ product_id: 'p' }, { product_id: 'q' }],
  posts: [{ title: 'A', channel: 'Instagram', body: 'one', cta: 'go', product_id: 'p' }] };
const two = [live, { ...live, product_id: 'q', public_product_name: 'Red' }];
test('a piece and a platform left out are both named, an insert is not', () => {
  const { stop, fix } = campaignGaps(draft, two);
  assert.deepEqual(stop, []);
  assert.equal(fix.length, 2);
  assert.match(fix[0], /Red/); assert.match(fix[1], /Email\.$/);
});
test('a plan that shows an unpublished piece is stopped', () =>
  assert.match(campaignGaps(draft, [{ ...live, status: 'Review' }]).stop[0], /not on sale: A/));
test('pasting one caption everywhere is caught', () => {
  const fix = campaignGaps({ key_line: 'k', posts: [draft.posts[0], { ...draft.posts[0], channel: 'Email' }] }, two).fix;
  assert.ok(fix.some((x) => /same caption/.test(x)));
});
