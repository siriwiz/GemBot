import assert from 'node:assert/strict';
import {test} from 'node:test';
import {safeTextSlice,wellFormedText,wellFormedPayload} from '../lib/unicode-text.mjs';
import {providerReplyFailure,providerHttpError} from '../lib/provider-failure.mjs';
import {buildContext,compactToolHistory} from '../lib/context-budget.mjs';
import {streamCompletion} from '../lib/pipeline.js';
const quota='⚠ Individual quota reached. Please upgrade your subscription to increase your limits. Resets in 113h25m33s.';
const response=packets=>new Response(packets.map(p=>JSON.stringify(p)+'\n').join(''),{headers:{'content-type':'application/x-ndjson'}});

test('4002-unit Room reply is clipped without splitting its last emoji',()=>{
 const original='ก'.repeat(3999)+'🛠️';assert.equal(original.length,4002);assert.equal(original.slice(0,4000).isWellFormed(),false);
 const clipped=safeTextSlice(original,0,4000);assert.equal(clipped.length,3999);assert.ok(clipped.isWellFormed());assert.equal(original.length,4002);
});
test('safe slice preserves complete emoji at head/tail and respects slice bounds',()=>{
 assert.equal(safeTextSlice('A🛠B',0,2),'A');assert.equal(safeTextSlice('A🛠B',2),'B');assert.equal(safeTextSlice('A🛠B',1,3),'🛠');
 assert.equal(safeTextSlice('🛠B',-2),'B');assert.equal(safeTextSlice('abc',-2),'bc');assert.equal(safeTextSlice('abc',2,1),'');assert.equal(safeTextSlice('abc',-Infinity,Infinity),'abc');assert.equal(safeTextSlice('abc',0,1.9),'a');
});
test('already damaged text and nested messages/tools are repaired without mutation',()=>{
 const source={messages:[{role:'assistant',content:'เก่า\ud83d'}],tools:[{description:'test\udc00',parameters:{enum:['🛠️','bad\ud83d']}}]};
 const clean=wellFormedPayload(source);assert.equal(clean.messages[0].content,'เก่า\uFFFD');assert.equal(clean.tools[0].parameters.enum[0],'🛠️');assert.ok(clean.tools[0].description.isWellFormed());assert.notEqual(clean,source);assert.equal(source.messages[0].content.at(-1),'\ud83d');assert.equal(wellFormedText('ไทย 🛠️ 👨‍👩‍👧‍👦'),'ไทย 🛠️ 👨‍👩‍👧‍👦');
});
test('context clipping does not create invalid strings in excerpts or tool results',()=>{
 const messages=buildContext([{role:'user',content:'x'.repeat(299)+'🛠️'+'y'.repeat(2000)}],x=>({...x}),100);
 assert.ok(messages.every(m=>m.content.isWellFormed()));
 const tools=[{role:'system',content:'s'.repeat(1000)},{role:'tool',content:JSON.stringify({output:'x'.repeat(357)+'🛠️'+'y'.repeat(1800)})}];compactToolHistory(tools,1,20);assert.ok(tools[1].content.isWellFormed());assert.ok(JSON.parse(tools[1].content).excerpt.isWellFormed());
});
test('only the standalone provider quota notice is a failure, including an answer envelope',()=>{
 assert.equal(providerReplyFailure(quota,'antigravity').code,'quota_exceeded');assert.equal(providerReplyFailure(JSON.stringify({answer:quota}),'antigravity').code,'quota_exceeded');
 for(const normal of ['อธิบายคำว่า quota reached',`> ${quota}`,`The provider says: ${quota}`,`\`\`\`text\n${quota}\n\`\`\``,quota+'\nHere is my analysis.',quota+'a'.repeat(2000),JSON.stringify({answer:quota,tool_calls:[]})])assert.equal(providerReplyFailure(normal,'antigravity'),null);
});
test('upstream error messages retain useful classifications without echoing secrets',()=>{
 const secret='PRIVATE_KEY_396 and PRIVATE_PROMPT_396';
 const e=providerHttpError(400,`'utf-8' codec can't encode character '\\ud83d': surrogates not allowed ${secret}`);assert.match(e,/invalid Unicode/);assert.ok(!e.includes('PRIVATE_'));
 const gateway = providerHttpError(400, JSON.stringify({ error: { code: 11128, message: secret } }));
 assert.match(gateway, /code 11128/);
 assert.ok(!gateway.includes(secret));
 assert.match(providerHttpError(400, '{"error":{"code":"content_policy_violation"}}'), /content policy/);
 assert.match(providerHttpError(400, 'Missing tool_call_id for tool result'), /tool-call history/);
 assert.match(providerHttpError(400, ''), /without a recognized explanation/);
 assert.match(providerHttpError(400,'request exceeds the context window'),/context window/);assert.match(providerHttpError(401,secret),/credentials/);assert.match(providerHttpError(429,secret),/usage or rate/);assert.match(providerHttpError(503,secret),/temporarily unavailable/);
});
test('pipeline sends repaired copies and completes legitimate Unicode text',async()=>{
 const messages=[{role:'assistant',content:'bad\ud83d'},{role:'user',content:'ไทย 🛠️'}];let attempts=0;
 await streamCompletion({body:{config:{provider:'strata'},messages,tools:[{description:'bad\udc00'}]},signal:new AbortController().signal,api:async request=>{attempts++;assert.ok(request.messages[0].content.isWellFormed());assert.ok(request.tools[0].description.isWellFormed());assert.equal(request.messages[1].content,'ไทย 🛠️');return response([{type:'text',text:'สำเร็จ ✅'},{type:'done'}]);},onPacket(){},onAttempt(){}});
 assert.equal(attempts,1);assert.equal(messages[0].content.at(-1),'\ud83d');
});
test('chunked quota replies fail once, without an automatic model retry',async()=>{
 let calls=0,attempts=0;
 await assert.rejects(()=>streamCompletion({body:{config:{provider:'antigravity'},messages:[{role:'user',content:'fixture'}]},signal:new AbortController().signal,api:async()=>{calls++;return response([{type:'text',text:quota.slice(0,17)},{type:'text',text:quota.slice(17)},{type:'done'}]);},onPacket(){},onAttempt(){attempts++;}}),e=>e.code==='quota_exceeded');assert.equal(calls,1);assert.equal(attempts,1);
});
test('long valid answers and tool packets are not misclassified as status-only notices',async()=>{
 for(const packets of [[{type:'text',text:'ผลลัพธ์ '.repeat(700)},{type:'done'}],[{type:'calls',calls:[{id:'c',function:{name:'calculate',arguments:'{}'}}]},{type:'done'}]])await streamCompletion({body:{config:{provider:'antigravity'},messages:[{role:'user',content:'fixture'}]},signal:new AbortController().signal,api:async()=>response(packets),onPacket(){},onAttempt(){}});
});