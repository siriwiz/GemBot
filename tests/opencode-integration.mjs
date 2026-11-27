import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp,writeFile,readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

test("OpenCode HTTP provider discovers safe models, performs Prism tools and delegates with each agent's model",{timeout:45000},async t=>{
  const directory=await mkdtemp(path.join(tmpdir(),"prism-opencode-integration-"));
  const calls=[];
  const mock=createServer(async(req,res)=>{
    const send=(data,status=200)=>{res.writeHead(status,{"content-type":"application/json"});res.end(JSON.stringify(data));};
    if(req.url==="/auth/connect/fixture-pair")return send({token:"fixture-client-token-387"});
    if(req.headers.authorization!=="Basic "+Buffer.from("opencode:fixture-client-token-387").toString("base64"))return send({},401);
    if(req.url==="/api/model")return send({data:["lead","builder"].map(id=>({id:id+"-fixture",providerID:"fixture",name:id+" model",type:"chat",enabled:true,capabilities:{tools:true},settings:{apiKey:"NEVER_EXPOSE_387"}}))});
    if(req.url==="/api/session"){let raw="";for await(const chunk of req)raw+=chunk;const payload=JSON.parse(raw);mock.currentModel=payload.model;return send({data:{id:"ses_fixture387"}});}
    if(req.method==="DELETE"&&req.url==="/api/session/ses_fixture387"){res.writeHead(204);return res.end();}
    if(req.url!=="/api/session/ses_fixture387/generate" && req.url!=="/fixture/completion")return send({},404);
    let raw="";for await(const chunk of req)raw+=chunk;
    const body={...JSON.parse(raw),model:JSON.parse(raw).model || mock.currentModel},messages=JSON.parse(body.prompt.split("Prism conversation (JSON data):\n")[1]);
    const user=messages.findLast(message=>message.role==="user").content;
    const result=messages.findLast(message=>message.role==="tool");
    calls.push({model:body.model,user,hasResult:Boolean(result)});
    if(body.nativeProof){assert.equal(body.nativeProof.permission.outcome.outcome,"selected");assert.equal(body.nativeProof.permission.outcome.optionId,"reject");assert.equal(body.nativeProof.filesystem.code,-32601);mock.nativeDenied=true;}
    if(user.startsWith("OC_TEAM_387"))return send({data:{text:JSON.stringify(result?{answer:"รับผลจาก @builder แล้ว ได้ 42"}:{tool_calls:[{name:"tell_agent",arguments:{agent:"@builder",message:"OC_CHILD_387 ใช้ calculate คูณ 6 กับ 7 แล้วส่งผลจริงกลับมา"}}]})}});
    if(user.startsWith("OC_CHILD_387")||user.startsWith("OC_CALC_387"))return send({data:{text:JSON.stringify(result?{answer:"ผลจากเครื่องมือคือ 42"}:{tool_calls:[{name:"calculate",arguments:{a:6,b:7,operation:"multiply"}}]})}});
    return send({data:{text:"ตอบจากโมเดลทดสอบ OpenCode"}});
  });
  await new Promise(resolve=>mock.listen(0,"127.0.0.1",resolve));
  t.after(()=>{mock.closeAllConnections();mock.close();});
  const origin="http://127.0.0.1:"+mock.address().port;
  const preload=path.join(directory,"mock-cli.mjs");
  await writeFile(preload,await readFile(new URL("./fixtures/opencode-acp-preload.mjs",import.meta.url),"utf8"));
  const probe=createServer();await new Promise(resolve=>probe.listen(0,"127.0.0.1",resolve));const port=probe.address().port;await new Promise(resolve=>probe.close(resolve));
  const server=spawn(process.execPath,[".next/standalone/server.js"],{windowsHide:true,stdio:"ignore",env:{...process.env,PORT:String(port),HOSTNAME:"127.0.0.1",PRISM_RUN_DATA:path.join(directory,"runs"),PRISM_DESKTOP_SECRET:"",PRISM_REMOTE:"0",PRISM_OPENCODE_PATH:process.execPath,OPENCODE_FIXTURE_URL:origin,NODE_OPTIONS:"--import="+new URL("file:///"+preload.replaceAll("\\","/")).href}});
  t.after(async()=>{if(!server.killed){const closed=new Promise(resolve=>server.once("exit",resolve));server.kill();await closed;}});
  const base="http://127.0.0.1:"+port+"/api/agent";
  for(let i=0;;i++){if(await fetch(base).then(response=>response.ok,()=>false))break;assert.ok(i<60,"isolated OpenCode fixture server ready");await delay(100);}
  const owner=randomUUID();
  async function api(action,fields={}){const response=await fetch(base,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action,owner,...fields})});const data=await response.json();assert.ok(response.ok,data.error);return data;}
  const metadata=await api("models",{config:{provider:"opencode"}});
  assert.deepEqual(metadata.models,["fixture/lead-fixture","fixture/builder-fixture"]);
  assert.ok(!JSON.stringify(metadata).includes("NEVER_EXPOSE_387"));
  assert.ok(!JSON.stringify(metadata).includes("fixture-client-token"));
  const forbidden=await fetch(base,{method:"POST",headers:{"content-type":"application/json","sec-fetch-site":"cross-site"},body:JSON.stringify({action:"models",config:{provider:"opencode"}})});
  assert.equal(forbidden.status,403);
  const members=["lead","builder"].map(id=>({agent:{id,handle:id,name:id,prompt:"ตอบไทยและทำงานตามโจทย์ด้วยเครื่องมือที่มี",memory:"off",toolAccess:"all",localAccess:"off"},config:{provider:"opencode",model:"fixture/"+id+"-fixture"},thinking:"none"}));
  const room={id:randomUUID(),kind:"room",title:"OpenCode isolated fixture",mode:"chat",agentId:"lead"};
  async function run(prompt){const id=randomUUID();await api("run_center",{operation:"start",id,room,roomSection:"rooms",...members[0],roomAgents:members,builtins:true,connectors:[],skills:[],memories:[],memoryLearning:false,history:[{id:randomUUID(),role:"user",content:prompt,at:Date.now()}]});for(let i=0;i<120;i++){const{run}=await api("run_center",{operation:"get",id});if(!["running","queued"].includes(run.status)){assert.equal(run.status,"completed",run.error);return run;}await delay(100);}throw new Error("OpenCode fixture did not finish");}
  const calculated=await run("OC_CALC_387 ใช้ calculate คูณ 6 กับ 7 แล้วตอบสั้น ๆ");
  assert.match(calculated.answer.content,/42/);assert.ok(calculated.answer.events.some(event=>event.tool==="calculate"&&event.status==="Completed"));
  assert.ok(calculated.answer.metrics?.tokensPerSecond > 0);
  assert.equal(calculated.answer.metrics?.rateSource,"stream");
  await run("OC_NATIVE_DENIAL_388 ตอบสั้นๆ โดยไม่ใช้เครื่องมือ OpenCode");assert.equal(mock.nativeDenied,true);
  const team=await run("OC_TEAM_387 ทำงานเป็นทีม ส่งให้ builder คำนวณโจทย์ แล้วสรุปผลจริง");
  assert.equal(team.teamPlan.tasks.length,2);assert.ok(team.teamPlan.tasks.every(task=>task.status==="completed"));
  assert.ok(team.teamPlan.tasks.find(task=>task.agentId==="builder").answer.events.some(event=>event.tool==="calculate"&&event.status==="Completed"),"The child must actually calculate, not respond to the parent marker embedded in handoff data");
  assert.ok(calls.some(call=>call.model.providerID==="fixture"&&call.model.id==="builder-fixture"));
  assert.match(team.answer.content,/42/);
});
