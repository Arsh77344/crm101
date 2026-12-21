import test from 'node:test';
import assert from 'node:assert/strict';
import { validatePlan, conflicts, brief } from '../lib/campaignPlan.mjs';

const plan = { goal: 'Sales', focus: 'Cotton sarees for new buyers', budget: '100',
  start: '2027-01-01', end: '2027-01-02', channels: ['Instagram', 'Email'], kpis: '10 orders' };
const draft = { objective: plan.goal, start_date: plan.start, end_date: plan.end,
  channel: 'Instagram', posts: [{ channel: 'Email', day_offset: 1 }],
  budget: 100, ad_plan: { daily_budget: 50 } };

test('brief includes the business constraints', () => {
  assert.equal(validatePlan(plan), '');
  for (const value of Object.values(plan).flat()) assert.ok(brief(plan).includes(value));
  assert.deepEqual(conflicts(plan, draft), []);
});
test('reject incomplete and impossible inputs', () => {
  for (const change of [{ budget: '' }, { budget: '-5' }, { channels: [] }, { focus: ' ' },
    { end: '2026-12-31' }, { start: '2026-02-29' }, { kpis: '' }])
    assert.ok(validatePlan({ ...plan, ...change }));
});
test('organic campaigns allow zero but block paid ads', () => {
  const organic = { ...plan, budget: '0' };
  assert.equal(validatePlan(organic), '');
  assert.deepEqual(conflicts(organic, { ...draft, budget: null, ad_plan: null }), []);
  assert.ok(conflicts(organic, { ...draft, budget: 0, ad_plan: { ad_sets: [{}] } }).length);
});
test('check goal, cap, inclusive daily spend, channels and post offsets', () => {
  for (const change of [{ objective: 'Launch' }, { budget: 101 }, { ad_plan: { daily_budget: 51 } },
    { channel: 'SMS' }, { channel_plan: [{ channel: 'SMS' }] }, { end_date: '2027-01-03' },
    { posts: [{ channel: 'SMS', day_offset: 0 }] },
    ...[-1, 0.5, 2].map(day_offset => ({ posts: [{ channel: 'Email', day_offset }] }))])
    assert.ok(conflicts(plan, { ...draft, ...change }).length);
});
test('existing conversations stay unrestricted', () => {
  assert.deepEqual(conflicts(undefined, draft), []);
  assert.deepEqual(conflicts(plan, null), []);
});
