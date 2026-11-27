import test from "node:test";import assert from "node:assert/strict";import {createServer} from "node:http";import {randomUUID} from "node:crypto";import {setTimeout as delay} from "node:timers/promises";import {writeFile} from "node:fs/promises";
const base=(process.env.PRISM_TEST_URL||"http://127.0.0.1:3213")+"/api/agent";
test("self-contained auxiliary requests survive gateways that only follow the final message",{timeout:60000},async t=>{
 let childLanguageChecked=false;
 const errors=[],results=[],memoryCounts=new Map(),repairCounts=new Map();
 const server=createServer(async(req,res)=>{try{let raw="";for await(const chunk of req)raw+=chunk;const body=JSON.parse(raw),model=body.model,system=body.messages[0].content;let delta;
 if(system.startsWith("Extract at most three durable notes")){
  const payload=JSON.parse(body.messages.at(-1).content);assert.match(payload.task,/Return ONLY JSON/u);assert.match(payload.task,/support/u);assert.equal((body.tools||[]).length,0);assert.equal(body.max_tokens,undefined);
  const count=(memoryCounts.get(model)||0)+1;memoryCounts.set(model,count);
  if(model.startsWith("JSON_THOUGHT")&&(count===1||model==="JSON_THOUGHT_FAIL")){
   res.writeHead(200,{"Content-Type":"text/event-stream"});res.end("data: "+JSON.stringify({choices:[{delta:{reasoning_content:"Thinking without a final JSON reply"},finish_reason:"length"}],usage:{prompt_tokens:100,completion_tokens:1024,total_tokens:1124,completion_tokens_details:{reasoning_tokens:1024}}})+"\n\ndata: [DONE]\n\n");return;
  }
  const value={notes:[{kind:"preference",title:"รูปแบบคำตอบ",content:"ผู้ใช้ชอบคำตอบสั้น",tags:"รูปแบบ",basis:"user",support:"ฉันชอบคำตอบสั้น",evidence:[]}],instruction:""};
  delta={content:model==="JSON_ERROR"||model==="JSON_RETRY"&&count===1?"not valid JSON":JSON.stringify({answer:"```json\n"+JSON.stringify(value)+"\n```"})};
 }else if(system.startsWith("Rewrite the supplied answer")){
  const payload=JSON.parse(body.messages.at(-1).content);assert.match(payload.task,/requested response language/u);assert.equal((body.tools||[]).length,0);const count=(repairCounts.get(model)||0)+1;repairCounts.set(model,count);
  delta={content:model==="LANG_FRAGMENTS"?JSON.stringify({answer:JSON.stringify({translations:payload.fragments.map(item=>({id:item.id,text:"ผมไป"}))})}):model==="LANG_FAIL"||model==="LANG_LOOP"&&count<3?"工作已经完成并且验证成功。":model==="LANG_RETRY"&&count===1?"工作已经完成并且验证成功。":model==="LANG_EN"?"The requested explanation is ready.":payload.source.replace(/[\u4e00-\u9fff]+/gu,"ตรวจสอบแล้วครับ")};
 }else{
  assert.ok(body.messages.some(message=>message.role==="user"&&message.content?.includes("GemBot response contract")));
  if(model==="CHILD"){assert.match(body.messages.at(-1).content,/requested response language is Thai/u);childLanguageChecked=true;}
  if(model==="TEAM_ROOTLANG")delta=body.messages.some(m=>m.role==="tool")?{content:"ตรวจสอบแล้ว 585,000 บาท `check.cjs` https://example.org/result"}:{tool_calls:[{index:0,id:randomUUID(),type:"function",function:{name:"tell_agent",arguments:JSON.stringify({agent:"builder",message:"Explain the verified result in your own reply. Return the summary to the coordinator."})}}]};
  else delta={content:model.startsWith("JSON_")?"รับทราบครับ จะตอบสั้นตามที่คุณชอบ":model==="LANG_FRAGMENTS"?'ขอ我去ตรวจสอบข้อมูลก่อนนะครับ ยอดรวม 585,000 บาท `check.cjs` https://example.org/result':model==="LANG_EN"?"คำอธิบายที่ผู้ใช้ต้องการพร้อมแล้วครับ":'已经验证。总额 585,000 บาท。代码 `check.cjs`。 https://example.org/result'};
 }
 res.writeHead(200,{"Content-Type":"text/event-stream"});res.end("data: "+JSON.stringify({choices:[{delta}],usage:{prompt_tokens:50,completion_tokens:20,total_tokens:70}})+"\n\ndata: [DONE]\n\n");
 }catch(error){errors.push(error.message);res.writeHead(500);res.end("fixture failed");}});await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 for(const model of ["JSON_RETRY","JSON_WRAPPER","JSON_ERROR","JSON_THOUGHT_RETRY","JSON_THOUGHT_KNOWN","JSON_THOUGHT_FAIL","LANG_MARKERS","LANG_RETRY","LANG_FAIL","LANG_EN","LANG_FRAGMENTS","LANG_LOOP","TEAM_ROOTLANG"]){await t.test(model,async()=>{
  const owner=randomUUID(),id=randomUUID();const api=async(operation,fields={})=>{const r=await fetch(base,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"run_center",operation,owner,id,...fields}),signal:AbortSignal.timeout(10000)});const data=await r.json();assert.ok(r.ok,data.error);return data;};
  let run=(await api("start",{agent:{id:"prism",name:"GemBot Assistant",prompt:"Follow the task accurately.",memory:"auto"},room:{id:randomUUID(),title:"Auxiliary isolation test",mode:"chat"},config:{provider:"custom",model,...(model==="JSON_THOUGHT_KNOWN"?{reasoningMode:"effort"}:{}),url:`http://127.0.0.1:${server.address().port}/v1`},history:[{id:randomUUID(),role:"user",content:model.startsWith("JSON_")?"จากนี้ฉันชอบคำตอบสั้นภาษาไทย":model==="LANG_EN"?"Please explain the result in English":"อธิบายผลให้หน่อย",at:Date.now()}],roomAgents:model==="TEAM_ROOTLANG"?[{agent:{id:"builder",handle:"builder",name:"Builder",prompt:"Complete the assigned work.",memory:"off"},config:{provider:"custom",model:"CHILD",url:`http://127.0.0.1:${server.address().port}/v1`}}]:[],memoryLearning:model.startsWith("JSON_"),builtins:false,thinking:"none"})).run;
  for(let n=0;["queued","running","approval"].includes(run.status);n++){assert.ok(n<150);assert.ok(!run.pending);await delay(40);run=(await api("get")).run;}
  assert.equal(run.status,"completed",run.error);
  if(model.startsWith("JSON_")){const activity=run.learningActivity[0];if(["JSON_ERROR","JSON_THOUGHT_FAIL"].includes(model)){assert.equal(activity.reason,model==="JSON_ERROR"?"invalid_learning_reply":"reasoning_only");assert.equal(activity.attempts,2);assert.equal(run.learnedResults?.length||0,0);}else{assert.equal(activity.status,"extracted");assert.equal(run.learnedResults[0].notes.length,1);assert.equal(activity.attempts,model==="JSON_RETRY"||model.startsWith("JSON_THOUGHT")?2:1);if(model.startsWith("JSON_THOUGHT")){assert.equal(activity.recoveredFrom,"reasoning_only");assert.equal(memoryCounts.get(model),2);}}}
  else if(model==="LANG_FAIL"){assert.equal(run.answer.deliveryWarning.reason,"language_repair_failed");assert.equal(repairCounts.get(model),6);assert.equal(run.answer.deliveryRepair.stopReason,"attempt_limit");assert.equal(run.answer.deliveryRepair.attempts.length,6);}
  else if(model==="LANG_EN"){assert.match(run.answer.content,/requested explanation/u);assert.ok(!run.answer.deliveryWarning);}
  else{assert.match(run.answer.content,/585,000/u);assert.match(run.answer.content,/`check.cjs`/u);assert.match(run.answer.content,/https:\/\/example.org\/result/u);assert.doesNotMatch(run.answer.content,/[\u4e00-\u9fff]|⟦GEM_/u);assert.ok(!run.answer.deliveryWarning);if(model==="LANG_RETRY")assert.equal(repairCounts.get(model),2);}
  if(model==="LANG_FRAGMENTS"){assert.equal(repairCounts.get(model),1);assert.equal(run.answer.deliveryRepair.attempts[0].mode,"fragments");assert.equal(run.answer.deliveryRepair.status,"repaired");}
  if(model==="LANG_LOOP"){assert.equal(repairCounts.get(model),3);assert.equal(run.answer.deliveryRepair.status,"repaired");assert.equal(run.answer.deliveryRepair.attempts[1].repeated,true);}
  if(model.startsWith("JSON_THOUGHT")){const usage=run.usage.filter(item=>item.purpose==="memory");assert.equal(usage.length,2);assert.equal(usage[0].reasoningTokens,1024);assert.equal(usage[0].completionTokens,1024);}
  if(model==="TEAM_ROOTLANG"){assert.equal(childLanguageChecked,true);assert.equal(run.teamPlan.tasks.length,2);}
  if(model==="JSON_THOUGHT_RETRY")await writeFile(new URL("../release/memory-language-receipt-fixture.json",import.meta.url),JSON.stringify(run,null,2));
  results.push({model,status:run.status,passed:true});
 });}
 assert.deepEqual(errors,[]);await writeFile(new URL("../release/memory-language-integration.json",import.meta.url),JSON.stringify({results,externalModelCalls:0,source:"Scripted gateway following self-contained final user messages via actual Preview runtime"},null,2));
});
