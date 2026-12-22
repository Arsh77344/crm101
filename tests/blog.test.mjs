import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';

test('blog agent authenticates, validates briefs and revises articles', async () => {
  const read = (f) => readFileSync(new URL('../supabase/functions/' + f,import.meta.url),'utf8');
  const source = (read('_shared/keys.ts').replace(/^export /gm,'') + read('blog-agent/index.ts')).replace(/^import .*;$/gm,'');
  let handler, user = null, fail = false, calls = 0;
  const draft = {title:'Guide', description:'A guide', body:'This is an example paragraph. '.repeat(10)};
  const mock = async (url, options) => {
    if (url.includes('connection_secrets')) return Response.json({});
    calls++;
    const request = JSON.parse(options.body);
    const brief = JSON.parse(request.messages.at(-1).content);
    assert.equal(brief.draft.body,draft.body);
    assert.equal(brief.revision,'Add examples');
    if (fail) return Response.json({}, {status:429});
    const content = JSON.stringify(draft);
    return Response.json(url.includes('anthropic') ? {content:[{type:'text',text:content}]} : {choices:[{message:{content}}]});
  };
  const execute = new Function('Deno','createClient','fetch',stripTypeScriptTypes(source));
  execute({serve:fn=>handler=fn,env:{get:()=> 'mock'}},()=>({auth:{getUser:async()=>({data:{user}})}}),mock);
  const send = body=>handler(new Request('https://example.org',{method:'POST',body:JSON.stringify(body)}));
  assert.equal((await send({action:'health'})).status,401);
  user = {id:1};
  const keys = await (await send({action:'health'})).json();
  assert.equal(keys.openai,true);
  assert.equal((await send({action:'write',provider:'openai',brief:{topic:' ',words:300}})).status,400);
  assert.equal(calls,0);
  const brief = {topic:'Summer',words:600,draft,revision:'Add examples'};
  for (const provider of Object.keys(keys)) {
    const result = await send({action:'write',provider,brief});
    assert.deepEqual((await result.json()).draft,draft);
  }
  assert.equal(calls,5);
  fail = true;
  assert.equal((await send({action:'write',provider:'openai',brief})).status,502);
});

