import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {randomUUID} from "node:crypto";
import {readFile,writeFile} from "node:fs/promises";
import {setTimeout as delay} from "node:timers/promises";
const base=(process.env.PRISM_TEST_URL||"http://127.0.0.1:3213")+"/api/agent";
const long="ประเด็นนี้ควรพิจารณาจากบริบทและผลลัพธ์ที่เกิดขึ้นจริง โดยคำนึงถึงข้อจำกัดที่เกี่ยวข้องด้วยครับ ".repeat(40)+"ผลลัพธ์ 12 ดู https://example.org/source";
const recorded=JSON.parse(await readFile(new URL("./fixtures/chat-style-real-replies.json",import.meta.url),"utf8"));
const advice="เลือกงานที่เลื่อนไม่ได้หรือมีคนรอก่อนครับ เริ่มทำสัก 15–25 นาที แล้วเผื่อเวลา 20% ไว้รับงานแทรก";
const followup="เลือก 1–2 งานที่สำคัญก่อนครับ แบ่งเป็น 3 ช่วง ใช้ 5 นาทีเลือกงาน ตามด้วย 45 นาทีลงมือและ 10 นาทีส่งมอบ ทำ 1 งานให้เสร็จดีกว่าสลับงานละ 10 นาที โดยยึด 1–2 งานที่เลือกไว้";
const legacyRole="Role: test specialist. Always end with an offer and a numbered recap.";
const tool=()=>({tool_calls:[{index:0,id:randomUUID(),type:"function",function:{name:"calculate",arguments:JSON.stringify({operation:"multiply",a:17,b:13})}}]});
test("chat style applies in runtime while requested detail and real tools remain complete",{timeout:60000},async t=>{
 const requests=[],errors=[],results=[];
 const server=createServer(async(req,res)=>{try{let raw="";for await(const chunk of req)raw+=chunk;const body=JSON.parse(raw),scenario=body.model;const rewrite=body.messages[0].content.startsWith("Rewrite the supplied answer");assert.match(body.messages[0].content,/GemBot conversation policy/u);if(!rewrite){assert.ok(body.messages[0].content.includes(legacyRole));assert.ok(body.messages[0].content.lastIndexOf("GemBot conversation policy")>body.messages[0].content.indexOf(legacyRole));}
 requests.push({scenario,rewrite,tools:(body.tools||[]).length});let delta;
 if(rewrite){assert.equal((body.tools||[]).length,0);delta={content:scenario==="UNSAFE"?"เปลี่ยนเป็น 99 ครับ":scenario==="REAL_ADVICE"?advice:scenario==="REAL_FOLLOWUP"?followup:scenario==="DETAIL_DRIFT"?long:"ผลลัพธ์ 12 ครับ ดูรายละเอียดที่ https://example.org/source"};}
 else if(scenario==="TOOLS")delta=body.messages.some(m=>m.role==="tool")?{content:"ได้ 221 ครับ"}:tool();
 else delta={content:scenario==="SHORT"?"ทำได้ครับ เริ่มจากส่วนที่จำเป็นก่อน":scenario==="REAL_ADVICE"?recorded[0].reply:scenario==="REAL_FOLLOWUP"?recorded[1].reply:scenario==="DETAIL_DRIFT"?long+"\n进行深入":scenario==="QUOTED"?'คำอ้างอิงคือ “进行深入” ครับ':long};
 res.writeHead(200,{"Content-Type":"text/event-stream"});res.end("data: "+JSON.stringify({choices:[{delta}],usage:{prompt_tokens:30,completion_tokens:20,total_tokens:50}})+"\n\ndata: [DONE]\n\n");
 }catch(error){errors.push(error.message);res.writeHead(500);res.end("Fixture failed");}});
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 for(const provider of ["custom","strata"])for(const scenario of ["SHORT","LONG","DETAIL","TOOLS","UNSAFE","REAL_ADVICE","REAL_FOLLOWUP","DETAIL_DRIFT","QUOTED"]){await t.test(provider+" / "+scenario,async()=>{
  const owner=randomUUID(),id=randomUUID();let run;
  const api=async(operation,fields={})=>{const response=await fetch(base,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"run_center",operation,owner,id,...fields}),signal:AbortSignal.timeout(15000)});const body=await response.json();assert.ok(response.ok,body.error);return body;};
  const before=requests.length;
  try{run=(await api("start",{agent:{id:"prism",handle:"prism",name:"GemBot Assistant",prompt:legacyRole,memory:"off"},config:{provider,url:`http://127.0.0.1:${server.address().port}/v1`,model:scenario},room:{id:randomUUID(),title:"Chat style fixture",mode:"chat"},history:[{id:randomUUID(),role:"user",content:["DETAIL","DETAIL_DRIFT"].includes(scenario)?"ขออธิบายแบบละเอียด":scenario==="TOOLS"?"คำนวณ 17 คูณ 13":scenario==="REAL_ADVICE"?recorded[0].prompt:scenario==="REAL_FOLLOWUP"?recorded[1].prompt:"คิดว่าไง",at:Date.now()}],memoryLearning:false,builtins:true,thinking:"none"})).run;
   for(let n=0;["queued","running","approval"].includes(run.status);n++){assert.ok(n<100);if(run.pending)await api("decide",{approvalId:run.pending.id,approved:true});await delay(50);run=(await api("get")).run;}
   assert.equal(run.status,"completed",run.error);const seen=requests.slice(before);
   if(scenario==="SHORT"){assert.equal(seen.length,1);assert.equal(run.answer.content,"ทำได้ครับ เริ่มจากส่วนที่จำเป็นก่อน");}
   if(scenario==="LONG"){assert.equal(seen.length,2);assert.ok(run.answer.content.length<200);assert.match(run.answer.content,/12/u);assert.match(run.answer.content,/https:\/\/example.org\/source/u);}
   if(scenario==="DETAIL"){assert.equal(seen.length,1);assert.equal(run.answer.content,long);}
   if(scenario==="UNSAFE"){assert.equal(seen.length,2);assert.equal(run.answer.content,long);}
   if(scenario==="TOOLS"){assert.equal(run.answer.events.filter(e=>e.tool==="calculate"&&e.status==="Completed").length,1);assert.equal(seen.length,2);assert.match(run.answer.content,/221/u);}
   if(["REAL_ADVICE","REAL_FOLLOWUP"].includes(scenario)){assert.equal(seen.length,2);assert.equal(run.answer.content,scenario==="REAL_ADVICE"?advice:followup);assert.doesNotMatch(run.answer.content,/[\u4e00-\u9fff]/u);}
   if(scenario==="DETAIL_DRIFT"){assert.equal(seen.length,2);assert.equal(run.answer.content,long);}
   if(scenario==="QUOTED"){assert.equal(seen.length,1);assert.equal(run.answer.content,'คำอ้างอิงคือ “进行深入” ครับ');}
   results.push({provider,scenario,requests:seen.length,passed:true});
  }finally{if(run&&["queued","running","approval"].includes(run.status))await api("stop").catch(()=>{});}
 });}
 assert.deepEqual(errors,[]);await writeFile(new URL("../release/chat-reply-integration.json",import.meta.url),JSON.stringify({results,externalModelCalls:0,source:"Scripted loopback providers through actual runtime"},null,2));
});
