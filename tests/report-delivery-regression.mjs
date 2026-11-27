import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { setTimeout as delay } from "node:timers/promises";
import { chartReportDocument } from "../lib/chart-report.mjs";
import { matchingReport,reportPresentation } from "../lib/report-delivery.mjs";
const report={title:"Delegated comparison",chart:{type:"bar",labels:["A","B"],series:[{label:"units",values:[20,30]}]}};
const doc=id=>({id,title:report.title,content:chartReportDocument(report).content,source:{kind:"report"}});
test("report reuse is exact and presentation resets at the next user turn",()=>{
 const a=doc("a"),b=doc("b");assert.equal(matchingReport([a],report),a);assert.equal(matchingReport([a],{...report,chart:{...report.chart,series:[{label:"units",values:[21,30]}]}}),null);assert.equal(matchingReport([],report),null);
 const view=reportPresentation([{role:"user"},{role:"assistant",events:[{documentId:"a"}]},{role:"assistant",events:[{documentId:"b"}]},{role:"user"},{role:"assistant",events:[{documentId:"b"}]}],[a,b]);assert.deepEqual([...view.get(1)],["a"]);assert.equal(view.get(2).size,0);assert.deepEqual([...view.get(4)],["b"]);
});
test("delegated chart delivery completes without forcing a parent copy; duplicate publish reuses the same document",{timeout:45000},async t=>{
 const base=(process.env.PRISM_TEST_URL||"http://127.0.0.1:3212")+"/api/agent",calls=[];
 for(let i=0;i<60;i++){if(await fetch(base).then(r=>r.ok,()=>false))break;assert.ok(i<59);await delay(250);}
 const mock=createServer(async(req,res)=>{let raw="";for await(const chunk of req)raw+=chunk;const body=JSON.parse(raw),user=body.messages.find(m=>m.role==="user"&&/REPORT_384/.test(m.content))?.content||"",results=body.messages.filter(m=>m.role==="tool");calls.push({model:body.model,user});
 const call=(name,args)=>({tool_calls:[{index:0,id:randomUUID(),type:"function",function:{name,arguments:JSON.stringify(args)}}]});let delta;
 if(body.model==="child")delta=call("create_chart_report",{report});else if(!results.length)delta=call("ask_agent",{agent:"research",message:"CHILD_REPORT_384 ทำ chart จากข้อมูล A=20 B=30 ใช้ข้อมูลที่ให้เท่านั้น"});else if(/DUPLICATE/.test(user) && results.length===1)delta=call("create_chart_report",{report});else delta={content:"กราฟของ @research พร้อมแล้วครับ"};
 res.writeHead(200,{"content-type":"text/event-stream"});res.end("data: "+JSON.stringify({choices:[{delta}]})+'\n\ndata: [DONE]\n\n');});await new Promise(resolve=>mock.listen(0,"127.0.0.1",resolve));t.after(()=>{mock.closeAllConnections();mock.close();});
 const owner=randomUUID(),url="http://127.0.0.1:"+mock.address().port+"/v1",root={id:"prism",handle:"prism",name:"Prism",prompt:"ทำงานตามโจทย์",localAccess:"off",memory:"off",toolAccess:"all"},child={...root,id:"research",handle:"research",name:"Research"};
 async function api(operation,fields={}){const response=await fetch(base,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action:"run_center",operation,owner,...fields})});const j=await response.json();assert.ok(response.ok,j.error);return j.run||j;}
 await api("set_approval_mode",{mode:"auto"});
 async function run(marker){const id=randomUUID();await api("start",{id,agent:root,config:{provider:"strata",url,model:"parent"},roomAgents:[{agent:root,config:{provider:"strata",url,model:"parent"}},{agent:child,config:{provider:"strata",url,model:"child"}}],room:{id:randomUUID(),title:"Synthetic report delivery",kind:"room",mode:"chat"},roomSection:"rooms",thinking:"none",builtins:true,memoryLearning:false,connectors:[],memories:[],skills:[],history:[{id:randomUUID(),role:"user",content:marker+" ทำงานเป็นทีม ทำ chart จากข้อมูล A=20 B=30 ใช้ข้อมูลที่ให้เท่านั้น",at:Date.now()}]});for(let i=0;i<200;i++){const value=await api("get",{id});if(!["running","queued","approval"].includes(value.status)){assert.equal(value.status,"completed",value.error);return value;}await delay(100);}throw new Error("Report fixture timed out");}
 const first=await run("SUMMARY_REPORT_384");assert.equal(first.documents.length,1);assert.equal(first.teamPlan.replies.length,1);assert.match(first.answer.content,/พร้อมแล้ว/);assert.equal(calls.filter(c=>c.model==="parent").length,2);
 const second=await run("DUPLICATE_REPORT_384");assert.equal(second.documents.length,1);assert.equal(second.answer.events.filter(e=>e.documentId).length,0);assert.equal(second.answer.events.filter(e=>e.reusedDocumentId===second.documents[0].id).length,1);assert.notEqual(first.documents[0].id,second.documents[0].id,"A later user request may publish the same data again");
});
