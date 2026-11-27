import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, access } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { test } from "node:test";
import { conversationWorkspace } from "../lib/conversation-workspace.mjs";
import { activityPhase } from "../lib/activity-phase.mjs";

test("workspace capabilities follow the connected folder while Pentest stays scoped", () => {
 assert.equal(conversationWorkspace({mode:"chat",direct:true,projectFolder:" F:/workspace "}).mode,"local");
 assert.equal(conversationWorkspace({mode:"local",projectFolder:""}).mode,"chat");
 assert.equal(conversationWorkspace({mode:"pentest",projectFolder:"F:/workspace"}).mode,"pentest");
 assert.equal(activityPhase("อ่านเอกสาร · thinking"),"thinking");
});

test("shared approval mode covers Chats and DMs, toggles live work, persists and respects access",{timeout:70000},async t=>{
 let releaseSecond,server;const errors=[];
 const mock=createServer(async(req,res)=>{try{
  let raw="";for await(const chunk of req)raw+=chunk;const body=JSON.parse(raw);
  const user=body.messages.findLast(message=>message.role==="user"&&/UNIFIED_[A-Z]+/.test(message.content))?.content||"";
  const results=body.messages.filter(message=>message.role==="tool").map(message=>JSON.parse(message.content));
  const call=(name,args)=>({tool_calls:[{index:0,id:randomUUID(),type:"function",function:{name,arguments:JSON.stringify(args)}}]});
  const send=delta=>{res.writeHead(200,{"content-type":"text/event-stream"});res.end("data: "+JSON.stringify({choices:[{delta}]})+'\n\ndata: {"choices":[],"usage":{"prompt_tokens":10,"completion_tokens":10,"total_tokens":20}}\n\ndata: [DONE]\n\n');};
  if(user.startsWith("UNIFIED_CHAIN")){
   if(!results.length)send(call("create_file",{path:"chain-first.txt",content:"FIRST"}));
   else if(results.length===1)releaseSecond=()=>send(call("create_file",{path:"chain-second.txt",content:"SECOND"}));
   else send({content:"สร้างไฟล์ทั้งสองแล้วครับ"});
  }else if(user.startsWith("UNIFIED_HANDOFF"))send(results.length?{content:"ผู้ตรวจยืนยัน 42 แล้วครับ"}:call("tell_agent",{agent:"@reviewer",message:"UNIFIED_REVIEW ตรวจว่าค่า 42 ตรงกับโจทย์"}));
  else if(user.startsWith("UNIFIED_REVIEW"))send({content:"ยืนยันค่า 42 ครับ"});
  else if(results.length)send({content:results.at(-1).error?"ติดข้อจำกัดตามสิทธิ์ครับ":"สร้างงานเรียบร้อยครับ"});
  else if(user.startsWith("UNIFIED_ESCAPE"))send(call("create_file",{path:"../escaped-380.txt",content:"MUST_NOT_WRITE"}));
  else {const folder=/FOLDER=([\w-]+)/.exec(user)?.[1]||"work";send(call("create_project_files",{path:folder,files:[{name:"index.html",content:"<!doctype html><title>Unified chat</title><h1>VERIFIED_380</h1>"}]}));}
 }catch(error){errors.push(error.message);res.writeHead(502);res.end("Fixture assertion failed");}});
 await new Promise(resolve=>mock.listen(0,"127.0.0.1",resolve));t.after(()=>{mock.closeAllConnections();mock.close();});
 const probe=createServer();await new Promise(resolve=>probe.listen(0,"127.0.0.1",resolve));const port=probe.address().port;await new Promise(resolve=>probe.close(resolve));
 const base="http://127.0.0.1:"+port+"/api/agent",data=await mkdtemp(path.join(tmpdir(),"prism-global-policy-380-")),folder=await mkdtemp(path.join(tmpdir(),"prism-unified-work-380-"));
 const owner=randomUUID(),other=randomUUID(),config={provider:"strata",url:"http://127.0.0.1:"+mock.address().port+"/v1",model:"unified-fixture"};
 const agent={id:"builder",handle:"builder",name:"Builder",prompt:"ทำงานตามโจทย์",localAccess:"terminal",memory:"off",toolAccess:"all"};
 async function startServer(){server=spawn(process.execPath,[".next/standalone/server.js"],{env:{...process.env,HOSTNAME:"127.0.0.1",PORT:String(port),PRISM_RUN_DATA:data,PRISM_DESKTOP_SECRET:"",PRISM_REMOTE:"0"},stdio:"ignore",windowsHide:true});for(let i=0;i<60;i++){if(await fetch(base).then(r=>r.ok,()=>false))return;await delay(250);}throw new Error("Server did not start");}
 async function stopServer(){if(server&&!server.killed){const done=new Promise(resolve=>server.once("exit",resolve));server.kill();await done;}}
 t.after(stopServer);await startServer();
 async function api(operation,fields={},who=owner){const response=await fetch(base,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action:"run_center",operation,owner:who,...fields})});const result=await response.json();assert.ok(response.ok,result.error);return result;}
 const request=(prompt,extra={})=>({id:randomUUID(),agent,config,thinking:"none",room:{id:randomUUID(),title:"Unified fixture",kind:"chat",direct:true,mode:"chat",projectFolder:folder},roomSection:"agent-chats",builtins:false,memoryLearning:false,connectors:[],memories:[],skills:[],history:[{id:randomUUID(),role:"user",content:prompt,at:Date.now()}],...extra});
 async function finish(id,expected="completed",who=owner){for(let i=0;i<130;i++){const {run}=await api("get",{id},who);if(!["queued","running"].includes(run.status)){assert.equal(run.status,expected,run.error);return run;}await delay(90);}throw new Error("Run did not finish");}
 await t.test("A late browser initialization cannot overwrite an explicit approval choice",async()=>{
  const bootstrapOwner=randomUUID();await api("set_approval_mode",{mode:"auto",initialize:true},bootstrapOwner);
  await api("set_approval_mode",{mode:"ask"},bootstrapOwner);
  assert.equal((await api("set_approval_mode",{mode:"auto",initialize:true},bootstrapOwner)).approval.mode,"ask");
 });
 await t.test("Auto is global across a DM and a normal Chat with linked folders",async()=>{
  await api("set_approval_mode",{mode:"auto"});
  for(const [name,direct] of [["dm-work",true],["chat-work",false]]){
   const input=request("UNIFIED_CREATE FOLDER="+name);input.room.direct=direct;await api("start",input);const run=await finish(input.id);
   assert.equal(run.room.mode,"local");assert.ok(run.answer.events.some(event=>event.approval?.automatic));assert.equal(run.pending,null);
   assert.match(await readFile(path.join(folder,name,"index.html"),"utf8"),/VERIFIED_380/);
  }
 });
 await t.test("Ask takes effect on the next action; turning Auto on releases the current approval",async()=>{
  const input=request("UNIFIED_CHAIN");await api("start",input);
  for(let i=0;i<100&&!releaseSecond;i++)await delay(60);assert.ok(releaseSecond);await api("set_approval_mode",{mode:"ask"});releaseSecond();
  const waiting=await finish(input.id,"approval");assert.equal(waiting.pending.tool.name,"create_file");await assert.rejects(access(path.join(folder,"chain-second.txt")));
  await api("set_approval_mode",{mode:"auto"});const done=await finish(input.id);assert.equal(await readFile(path.join(folder,"chain-second.txt"),"utf8"),"SECOND");assert.equal(done.answer.events.filter(event=>event.tool==="create_file"&&event.approval?.automatic).length,2);
 });
 await t.test("Another owner does not inherit automatic approvals",async()=>{
  const input=request("UNIFIED_CREATE FOLDER=other-owner");await api("start",input,other);const waiting=await finish(input.id,"approval",other);assert.ok(waiting.pending);await assert.rejects(access(path.join(folder,"other-owner")));await api("stop",{id:input.id},other);
 });
 await t.test("Auto cannot grant write access to read-only agents or let file tools escape the root",async()=>{
  const readonly=request("UNIFIED_CREATE FOLDER=readonly-denied",{agent:{...agent,localAccess:"read"}});await api("start",readonly);const checked=await finish(readonly.id);assert.ok(checked.answer.events.some(event=>event.status==="Failed"));await assert.rejects(access(path.join(folder,"readonly-denied")));
  const escape=request("UNIFIED_ESCAPE");await api("start",escape);const blocked=await finish(escape.id);assert.ok(blocked.answer.events.some(event=>event.status==="Failed"));await assert.rejects(access(path.join(folder,"..","escaped-380.txt")));
 });
 await t.test("Agent DM can hand off with actual @identity metadata",async()=>{
  const reviewer={...agent,id:"reviewer",handle:"reviewer",name:"Reviewer",localAccess:"read"};
  const input=request("UNIFIED_HANDOFF ตรวจค่าเป็นทีม");input.roomAgents=[{agent,config},{agent:reviewer,config:{...config,model:"reviewer-fixture"}}];
  await api("start",input);const run=await finish(input.id);const handoff=run.answer.events.find(event=>event.tool==="tell_agent").handoff;
  assert.equal(handoff.from.handle,"builder");assert.equal(handoff.to.handle,"reviewer");assert.ok(handoff.taskId.startsWith(run.id+":"));
  const reply=run.teamPlan.replies.find(reply=>reply.agentId==="reviewer");assert.equal(reply.missionReply.recipients[0].handle,"builder");
 });
 await t.test("Shared mode survives restart and is exposed consistently",async()=>{
  await stopServer();await startServer();assert.equal((await api("get_approval_mode")).approval.mode,"auto");
  assert.equal((await api("list")).approval.mode,"auto");const input=request("UNIFIED_CREATE FOLDER=after-restart");await api("start",input);const done=await finish(input.id);assert.equal(done.pending,null);
 });
 assert.deepEqual(errors,[]);
});