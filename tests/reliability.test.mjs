import test from 'node:test';
import assert from 'node:assert/strict';
import {agentResult, allRows, checkResults, checkWindow, localDate, recordPath, validatePosts} from '../lib/reliability.mjs';

test('agent errors include partial HTTP failures and malformed success bodies',async()=>{
  for (const r of [new Response('gateway'),Response.json({ok:false}),Response.json({error:'failed'}),Response.json(null)])
    await assert.rejects(agentResult(r));
  await assert.rejects(agentResult(Response.json({message:'Expired'},{status:401})),/Expired/);
  assert.equal((await agentResult(Response.json({openai:true}))).openai,true);
});
test('retain a recorded failed scan so its reason can be displayed',async()=>{
  const scan = {scan_id:'s',error:'Unreadable'};
  assert.deepEqual(await agentResult(Response.json(scan)),scan);
});
test('report errors never silently substitute empty sibling records',()=>{
  assert.throws(()=>checkResults([{data:[]},{error:{message:'Not loaded'}}]),/Not loaded/);
  assert.equal(checkResults([{data:[]}]).length,1);
});
test('record URLs preserve filters and encode reserved characters',()=>{
  assert.equal(recordPath('/orders','a&b','Link sent'),'/orders?id=a%26b&f=Link+sent');
  assert.equal(recordPath('/orders',null,'Link sent'),'/orders?f=Link+sent');
  assert.equal(recordPath('/orders',null,''),'/orders');
});
test('local dates retain the calendar day across month boundaries',()=>{
  assert.equal(localDate(0,new Date(2026,11,31,0,5)),'2026-12-31');
  assert.equal(localDate(1,new Date(2026,11,31,23,55)),'2027-01-01');
});
test('social plans reject impossible dates, lengths and post offsets',()=>{
  checkWindow('2028-02-29',7);
  for (const date of ['','2027-02-29']) assert.throws(()=>checkWindow(date,7));
  for (const days of [0,2,4.5,15]) assert.throws(()=>checkWindow('2027-03-01',days));
  validatePosts([{day_offset:0},{day_offset:6}],7);
  for (const offset of [undefined,null,-1,1.5,7]) assert.throws(()=>validatePosts([{day_offset:offset}],7));
  assert.throws(()=>validatePosts([],7));
});
test('pagination follows server caps and fails on missing pages',async()=>{
  const rows = [1,2,3,4,5];
  assert.deepEqual(await allRows(()=>({range:start=>({data:rows.slice(start,start+2),count:5})})),rows);
  await assert.rejects(allRows(()=>({range:()=>({data:[],count:5})})),/Incomplete/);
  await assert.rejects(allRows(()=>({range:()=>({error:new Error('offline')})})),/offline/);
});
