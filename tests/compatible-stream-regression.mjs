import {test} from 'node:test';import assert from 'node:assert/strict';
import {reasoningParameters,reasoningProtocol,thinkingChoices,compatibleSettings,capabilityMatches} from '../lib/compatible-model.mjs';
import {reasoningText,reasoningDecoder,streamMeter,streamCompatible} from '../lib/compatible-stream.mjs';
import {checkCompatibleModel} from '../lib/compatible-probe.mjs';
import {responseMetrics,streamCompletion} from '../lib/pipeline.js';
const base={provider:'custom',url:'http://127.0.0.1:8999/v1',model:'Qwen3-test'};
const sse=packets=>new Response(packets.map(p=>'data: '+JSON.stringify(p)+'\n\n').join('')+'data: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}});
const nd=packets=>new Response(packets.map(p=>JSON.stringify(p)+'\n').join(''),{headers:{'content-type':'application/x-ndjson'}});
const collect=async gen=>{const out=[];for await(const p of gen)out.push(p);return out};

test('Thinking protocols map on/off correctly; unknown APIs receive no speculative flags',()=>{
 assert.deepEqual(reasoningParameters(base,'high'),{});assert.equal(reasoningProtocol(base),null);
 assert.deepEqual(reasoningParameters({...base,reasoningMode:'qwen'},'none'),{enable_thinking:false});
 assert.deepEqual(reasoningParameters({...base,reasoningMode:'template'},'medium'),{chat_template_kwargs:{enable_thinking:true}});
 assert.deepEqual(reasoningParameters({...base,reasoningMode:'effort'},'high'),{reasoning_effort:'high'});
 assert.deepEqual(reasoningParameters({...base,reasoningMode:'openrouter'},'none'),{reasoning:{enabled:false}});
 assert.equal(thinkingChoices({...base,reasoningMode:'qwen'}).length,2);assert.equal(thinkingChoices({...base,reasoningMode:'effort'}).length,4);
});
test('verified capability settings survive sanitization only for the tested model/URL/protocol',()=>{
 const cap={model:base.model,url:base.url,protocol:'qwen',checkedAt:123,controlVerified:true,thinkingText:true,private:'secret'};
 const config={...base,capabilities:cap};assert.equal(reasoningProtocol(config),'qwen');assert.equal(compatibleSettings(config).capabilities.private,undefined);
 assert.equal(capabilityMatches({...config,model:'other'}),false);assert.equal(capabilityMatches({...config,url:base.url+'/other'}),false);assert.equal(capabilityMatches({...config,reasoningMode:'template'}),false);assert.equal(reasoningProtocol({...config,capabilities:{...cap,controlVerified:false}}),null);
});
test('split think tags are parsed while ordinary literal examples and encrypted details remain untouched',()=>{
 const d=reasoningDecoder(),out=[...d.push('<thi'),...d.push('nk>analysis</thi'),...d.push('nk>Final answer'),...d.push('',true)];
 assert.equal(out.filter(p=>p.type==='thought').map(p=>p.text).join(''),'analysis');assert.equal(out.filter(p=>p.type==='text').map(p=>p.text).join(''),'Final answer');
 const plain=reasoningDecoder();assert.equal(plain.push('Example: <think>literal</think>')[0].type,'text');
 assert.equal(reasoningText({reasoning_content:'one',reasoning:'duplicate',reasoning_details:[{text:'duplicate'}]}),'one');assert.equal(reasoningText({reasoning_details:[{type:'reasoning.encrypted',data:'SECRET',text:'SECRET'},{type:'reasoning.text',text:'visible'}]}),'visible');
});
test('live estimates never masquerade as usage counts; reported timings take priority',()=>{
 let time=0;const m=streamMeter({now:()=>time});time=100;m.output('abcd');time=600;m.output('efghij');
 const estimated=m.metrics();assert.equal(estimated.tokensPerSecond,8);assert.equal(estimated.rateSource,'estimated');assert.equal(estimated.completionTokens,undefined);assert.equal(responseMetrics(500,[estimated]).completionTokens,undefined);
 m.update({usage:{completion_tokens:20,prompt_tokens:5}});assert.equal(m.metrics().tokensPerSecond,40);assert.equal(m.metrics().rateSource,'stream');m.update({timings:{predicted_per_second:77.5,predicted_ms:1000}});assert.equal(m.metrics().tokensPerSecond,77.5);assert.equal(m.metrics().rateSource,'provider');
});
test('Compatible API streams thought, live metrics and final usage without imposing a chat output cap',async()=>{
 const requests=[];let time=0;
 const out=await collect(streamCompatible({config:{...base,reasoningMode:'qwen'},messages:[{role:'user',content:'fixture'}],reasoningEffort:'high',signal:new AbortController().signal,now:()=>time+=300,requestCompletion:async p=>{requests.push(p);return sse([{choices:[{delta:{reasoning_content:'plan'}}]},{choices:[{delta:{content:'answer'}}]},{choices:[],usage:{prompt_tokens:10,completion_tokens:8,total_tokens:18}}]);}}));
 assert.equal(requests[0].enable_thinking,true);assert.deepEqual(requests[0].stream_options,{include_usage:true});assert.equal(requests[0].max_tokens,undefined);assert.ok(out.some(p=>p.type==='thought'));assert.ok(out.filter(p=>p.type==='metrics').length>=2);assert.equal(out.filter(p=>p.type==='metrics').at(-1).completionTokens,8);assert.equal(out.at(-1).type,'done');
});
test('usage option fallback is specific, bounded and preserves required tool constraints',async()=>{
 const requests=[];const out=await collect(streamCompatible({config:base,messages:[{role:'user',content:'fixture'}],tools:[{name:'calculate',parameters:{type:'object'}}],toolChoice:'required',requestCompletion:async p=>{requests.push(p);return requests.length===1?new Response(JSON.stringify({error:{message:'Unknown parameter: stream_options'}}),{status:400}):sse([{choices:[{delta:{content:'ok'}}]}]);}}));
 assert.equal(requests.length,2);assert.equal(requests[1].stream_options,undefined);assert.equal(requests[1].tool_choice,'required');assert.deepEqual(requests[1].tools,requests[0].tools);assert.equal(out.filter(p=>p.type==='metrics').at(-1).streamUsageSupported,false);
});
test('unrelated failures are not retried or leaked',async()=>{
 let calls=0;await assert.rejects(()=>collect(streamCompatible({config:base,messages:[{role:'user',content:'fixture'}],requestCompletion:async()=>{calls++;return new Response(JSON.stringify({error:{message:'PRIVATE_SECRET_397 request exceeds the context window'}}),{status:400})}})),e=>e.message.includes('context window')&&!e.message.includes('PRIVATE_SECRET'));assert.equal(calls,1);
});
test('a capability check verifies behavior rather than only accepting a parameter',async()=>{
 const requests=[];
 const send=async req=>{if(req.action==="models")return {};requests.push(req);return nd([...(req.reasoningEffort!=='none'?[{type:'thought',text:'model reasoning'}]:[]),{type:'text',text:'576'},{type:'metrics',completionTokens:5,transport:'sse',streamUsageSupported:true},{type:'done'}]);};
 const result=await checkCompatibleModel({config:base,send});assert.equal(requests.length,2);assert.equal(result.controlVerified,true);assert.equal(result.thinkingText,true);assert.equal(reasoningProtocol({...base,capabilities:result}),'qwen');
 const ignored=await checkCompatibleModel({config:base,send:async()=>nd([{type:'thought',text:'always on'},{type:'text',text:'576'},{type:'done'}])});assert.equal(ignored.controlVerified,false);assert.equal(reasoningProtocol({...base,capabilities:ignored}),null);
});
test('Qwen checks fall back to the chat-template dialect only on a rejected Thinking parameter',async()=>{
 const calls=[];const result=await checkCompatibleModel({config:base,send:async req=>{if(req.action==="models")return {};calls.push(req);if(req.config.reasoningMode==='qwen')return nd([{type:'error',error:'Model provider returned HTTP 400. The endpoint rejected this Thinking parameter.'}]);return nd([...(req.reasoningEffort!=='none'?[{type:'thought',text:'on'}]:[]),{type:'text',text:'576'},{type:'done'}]);}});assert.equal(result.protocol,'template');assert.equal(result.controlVerified,true);assert.equal(calls.length,3);
});
test('pipeline forwards live metrics and retains final counts once',async()=>{
 const live=[],attempts=[];await streamCompletion({body:{config:base,messages:[{role:'user',content:'fixture'}]},api:async()=>nd([{type:'metrics',tokensPerSecond:3,rateSource:'estimated'},{type:'text',text:'ok'},{type:'metrics',completionTokens:5,tokensPerSecond:10,rateSource:'stream'},{type:'done'}]),onPacket(){},onMetrics:m=>live.push(m),onAttempt:m=>attempts.push(m)});assert.equal(live.length,2);assert.equal(attempts.length,1);assert.equal(attempts[0].completionTokens,5);
});
test('gateway repeated full names assemble into one exact tool call with unchanged Thai arguments',async()=>{
 const tools=[{name:'run_command',parameters:{type:'object'}}];
 const chunks=['{"command":"Write-Output ', '\\"ทดสอบ\\"', '"}'];
 const packets=chunks.map((arguments_,index)=>({choices:[{delta:{tool_calls:[{index:0,...(index===0?{id:'gateway_call'}:{}),function:{name:'run_command',arguments:arguments_}}]}}]}));
 const out=await collect(streamCompatible({config:base,messages:[],tools,requestCompletion:async()=>sse(packets)}));
 const calls=out.find(packet=>packet.type==='calls').calls;
 assert.equal(calls.length,1);assert.equal(calls[0].id,'gateway_call');
 assert.equal(calls[0].function.name,'run_command');
 assert.equal(JSON.parse(calls[0].function.arguments).command,'Write-Output "ทดสอบ"');
});

test('standard fragmented names, repeated characters and literal argument fragments remain lossless',async()=>{
 for(const [name,chunks] of [['run_command',['run_','command']],['aaaa',['a','a','a','a']]]){
  const arguments_=['{"text":"','ha','ha','","number":','1','1','}'];
  const count=Math.max(chunks.length,arguments_.length);
  const packets=Array.from({length:count},(_,i)=>({choices:[{delta:{tool_calls:[{index:0,function:{name:chunks[i]||'',arguments:arguments_[i]||''}}]}}]}));
  const out=await collect(streamCompatible({config:base,messages:[],tools:[{name}],requestCompletion:async()=>sse(packets)}));
  const call=out.find(p=>p.type==='calls').calls[0];assert.equal(call.function.name,name);
  assert.deepEqual(JSON.parse(call.function.arguments),{text:'haha',number:11});
 }
});

test('cumulative name and argument snapshots are recognized without concatenating whole JSON objects',async()=>{
 const frames=[['r','{'],['run_','{"command":'],['run_command','{"command":"echo hello"}'],['run_command','{"command":"echo hello"}']];
 const out=await collect(streamCompatible({config:base,messages:[],tools:[{name:'run_command'}],requestCompletion:async()=>sse(frames.map(([name,args])=>({choices:[{delta:{tool_calls:[{index:0,id:'same',function:{name,arguments:args}}]}}]})))}));
 const calls=out.find(p=>p.type==='calls').calls;assert.equal(calls.length,1);assert.equal(calls[0].function.name,'run_command');assert.deepEqual(JSON.parse(calls[0].function.arguments),{command:'echo hello'});
});

test('index-less tool frames use stable IDs and retain parallel calls independently',async()=>{
 const packets=[
  {choices:[{delta:{tool_calls:[{id:'a',function:{name:'calculate',arguments:'{"a":'}},{id:'b',function:{name:'current_time',arguments:'{"timezone":'}}]}}]},
  {choices:[{delta:{tool_calls:[{id:'b',function:{name:'current_time',arguments:'"UTC"}'}}]}}]},
  {choices:[{delta:{tool_calls:[{id:'a',function:{name:'calculate',arguments:'17,"b":13,"operation":"multiply"}'}}]}}]},
 ];
 const out=await collect(streamCompatible({config:base,messages:[],tools:[{name:'calculate'},{name:'current_time'}],requestCompletion:async()=>sse(packets)}));
 const calls=out.find(p=>p.type==='calls').calls;assert.equal(calls.length,2);
 assert.equal(calls.find(call=>call.id==='a').function.name,'calculate');assert.equal(JSON.parse(calls.find(call=>call.id==='a').function.arguments).a,17);
 assert.deepEqual(JSON.parse(calls.find(call=>call.id==='b').function.arguments),{timezone:'UTC'});
});

test('an omitted index and ID for one continuing call does not create a new call for every frame',async()=>{
 const out=await collect(streamCompatible({config:base,messages:[],tools:[{name:'calculate'}],requestCompletion:async()=>sse([
  {choices:[{delta:{tool_calls:[{function:{name:'calculate',arguments:'{"a":17,'}}]}}]},
  {choices:[{delta:{tool_calls:[{function:{name:'calculate',arguments:'"b":13,"operation":"multiply"}'}}]}}]},
 ])}));
 const calls=out.find(p=>p.type==='calls').calls;assert.equal(calls.length,1);assert.equal(calls[0].function.name,'calculate');assert.equal(JSON.parse(calls[0].function.arguments).b,13);
});

test('full message snapshots and structured object arguments work in SSE and JSON responses',async()=>{
 for(const json of [false,true]){
  const complete={choices:[{message:{tool_calls:[{id:'call',type:'function',function:{name:'run_command',arguments:{command:'echo hello'}}}]}}]};
  const out=await collect(streamCompatible({config:base,messages:[],tools:[{name:'run_command'}],requestCompletion:async()=>json?new Response(JSON.stringify(complete),{headers:{'content-type':'application/json'}}):sse([
   {choices:[{delta:{tool_calls:[{index:0,id:'call',function:{name:'run_',arguments:'{"command":'}}]}}]},complete,
  ])}));
  const calls=out.find(p=>p.type==='calls').calls;assert.equal(calls.length,1);assert.equal(calls[0].function.name,'run_command');assert.deepEqual(JSON.parse(calls[0].function.arguments),{command:'echo hello'});
 }
});

test('unknown names and truncated nested JSON are not guessed into executable operations',async()=>{
 const out=await collect(streamCompatible({config:base,messages:[],tools:[{name:'run_command'}],requestCompletion:async()=>sse([
  {choices:[{delta:{tool_calls:[{index:0,function:{name:'run_commandrun_command',arguments:'{"nested":'}}]}}]},
  {choices:[{delta:{tool_calls:[{index:0,function:{arguments:'{}'}}]}}]},
 ])}));
 const call=out.find(p=>p.type==='calls').calls[0];assert.equal(call.function.name,'run_commandrun_command');assert.throws(()=>JSON.parse(call.function.arguments));
});

test('repeated tool names do not inflate estimated generation token counts',async()=>{
 const run=async repeat=>{
  let time=0;
  return collect(streamCompatible({config:base,messages:[],tools:[{name:'calculate'}],now:()=>time+=200,requestCompletion:async()=>sse(['{"a":17,','"b":13,','"operation":"multiply"}'].map((args,i)=>({choices:[{delta:{tool_calls:[{index:0,function:{name:i===0||repeat?'calculate':'',arguments:args}}]}}]})))}));
 };
 const [standard,repeated]=await Promise.all([run(false),run(true)]);
 assert.equal(standard.filter(p=>p.type==='metrics').at(-1).estimatedCompletionTokens,repeated.filter(p=>p.type==='metrics').at(-1).estimatedCompletionTokens);
});


test('explicit parallel indices keep separate calls even when a gateway reuses an ID',async()=>{
 const out=await collect(streamCompatible({config:base,messages:[],tools:[{name:'calculate'}],requestCompletion:async()=>sse([
  {choices:[{delta:{tool_calls:[
   {index:0,id:'reused',function:{name:'calculate',arguments:'{"a":1,'}},
   {index:1,id:'reused',function:{name:'calculate',arguments:'{"a":2,'}},
  ]}}]},
  {choices:[{delta:{tool_calls:[
   {index:0,function:{arguments:'"b":3,"operation":"multiply"}'}},
   {index:1,function:{arguments:'"b":4,"operation":"multiply"}'}},
  ]}}]},
 ])}));
 const calls=out.find(p=>p.type==='calls').calls;
 assert.equal(calls.length,2);assert.notEqual(calls[0].id,calls[1].id);
 assert.deepEqual(calls.map(call=>JSON.parse(call.function.arguments).a),[1,2]);
 assert.deepEqual(calls.map(call=>JSON.parse(call.function.arguments).b),[3,4]);
});
