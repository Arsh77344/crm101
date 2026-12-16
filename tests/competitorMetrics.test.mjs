import test from 'node:test';
import assert from 'node:assert/strict';
import { coverage, historyFor, change } from '../lib/competitorMetrics.mjs';

test('compare only valid counts from the most recent successful URL', () => {
  const rows = [{error:'timeout'}, {url:'a',word_count:120},{url:'b',word_count:55},
    {url:'a',word_count:null},{url:'a',word_count:100}];
  assert.deepEqual(historyFor(rows).map(x=>x.word_count),[100,120]);
  assert.deepEqual(historyFor([]),[]);
});
test('distinguish growth, declines, missing data and zero baselines', () => {
  assert.equal(change(120,100),'+20%');
  assert.equal(change(2,3),'-33.3%');
  assert.equal(change(1,0),'+1 from zero');
  assert.equal(change(0,0),'No change');
  assert.equal(change(2,null),'Needs two readings');
});
test('rolling windows count each distinct brand once and respect categories', () => {
  const now = Date.UTC(2026,11,16);
  const row = (id,days,error=null)=>({competitor_id:id,fetched_at:new Date(now-days*86400000).toISOString(),error});
  const result = coverage([{competitor_id:1},{competitor_id:2},{competitor_id:3}],
    [row(1,0),row(1,2),row(2,3,'failed'),row(1,7),row(2,13),row(3,30),row(4,0)],now);
  assert.deepEqual([result.current,result.previous,result.good.size],[1,2,2]);
});
