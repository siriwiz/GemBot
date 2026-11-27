import assert from "node:assert/strict";
import { test } from "node:test";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
const base=(process.env.PRISM_TEST_URL||"http://127.0.0.1:3212")+"/api/agent";
test("Room action requests recover from an unsupported tool refusal, without changing permissions",{timeout:35000},async t=>{
 for(let i=0;i<60;i++){if(await fetch(base).then(r=>r.ok,()=>false))break;assert.ok(i<59,"Preview did not start");await delay(250);}
 const seen=[],owner=randomUUID(),folder=await mkdtemp(path.join(tmpdir(),"prism-action-goals-381-"));
 const mock=createServer(async(req,res)=>{let raw="";for await(const c of req)raw+=c;const body=JSON.parse(raw);seen.push(body);
 const results=body.messages.filter(m=>m.role==="tool");const recovery=body.messages.some(m=>m.role==="user"&&/No matching action has been attempted/.test(m.content));
 const actual=body.messages.find(m=>m.role==="user"&&/ACTION_381/.test(m.content))?.content||"";
 let delta;
 if(/ALWAYS_REFUSE/.test(actual))delta={content:"I cannot use tools."};
 else if(/ADVICE/.test(actual))delta={content:"อธิบายวิธีทำตามที่ขอครับ"};
 else if(results.length)delta={content:"สร้างไฟล์จากผลเครื่องมือจริงแล้วครับ"};
 else if(!recovery)delta={content:"I cannot access the host because the model is in plan mode."};
 else {assert.equal(body.tool_choice,"required");assert.ok(body.tools.some(t=>t.function.name==="create_file"));delta={tool_calls:[{index:0,id:randomUUID(),type:"function",function:{name:"create_file",arguments:JSON.stringify({path:"proof.txt",content:"ACTION_RECOVERY_381"})}}]};}
 res.writeHead(200,{"content-type":"text/event-stream"});res.end("data: "+JSON.stringify({choices:[{delta}]})+'\n\ndata: [DONE]\n\n');
 });await new Promise(resolve=>mock.listen(0,"127.0.0.1",resolve));t.after(()=>{mock.closeAllConnections();mock.close();});
 const config={provider:"strata",url:"http://127.0.0.1:"+mock.address().port+"/v1",model:"action-fixture"};
 async function api(operation,fields={}){const response=await fetch(base,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action:"run_center",operation,owner,...fields})});const j=await response.json();assert.ok(response.ok,j.error);return j.run||j;}
 await api("set_approval_mode",{mode:"auto"});
 async function run(prompt,extra={}){const id=randomUUID();await api("start",{id,agent:{id:"builder",handle:"builder",name:"Builder",prompt:"ทำงานตามโจทย์",localAccess:"terminal",memory:"off",toolAccess:"all"},config,thinking:"none",room:{id:randomUUID(),title:"Synthetic action fixture",kind:"room",mode:"local",projectFolder:folder},roomSection:"rooms",builtins:false,memoryLearning:false,memories:[],skills:[],connectors:[],history:[{id:randomUUID(),role:"user",content:prompt,at:Date.now()}],...extra});for(let i=0;i<150;i++){const value=await api("get",{id});if(!["running","queued"].includes(value.status)){assert.equal(value.status,/ALWAYS_REFUSE/.test(prompt)?"unverified":"completed",value.error);return value;}await delay(100);}throw new Error("Fixture timed out");}
 const value=await run("ACTION_381 สร้างไฟล์ proof.txt ใน workspace ให้หน่อย");assert.equal(await readFile(path.join(folder,"proof.txt"),"utf8"),"ACTION_RECOVERY_381");assert.equal(value.answer.events.filter(e=>e.tool==="create_file").length,1);assert.ok(seen.length>=3);
 const refused=await run("ACTION_381_ALWAYS_REFUSE สร้างไฟล์ never.txt ใน workspace");assert.match(refused.answer.content,/ยังไม่ได้ลงมือทำ/);
 const before=seen.length;const advice=await run("ACTION_381_ADVICE ขอแค่แผนสร้างไฟล์ demo.txt ยังไม่ต้องทำ");assert.equal(advice.answer.events.filter(e=>e.tool==="create_file").length,0);assert.equal(seen.length,before+1);
});
