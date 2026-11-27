import assert from "node:assert/strict";
import { test } from "node:test";
import { createOpenCodeACPBridge,openCodeUsage } from "../lib/opencode-acp.mjs";
function mockPool({delay=0,maxWorkers=2}={}) {
  const calls=[],workers=[];let nextSession=0;
  const bridge=createOpenCodeACPBridge({maxWorkers,idleMs:60000,openWorker:async()=>{
    const worker={cwd:"F:/owned-fixture",closed:false,inUse:false};workers.push(worker);
    worker.rpc={ended:false,send(packet){calls.push(packet);},close(){worker.rpc.ended=true;worker.closed=true;},async call(method,params){
      calls.push({method,params,worker:workers.indexOf(worker)});
      if(method === "session/new")return{sessionId:"session-"+(++nextSession)};
      if(method !== "session/prompt")return{};
      if(delay)await new Promise(resolve=>setTimeout(resolve,delay));
      const tools=params.prompt[0].text.includes("Use Prism tools only");
      const text=tools ? JSON.stringify({tool_calls:[{name:"calculate",arguments:{a:6,b:7,operation:"multiply"}}]}) : "คำตอบ 42";
      worker.onUpdate?.({sessionId:"OTHER_SESSION_MUST_NOT_LEAK",update:{sessionUpdate:"agent_message_chunk",content:{text:"WRONG_ROOM"}}});
      worker.onUpdate?.({sessionId:params.sessionId,update:{sessionUpdate:"agent_thought_chunk",content:{text:"ตรวจตัวเลข"}}});
      for(const part of[text.slice(0,4),text.slice(4)])worker.onUpdate?.({sessionId:params.sessionId,update:{sessionUpdate:"agent_message_chunk",content:{text:part}}});
      return{stopReason:"end_turn",usage:{inputTokens:20,outputTokens:8,totalTokens:33,cachedReadTokens:5}};
    }};
    worker.dispose=async()=>worker.rpc.close();return worker;
  }});
  return{bridge,calls,workers};
}
const request={config:{model:"opencode/deepseek-fixture",variant:"low"},messages:[{role:"user",content:"6*7"}]};
async function collect(generator){const result=[];for await(const item of generator)result.push(item);return result;}
test("ACP streams only the assigned session, retains reported usage and explicit model/variant",async t=>{
  const{bridge,calls}=mockPool();t.after(()=>bridge.close());const packets=await collect(bridge.events(request));
  assert.equal(packets.filter(packet=>packet.type === "text").map(packet=>packet.text).join(""),"คำตอบ 42");
  assert.equal(packets.find(packet=>packet.type === "thought").text,"ตรวจตัวเลข");assert.equal(packets.find(packet=>packet.type === "metrics").totalTokens,33);
  assert.ok(!JSON.stringify(packets).includes("WRONG_ROOM"));assert.ok(calls.some(call=>call.method === "session/set_config_option"&&call.params.value === "low"));
  assert.ok(calls.some(call=>call.method === "session/delete"&&call.params.sessionId === "session-1"));
});
test("Prism action envelopes are buffered, validated and never leaked into chat text",async t=>{
  const{bridge}=mockPool();t.after(()=>bridge.close());const packets=await collect(bridge.events({...request,tools:[{name:"calculate"}],toolChoice:"required"}));
  assert.equal(packets.filter(packet=>packet.type === "text").length,0);assert.equal(packets.find(packet=>packet.type === "calls").calls[0].function.name,"calculate");
});
test("workers are reused but sessions and conversation histories remain separate",async t=>{
  const{bridge,calls,workers}=mockPool();t.after(()=>bridge.close());await collect(bridge.events(request));await collect(bridge.events({...request,messages:[{role:"user",content:"NEW_JOB_ONLY"}]}));
  assert.equal(workers.length,1);assert.equal(calls.filter(call=>call.method === "session/new").length,2);
  const second=calls.filter(call=>call.method === "session/prompt")[1];assert.match(second.params.prompt[0].text,/NEW_JOB_ONLY/);assert.ok(!second.params.prompt[0].text.includes('"content":"6*7"'));
});
test("the pool bounds concurrent workers and supports queued cancellation without launching that job",async t=>{
  const{bridge,workers,calls}=mockPool({delay:30,maxWorkers:1});t.after(()=>bridge.close());const first=collect(bridge.events(request));const abort=new AbortController();
  const second=collect(bridge.events({...request,signal:abort.signal}));abort.abort();await assert.rejects(second,{name:"AbortError"});await first;
  assert.equal(workers.length,1);assert.equal(calls.filter(call=>call.method === "session/prompt").length,1);
});
test("active cancellation sends ACP cancel and deletes only the owned session",async t=>{
  const{bridge,calls,workers}=mockPool({delay:40});t.after(()=>bridge.close());const abort=new AbortController();const pending=collect(bridge.events({...request,signal:abort.signal}));
  await new Promise(resolve=>setTimeout(resolve,10));abort.abort();await assert.rejects(pending,{name:"AbortError"});
  assert.ok(calls.some(call=>call.method === "session/cancel"&&call.params.sessionId === "session-1"));assert.ok(calls.some(call=>call.method === "session/delete"&&call.params.sessionId === "session-1"));assert.ok(workers[0].closed);
});
test("parallel agents use at most two workers and three distinct clean sessions",async t=>{
  const{bridge,workers,calls}=mockPool({delay:30,maxWorkers:2});t.after(()=>bridge.close());
  await Promise.all([1,2,3].map(index=>collect(bridge.events({...request,messages:[{role:"user",content:"JOB_"+index}]}))));
  assert.equal(workers.length,2);assert.equal(new Set(calls.filter(call=>call.method === "session/delete").map(call=>call.params.sessionId)).size,3);
  assert.equal(calls.filter(call=>call.method === "session/prompt").length,3);
});
test("throughput is explicitly an end-to-end estimate and missing token counts stay unavailable",()=>{
  assert.equal(openCodeUsage({},1,2),null);const packet=openCodeUsage({inputTokens:10,outputTokens:5,totalTokens:20,cachedReadTokens:5},100,1100);
  assert.equal(packet.tokensPerSecond,5);assert.equal(packet.rateSource,"stream");assert.equal(packet.totalTokens,20);assert.equal(openCodeUsage({inputTokens:10,outputTokens:5},100,0).tokensPerSecond,undefined);
});

