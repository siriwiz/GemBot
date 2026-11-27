import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {randomUUID} from "node:crypto";
import {mkdtemp,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {setTimeout as delay} from "node:timers/promises";
const base=(process.env.PRISM_TEST_URL||"http://127.0.0.1:3213")+"/api/agent";
const tool=(name,args)=>({tool_calls:[{index:0,id:randomUUID(),type:"function",function:{name,arguments:JSON.stringify(args)}}]});
test("Room completion uses actual verification and delivers a team chart summary",{timeout:90000},async t=>{
 const errors=[],results=[];let rewrites=0;
 const report={title:"Team delivery",chart:{type:"bar",labels:["A","B"],series:[{label:"Sales",values:[10,20]}]}};
 const server=createServer(async(req,res)=>{try{
  let raw="";for await(const chunk of req)raw+=chunk;
  const {messages,tools=[],model}=JSON.parse(raw);const outcomes=messages.filter(m=>m.role==="tool").map(m=>JSON.parse(m.content));let delta;
  if(messages[0].content.startsWith("Rewrite the supplied answer")){rewrites++;delta={content:"แก้ไขแล้วครับ ผลตรวจยังไม่ผ่าน ต้องตรวจต่อ"};}
  else if(model==="LANG"){delta={content:"この結果から重要な事実が判明しました。チェックの原因を修正します。"};}
  else if(model==="CHILD"){
   delta=tool("create_chart_report",{report:JSON.stringify(report)});
  }else if(model==="TEAM"){
   if(!outcomes.length)delta=tool("tell_agent",{agent:"builder",message:"สร้างกราฟแท่งจากข้อมูล A 10 B 20 ชื่อ Team delivery"});
   else {assert.equal(tools.length,0,"A delivered handoff goes straight to final prose, without republishing");delta={content:"@Code Studio ส่งกราฟ Team delivery แล้วครับ A 10 และ B 20"};}
  }else{
   const script=model==="REPAIR"?"repair.cjs":"failed.cjs";
   if(!outcomes.length)delta=tool("run_node_check",{path:script});
   else if(model==="REPAIR"&&outcomes.length===1&&!messages.some(m=>m.role==="user"&&m.content.startsWith("This task requires an actual project check")))delta={content:"พบจุดแก้แล้ว แต่ให้ผู้ใช้แก้เองครับ"};
   else if(model==="REPAIR"&&!outcomes.some(o=>o.exitCode===0)){
    if(outcomes.length===1)delta=tool("read_file",{path:script});
    else if(outcomes.length===2)delta=tool("apply_patch",{path:script,edits:[{before:"equal(1,2)",after:"equal(1,1)"}]});
    else delta=tool("run_node_check",{path:script});
   }else delta={content:model==="REPAIR"?"แก้ไขและรันตรวจผ่านแล้วครับ":"ยังตรวจไม่ผ่านครับ"};
  }
  res.writeHead(200,{"Content-Type":"text/event-stream"});res.end("data: "+JSON.stringify({choices:[{delta}]})+"\n\ndata: [DONE]\n\n");
 }catch(error){errors.push(error.message);res.writeHead(500);res.end("Fixture failed");}});
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const folder=await mkdtemp(path.join(tmpdir(),"prism-delivery-"));
 const config=model=>({provider:"custom",url:`http://127.0.0.1:${server.address().port}/v1`,model});
 for(const scenario of ["FAIL","REPAIR","TEAM","LANG"]){await t.test(scenario,async()=>{
  const owner=randomUUID(),id=randomUUID();let state;
  const agent={id:"prism",handle:"prism",name:"Prism Assistant",prompt:"Complete the current task using evidence.",memory:"off",localAccess:"terminal"};
  const builder={agent:{...agent,id:"builder",handle:"builder",name:"Code Studio"},config:config("CHILD")};
  const api=async(operation,fields={})=>{const r=await fetch(base,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"run_center",operation,owner,id,...fields}),signal:AbortSignal.timeout(18000)});const data=await r.json();assert.ok(r.ok,data.error);return data;};
  try{
   if(["FAIL","REPAIR"].includes(scenario))await writeFile(path.join(folder,scenario==="REPAIR"?"repair.cjs":"failed.cjs"),"require('node:assert/strict').equal(1,2);");
   const prompt=scenario==="TEAM"?"ช่วยกันสร้างกราฟแท่ง A 10 B 20 ให้ builder ทำกราฟ และสรุปผลให้ด้วย":scenario==="LANG"?"อธิบายงานนี้เป็นภาษาไทยหน่อย":"สร้าง html และตรวจเช็คด้วย";
   state=(await api("start",{agent,config:config(scenario),room:{id:randomUUID(),title:"Delivery fixture",mode:["FAIL","REPAIR"].includes(scenario)?"local":"chat",projectFolder:folder},roomSection:"rooms",roomAgents:scenario==="TEAM"?[builder]:[],participants:[agent,builder.agent],history:[{id:randomUUID(),role:"user",content:prompt,at:Date.now()}],builtins:true,memoryLearning:false,thinking:"none"})).run;
   for(let n=0;["running","queued","approval"].includes(state.status);n++){
    assert.ok(n<160,"fixture timed out");if(state.pending)await api("decide",{approvalId:state.pending.id,approved:true});await delay(70);state=(await api("get")).run;
   }
   if(scenario==="FAIL"){assert.equal(state.status,"unverified");assert.equal(state.teamPlan.tasks[0].status,"unverified");assert.equal(state.answer.outcome.exitCode,1);}
   else if(scenario==="REPAIR"){assert.equal(state.status,"completed",state.error);assert.ok(state.answer.events.some(e=>e.tool==="run_node_check"&&e.exitCode===0));}
   else if(scenario==="TEAM"){assert.equal(state.status,"completed",state.error);assert.match(state.answer.content,/@builder/u);assert.doesNotMatch(state.answer.content,/@Code Studio/u);assert.equal(state.documents.length,1);assert.equal(state.answer.events.filter(e=>e.tool==="create_chart_report").length,0);}
   else{assert.equal(state.status,"completed",state.error);assert.match(state.answer.content,/แก้ไข/u);assert.doesNotMatch(state.answer.content,/[\u3040-\u30ff]/u);assert.equal(rewrites,1);}
   results.push({scenario,status:state.status,tools:state.answer.events.length,passed:true});
  }finally{if(state&&["running","queued","approval"].includes(state.status))await api("stop").catch(()=>{});}
 });}
 assert.deepEqual(errors,[]);await writeFile(new URL("../release/room-delivery-integration.json",import.meta.url),JSON.stringify({externalModelCalls:0,source:"Scripted local providers through Preview runtime",results},null,2));
});
