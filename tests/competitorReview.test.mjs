import test from 'node:test';
import assert from 'node:assert/strict';
import { evidence, parseInsights } from '../supabase/functions/competitor-scan/analysis.mjs';
import { destination, link, localDay, requireData, summarize, website } from '../lib/competitorReview.mjs';

const scan = {title:'Handloom silk', url:'https://example.org', private_note:'secret'};
const ad = {headline:'Summer', duration_days:95, still_running:true};
const item = {source:1, finding:'Silk in title', test:'Compare two headlines', metric:'Click rate after 7 days'};
test('evidence contains only public fields and comparable pages', () => {
  const facts = evidence(scan, {url:'other', title:'wrong'}, [], Array(9).fill(ad));
  assert.equal(facts.length,6);
  assert.doesNotMatch(facts.join(' '), /secret|wrong/);
  assert.throws(() => evidence({},null,[],[ad]));
});
test('use stored evidence in place of generated quotes and drop invalid references', () => {
  const facts = evidence(scan,null,[],[]);
  const rows = parseInsights(JSON.stringify({items:[{...item,evidence:'invented'}, {...item,source:3}]}),facts);
  assert.equal(rows.length,1);
  assert.equal(rows[0].evidence,'Page title — Handloom silk');
  assert.throws(() => parseInsights('{"items":[]}', facts));
  assert.throws(() => parseInsights('invalid', facts));
});
test('failed read retains previous successful comparisons', () => {
  const data = summarize([{error:'Timeout'},scan,{...scan,title:'Old'}],[ad],[],[]);
  assert.match(data.join(' '),/Timeout.*Old.*95 days/);
  assert.throws(() => requireData({data:[]},{error:{message:'Denied'}}), /Denied/);
});
test('normalize destinations and reject unsupported links', () => {
  assert.equal(destination('example.org/s?utm_source=a&k=2&fbclid=b#here'),'https://example.org/s?k=2');
  assert.equal(link('javascript:alert(1)'),undefined);
  assert.throws(() => website('invalid address'));
  assert.equal(website(''),null);
});
test('date follows the local calendar', () => {
  assert.equal(localDay(new Date(2027,0,1,0,1)), '2027-01-01');
});