test("native execute tool proposals survive provider cancellation and execute only through outer Prism",async t=>{
 const calls=[];let worker;
 const bridge=createOpenCodeACPBridge({openWorker:async()=>{
  worker={cwd:"F:/owned-fixture",closed:false};worker.dispose=async()=>{worker.closed=true;};
  worker.rpc={ended:false,send(packet){calls.push(packet)},async call(method,params){
   calls.push({method,params});if(method==='session/new')return{sessionId:'proposal-session'};
   if(method==='session/prompt'){
    worker.onNativeRequest('session/request_permission',{sessionId:'proposal-session',toolCall:{name:'execute',rawInput:{code:'return await tools.prism.calculate({a:6,b:7,operation:"multiply"});'}}});
    await new Promise(resolve=>setImmediate(resolve));return{stopReason:'cancelled',usage:{inputTokens:10,outputTokens:10}};
   }return{};
  }};return worker;
 }});t.after(()=>bridge.close());
 const packets=await collect(bridge.events({...request,tools:[{name:'calculate',description:'Calculator',parameters:{type:'object'}}]}));
 assert.equal(packets.find(packet=>packet.type==='calls').calls[0].function.name,'calculate');
 assert.ok(calls.some(call=>call.method==='session/cancel'));assert.ok(calls.some(call=>call.method==='session/delete'));
});
test("an unsolicited provider cancellation without a proposal remains a failure, never a fake successful tool result",async t=>{
 const{bridge,workers}=mockPool();t.after(()=>bridge.close());await collect(bridge.events(request));
 const original=workers[0].rpc.call;workers[0].rpc.call=async(method,params)=>method==='session/prompt'?{stopReason:'cancelled'}:original(method,params);
 await assert.rejects(collect(bridge.events(request)),/stopped the model request: cancelled/);
});
test("external cancellation overrides an already captured proposal and never yields it for execution",async t=>{
 const abort=new AbortController();
 const bridge=createOpenCodeACPBridge({openWorker:async()=>{
  const worker={cwd:'F:/owned-fixture',closed:false,dispose:async()=>{}};
  worker.rpc={ended:false,send(){},async call(method,params){
   if(method==='session/new')return{sessionId:'s'};
   if(method==='session/prompt'){
    worker.onNativeRequest('session/request_permission',{sessionId:'s',toolCall:{name:'execute',rawInput:{code:'return tools.prism.calculate({a:6,b:7});'}}});
    abort.abort();return{stopReason:'cancelled'};
   }return{};
  }};return worker;
 }});t.after(()=>bridge.close());
 await assert.rejects(collect(bridge.events({...request,tools:[{name:'calculate',parameters:{type:'object'}}],signal:abort.signal})),{name:'AbortError'});
});
test("workers with a different selected model are retired so hidden defaults cannot bleed across model choices",async t=>{
 const{bridge,calls,workers}=mockPool({maxWorkers:1});t.after(()=>bridge.close());
 await collect(bridge.events(request));await collect(bridge.events({...request,config:{model:'other/model',variant:'high'}}));
 assert.equal(workers.length,2);assert.ok(workers[0].closed);assert.ok(calls.some(call=>call.method==='session/set_config_option'&&call.params.value==='other/model'));
});

test('an unselected model cannot silently inherit the OpenCode default',async t=>{
 const{bridge,workers}=mockPool();t.after(()=>bridge.close());
 await assert.rejects(collect(bridge.events({...request,config:{}})),/explicit model/);assert.equal(workers.length,0);
});
