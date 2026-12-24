import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanMedia, mediaGaps, mediaFromPosts, mediaSummary, stageOf } from '../lib/mediaPlan.mjs';
import { phaseOf, timing, outcome } from '../lib/campaignHistory.mjs';
import { conflicts } from '../lib/campaignPlan.mjs';

test('a plan keeps only shapes a platform takes, and joins repeats', () => {
  const rows = cleanMedia([{ channel: 'Instagram', format: 'reel', count: '2' }, { channel: 'Instagram', format: 'reel', count: 1 },
    { channel: 'Email', format: 'reel', count: 1 }, { channel: '', format: 'feed', count: 3 }, { channel: 'Facebook', format: 'feed', count: 0 }]);
  assert.deepEqual(rows.map((r) => [r.channel, r.format, r.count]), [['Instagram', 'reel', 3], ['Email', 'wide', 1]]);
  assert.equal(mediaSummary(rows), '4 posts on 2 platforms');
});
test('a missing post and an extra one are both named', () => {
  const rows = [{ channel: 'Instagram', format: 'story', count: 2 }, { channel: 'WhatsApp', format: 'text', count: 1 }];
  const posts = [{ channel: 'Instagram', format: 'story' }, { channel: 'WhatsApp', format: 'text' }, { channel: 'Email', format: 'wide' }];
  assert.deepEqual(mediaGaps(rows, posts), ['Instagram: the plan has 2 stories, 1 written.', 'email: the plan has 0 email banners, 1 written.']);
  assert.deepEqual(mediaGaps(mediaFromPosts(posts), posts), []);
});
test('the step follows what exists', () => {
  assert.equal(stageOf(null), 'brief');
  assert.equal(stageOf({ status: 'Drafting', proposal: { posts: [] } }), 'plan');
  assert.equal(stageOf({ status: 'Drafting', proposal: { posts: [{}] } }), 'posts');
});
test('dates decide where a campaign sits, not a status nobody updated', () => {
  const t = '2026-12-25';
  assert.equal(phaseOf({ status: 'Running', start_date: '2026-10-29', end_date: '2026-11-20' }, t), 'past');
  assert.equal(phaseOf({ status: 'Draft', start_date: '2027-01-02' }, t), 'next');
  assert.equal(phaseOf({ status: 'Draft' }, t), 'next');
  assert.equal(phaseOf({ status: 'Running', start_date: '2026-12-25', end_date: '2026-12-25' }, t), 'now');
  assert.equal(timing({ status: 'Running', end_date: '2026-12-26', start_date: '2026-12-01' }, t), '1 day left');
  assert.match(timing({ status: 'Draft', end_date: '2026-12-10' }, t), /never started/);
});
test('a campaign nobody measured is unknown, not a failure', () => {
  assert.equal(outcome({ spend: 100 }, { links: 0, orders: 0 }).back, null);
  assert.equal(outcome({ spend: 100 }, { links: 2, orders: 1, revenue: 300 }).back, 3);
});
test('a format on a platform the brief left out is a conflict', () => {
  const p = { goal: 'Sales', start: '2027-01-01', end: '2027-01-05', channels: ['Instagram'], budget: '10' };
  const d = { objective: 'Sales', start_date: p.start, end_date: p.end, channel: 'Instagram', budget: 5, posts: [] };
  assert.deepEqual(conflicts(p, d), []);
  assert.match(conflicts(p, { ...d, media_plan: [{ channel: 'Email' }] })[0], /Use only Instagram/);
});
