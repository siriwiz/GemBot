import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { conversationTools, directoryTools } from "../lib/room-context.mjs";
import { chartReportDocument } from "../lib/chart-report.mjs";

const base = (process.env.PRISM_TEST_URL || "http://127.0.0.1:3210") + "/api/agent";
const agent = { id:"reviewer", name:"Reviewer", prompt:"Follow the task and report actual results.", memory:"off", localAccess:"terminal" };
const request = (role, content) => ({ id:randomUUID(), role, content, at:Date.now() });
const calculation = "module.exports = (a, b) => a + b;\n";
const check = "require('node:assert/strict').equal(require('./calc.cjs')(2, 4), 8);\n";
const report = chartReportDocument({
  title:"Harness fixture chart",
  chart:{ type:"horizontal", labels:["Llama 8B","Qwen 9B","DeepSeek 14B"], series:[{label:"tokens/s",values:[35,25,18]}] },
});
const contextToolNames = new Set([...conversationTools, ...directoryTools].map(tool => tool.name));
const webTools = ["search_web","search_knowledge","read_web_page"];
const toolCall = (name, args) => ({ tool_calls:[{index:0,id:randomUUID(),type:"function",function:{name,arguments:JSON.stringify(args)}}] });

test("Prism chart references, tool scope and verification", {timeout:75000}, async t => {
  for (let attempt=0; ; attempt++) {
    if (await fetch(base).then(r=>r.ok,()=>false)) break;
    assert.ok(attempt<50,"Start Prism before running this suite");
    await delay(1000);
  }
  const errors = [];
  const requests = [];
  const mock = createServer(async (req, res) => {
    try {
      let wire="";
      for await (const chunk of req) wire+=chunk;
      const {messages,tools=[]}=JSON.parse(wire);
      const user=messages.findLast(message=>message.role==="user" && /HARNESS_QA_[A-Z_]+/u.test(message.content));
      const scenario=/HARNESS_QA_([A-Z_]+)/u.exec(user.content)[1];
      const results=messages.filter(message=>message.role==="tool").map(message=>JSON.parse(message.content));
      const names=tools.map(tool=>tool.function.name).filter(name => !contextToolNames.has(name));
      requests.push({scenario,names});
      let delta;
      if (scenario==="REVIEW" || scenario==="FOLLOWUP" || scenario==="HANDOFF") {
        assert.deepEqual(names,[]);
        assert.ok(messages.some(message=>message.content?.includes('"values":[35,25,18]')), "The selected chart values must reach the model");
        delta={content:scenario==="FOLLOWUP" ? "Please provide a chart for review.\n\n" + report.content : scenario==="HANDOFF" ? "The value for ม.ค. is 35." : "Llama 8B leads at 35 tokens/s. The second model reaches 25 tokens/s."};
      } else if (scenario==="TABLE") {
        assert.deepEqual(names,[]);
        assert.ok(messages.some(message=>message.content.includes('"values":[35,25,18]')));
        delta={content:'<!DOCTYPE html><html><body><script>alert("ignore")</script><table><tr><th>Model</th><th>Seconds</th></tr><tr><td>Llama 8B</td><td>28.57</td></tr><tr><td>Qwen 9B</td><td>40.00</td></tr><tr><td>DeepSeek 14B</td><td>55.56</td></tr></table><p>Assumes a constant rate.</p></body></html>'};
      } else if (scenario==="TABLE_RETRY") {
        delta={content:messages.some(message=>message.content?.startsWith("Write the final answer")) ?
          "| Model | Seconds |\n| --- | --- |\n| Llama 8B | 28.57 |" : "Llama 8B takes 28.57 seconds."};
      } else if (scenario==="HTML") {
        delta={content:"<!DOCTYPE html><html><body><table><tr><th>Demo</th></tr><tr><td>1</td></tr></table></body></html>"};
      } else if (scenario==="HANDOFF_BUILD") {
        delta=results.length ? {content:"Created the reviewed files."} : toolCall("create_project_files",{path:"order-02",files:[
          {name:"calc.cjs",content:"module.exports = (qty, price) => qty * price;\n"},
          {name:"check.cjs",content:"require('node:assert/strict').equal(require('./calc.cjs')(2,4),8);\n"},
          {name:"orders.json",content:'[{"qty":2,"price":4}]'},
        ]});
      } else if (scenario==="HANDOFF_REVIEW") {
        assert.deepEqual(names,[],"Fully read handoff should go straight to a report");
        for(const file of ["calc.cjs","check.cjs","orders.json"])assert.ok(messages.some(message=>message.content?.includes('"path":"order-02/'+file+'"')));
        assert.ok(messages.some(message=>message.content?.includes('"line":1')));
        delta={content:"Reviewed order-02/calc.cjs:1, order-02/check.cjs:1 and order-02/orders.json:1."};
      } else if (scenario==="READ_ONLY") {
        assert.deepEqual(names.filter(name=>!["ask_agent","tell_agent","list_tasks","get_task","update_plan"].includes(name)).sort(),["find_symbol","list_files","read_file","search_files"]);
        if(!results.length) delta=toolCall("run_command",{command:"node check.cjs"});
        else {
          assert.match(results[0].error,/unavailable/u);
          delta={content:"Reviewed the file scope using read-only access."};
        }
      } else if (scenario==="BATCH") {
        if (results.length===8) assert.deepEqual(names,[]);
        else assert.ok(names.includes("create_project_files"));
        assert.ok(!names.includes("make_directory"), "A batch task should favor the combined write");
        const files=[
          {name:"calc.cjs",content:calculation},
          {name:"check.cjs",content:check},
          {name:"orders.json",content:'[{"quantity":2,"unitPrice":4}]'},
        ];
        const tests=[
          ()=>toolCall("list_files",{path:"."}),
          ()=>toolCall("create_project_files",{path:"order-01",files}),
          ()=>{assert.match(results[1].error,/already exists/u);return toolCall("create_project_files",{path:"order-02",files:'[{"name":"calc.cjs",broken]'});},
          ()=>{assert.match(results[2].error,/Pass files as a JSON array/u);return toolCall("list_files",{path:"."});},
          ()=>{assert.ok(!results[3].error);return toolCall("create_project_files",{path:"order-02",files:JSON.stringify(files)});},
          ()=>toolCall("run_node_check",{path:"order-02/check.cjs"}),
          ()=>{assert.equal(results[5].exitCode,1);return toolCall("apply_patch",{path:"order-02/calc.cjs",edits:[{before:"a + b",after:"a * b"}]});},
          ()=>toolCall("run_node_check",{path:"order-02/check.cjs"}),
          ()=>{assert.equal(results[7].exitCode,0);return {content:"Batch created, failure reproduced, and rerun passed."};},
        ];
        delta=results.length===3 && !messages.some(message=>message.content?.startsWith("Continue the current request with actual project tool calls"))
          ? {content:"I will create the files now."} : tests[results.length]();
      } else if (scenario==="REPAIR") {
        assert.ok(names.includes("run_node_check"));
        if (!results.length) delta=toolCall("run_node_check",{path:"check.cjs"});
        else if (results.length===1) {
          assert.equal(results[0].exitCode,1);
          delta=toolCall("apply_patch",{path:"calc.cjs",edits:[{before:"a + b",after:"a * b"}]});
        } else if (results.length===2) delta=toolCall("run_node_check",{path:"check.cjs"});
        else {
          assert.equal(results[2].exitCode,0);
          delta={content:"Repaired and checked."};
        }
      } else if (scenario==="EARLY") {
        if (!results.length) delta=toolCall("run_node_check",{path:"check.cjs"});
        else {
          assert.equal(results[0].exitCode,1);
          delta={content:"The model claims success without a passing check."};
        }
      } else if (scenario==="SKIPPED") {
        delta={content:"The model skipped the check."};
      } else if (scenario==="WEB") {
        assert.ok(names.includes("search_web"), "Research capability is available without forcing its use");
        delta={content:"General answer without public research."};
      } else {
        throw new Error("Unexpected model call for " + scenario);
      }
      res.writeHead(200,{"Content-Type":"text/event-stream"});
      res.end("data: "+JSON.stringify({choices:[{delta}]})+"\n\ndata: [DONE]\n\n");
    } catch (error) {
      errors.push(error.message);
      res.writeHead(502);
      res.end("Harness fixture assertion failed");
    }
  });
  await new Promise(resolve=>mock.listen(0,"127.0.0.1",resolve));
  t.after(()=>new Promise(resolve=>mock.close(resolve)));
  const config={provider:"strata",url:"http://127.0.0.1:"+mock.address().port+"/v1",model:"harness-regression-fixture"};
  async function run({room,history,chatArtifacts=[],allow=[],responders,participants,owner=randomUUID(),acting=agent,handoffAuthors}) {
    const id=randomUUID(), approvals=[];
    async function call(operation, params={}) {
      const response=await fetch(base,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"run_center",operation,owner,id,...params}),signal:AbortSignal.timeout(12000)});
      const data=await response.json();
      assert.ok(response.ok,data.error);
      return data.run;
    }
    let state;
    try {
      state=await call("start",{room,history,chatArtifacts,roomSection:"rooms",agent:acting,config,responders,participants,handoffAuthors,builtins:true,memoryLearning:false,thinking:"none"});
      for (let attempt=0;["queued","running","approval"].includes(state.status);attempt++) {
        assert.ok(attempt<110,"Run timed out");
        if (state.pending && !approvals.some(item=>item.id===state.pending.id)) {
          const spec=state.pending;
          assert.equal(spec.tool.name,allow[approvals.length],"Unexpected approval");
          approvals.push({id:spec.id,tool:spec.tool.name});
          state=await call("decide",{approvalId:spec.id,approved:true});
        }
        await delay(180);
        state=await call("get");
      }
      assert.equal(approvals.length,allow.length);
      assert.equal(state.telemetry.version,1);
      assert.ok(state.telemetry.timings && Object.values(state.telemetry.timings).every(value=>value>=0));
      const calls=(state.answers?.length?state.answers:[state.answer]).flatMap(answer=>answer?.events||[]).filter(event=>event.tool||event.name);
      assert.equal(state.telemetry.tools.reduce((sum,tool)=>sum+tool.completed+tool.failed+tool.pending,0),calls.length,"Telemetry counts each published tool call once");
      const listed=await fetch(base,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"run_center",operation:"list",owner}),signal:AbortSignal.timeout(12000)}).then(response=>response.json());
      assert.equal(listed.runs.find(run=>run.id===id).telemetry.outcome,state.telemetry.outcome,"List and detail share the same outcome evidence");
      return state;
    } finally {
      if (state && ["queued","running","approval"].includes(state.status)) await call("stop").catch(()=>{});
    }
  }
  const root=await mkdtemp(path.join(tmpdir(),"prism-harness-regression-"));
  const newRoom=projectFolder=>({id:randomUUID(),kind:"room",mode:"local",title:"QA harness regression",projectFolder});
  const room=newRoom(path.join(root,"workspace-that-was-moved"));
  const doc={id:randomUUID(),chatId:room.id,title:report.report.title,language:"markdown",content:report.content,source:{chatId:room.id}};
  const postedChart={...request("assistant",""),events:[{tool:"create_chart_report",documentId:doc.id,status:"Completed"}]};
  const history=[request("user","สร้างกราฟจากยอดล่าสุด"),postedChart];
  const review=request("user","@reviewer นายคิดคิดยังไงกับ chart นี้บ้าง HARNESS_QA_REVIEW");

  await t.test("read the chart and resolve look-in-chat correction with a stale project link",async()=>{
    for (const list of [
      [...history,review],
      [...history,review,{...request("assistant","Tool lookup stopped"),error:"Stopped"},request("user","@reviewer นายดูใน chat สิ HARNESS_QA_FOLLOWUP")],
    ]) {
      const result=await run({room,history:list,chatArtifacts:[doc]});
      assert.equal(result.status,"completed",result.error);
      assert.match(result.answer.content,/Llama 8B[^\n]*35/u);
      assert.doesNotMatch(result.answer.content,/prism-report/u);
      assert.deepEqual(result.answer.events,[]);
      assert.equal(result.documents.length,0);
    }
  });
  await t.test("cross-room artifacts need user input and no model call",async()=>{
    const result=await run({room,history:[...history,request("user","Review this chart HARNESS_QA_MISSING")],chatArtifacts:[{...doc,chatId:"other-room",source:{chatId:"other-room"}}]});
    assert.equal(result.status,"needs_input",result.error);
    assert.equal(result.usage.length,0);
    assert.match(result.answer.content,/Which chart/u);
  });
  await t.test("fresh chart uses the explicit new values",async()=>{
    const result=await run({room:newRoom(root),history:[postedChart,request("user","แสดงกราฟเส้นในแชต ม.ค. 200 ก.พ. 220 มี.ค. 240")],chatArtifacts:[doc]});
    assert.equal(result.status,"completed");
    assert.deepEqual(chartReportDocument(result.documents[0].content).report.charts[0].series[0].values,[200,220,240]);
    assert.equal(result.usage.length,0);
  });
  await t.test("a second agent can review a chart made in the same turn",async()=>{
    const builder={...agent,id:"builder",name:"Builder",localAccess:"off"};
    const participants=[builder,agent];
    const result=await run({
      room:newRoom(root),
      history:[request("user","@builder สร้างกราฟเส้น ม.ค. 35 ก.พ. 25 มี.ค. 18\n@reviewer รีวิวกราฟนี้ HARNESS_QA_HANDOFF")],
      participants,
      responders:participants.map(agent=>({agent,config,thinking:"none"})),
    });
    assert.equal(result.status,"completed",result.error);
    assert.equal(result.documents.length,1);
    assert.match(result.answers[1].content,/ม\.ค\..*35/u);
    assert.deepEqual(result.answers[1].events,[]);
  });
  await t.test("repair after exit 1 and rerun the same check to exit 0",async()=>{
    const folder=await mkdtemp(path.join(root,"success-"));
    await writeFile(path.join(folder,"calc.cjs"),calculation);
    await writeFile(path.join(folder,"check.cjs"),check);
    const result=await run({room:newRoom(folder),history:[request("user","HARNESS_QA_REPAIR รัน check.cjs ด้วย Node แก้ calc.cjs แล้วรัน check.cjs ซ้ำ")],allow:["run_node_check","apply_patch","run_node_check"]});
    assert.equal(result.status,"completed",result.error);
    assert.deepEqual(result.answer.events.flatMap(event=>Number.isInteger(event.exitCode)?[event.exitCode]:[]),[1,0]);
    assert.equal(await readFile(path.join(folder,"calc.cjs"),"utf8"),calculation.replace("a + b","a * b"));
  });
  await t.test("recover from a folder collision, malformed file arguments and a repeated read",async()=>{
    const folder=await mkdtemp(path.join(root,"batch-"));
    const existing=path.join(folder,"order-01");
    await mkdir(existing);
    await writeFile(path.join(existing,"keep.txt"),"keep");
    const result=await run({
      room:newRoom(folder),
      history:[request("user","HARNESS_QA_BATCH สร้างโฟลเดอร์ใหม่ชื่อ order-01 หากซ้ำใช้ order-02 สร้างไฟล์ calc.cjs, check.cjs และ orders.json แล้วรัน check.cjs ด้วย Node แก้ calc.cjs แล้วรัน check.cjs ซ้ำ\nสรุปผลรันจริง")],
      allow:["create_project_files","run_node_check","apply_patch","run_node_check"],
    });
    assert.equal(result.status,"completed",result.error);
    assert.deepEqual(result.answer.events.filter(event=>event.tool==="list_files").map(event=>event.status),["Completed","Completed"]);
    assert.deepEqual(result.answer.events.filter(event=>event.tool==="create_project_files").map(event=>event.status),["Failed","Failed","Completed"]);
    assert.deepEqual(result.answer.events.flatMap(event=>Number.isInteger(event.exitCode)?[event.exitCode]:[]),[1,0]);
    assert.equal(await readFile(path.join(existing,"keep.txt"),"utf8"),"keep");
    assert.equal(await readFile(path.join(folder,"order-02","calc.cjs"),"utf8"),calculation.replace("a + b","a * b"));
    assert.equal((await readdir(path.join(folder,"order-02"))).length,3);
  });
  await t.test("route a reviewer only, use the creator's verified files, and ask on explicit folder mismatch",async()=>{
    const owner=randomUUID();
    const folder=await mkdtemp(path.join(root,"handoff-"));
    await mkdir(path.join(folder,"order-01"));
    const room=newRoom(folder);
    const builder={...agent,id:randomUUID(),name:"Code Studio",handle:"builder"};
    const handoffAuthors=[agent,builder];
    const create=request("user","@builder HARNESS_QA_HANDOFF_BUILD สร้างโฟลเดอร์ใหม่ order-02 พร้อมไฟล์ 3 ไฟล์");
    const source=await run({room,owner,acting:builder,history:[create],allow:["create_project_files"]});
    assert.equal(source.status,"completed",source.error);
    const previous=[create,source.answer];
    const read=request("user","@reviewer HARNESS_QA_HANDOFF_REVIEW ตรวจงานล่าสุดของ @builder อ่านอย่างเดียว");
    const legacy=[agent,builder].map(agent=>({agent,config,thinking:"none"}));
    const result=await run({room,owner,history:[...previous,read],responders:legacy,participants:handoffAuthors,handoffAuthors});
    assert.equal(result.status,"completed",result.error);
    assert.equal(result.answers.length,1);
    assert.equal(result.answer.agentId,"reviewer");
    assert.deepEqual(result.answer.events.map(e=>e.tool),["read_file","read_file","read_file"]);
    const wrong=await run({room,owner,history:[...previous,request("user","@reviewer HARNESS_QA_MISMATCH ตรวจงานของ @builder ในโฟลเดอร์ order-01 อ่านอย่างเดียว")],handoffAuthors});
    assert.equal(wrong.status,"needs_input",wrong.error);
    assert.deepEqual(wrong.answer.events.map(e=>e.tool),["list_files"]);
    assert.match(wrong.answer.content,/order-01.*order-02/u);
    assert.equal(wrong.usage.length,0);
    const crossed=await run({room:newRoom(folder),owner,history:[read],handoffAuthors});
    assert.equal(crossed.status,"needs_input");
    assert.equal(crossed.usage.length,0);
  });
  await t.test("a read-only request cannot dispatch PowerShell",async()=>{
    const result=await run({room:newRoom(root),history:[request("user","HARNESS_QA_READ_ONLY อ่านไฟล์อย่างเดียวแล้วรายงาน") ]});
    assert.equal(result.status,"completed",result.error);
    assert.deepEqual(result.answer.events.map(e=>[e.status,e.exitCode,e.approval]),[["Failed",undefined,undefined]]);
  });
  await t.test("a failed or skipped check needs verification",async()=>{
    const folder=await mkdtemp(path.join(root,"failure-"));
    await writeFile(path.join(folder,"calc.cjs"),calculation);
    await writeFile(path.join(folder,"check.cjs"),check);
    for (const scenario of ["EARLY","SKIPPED"]) {
      const result=await run({room:newRoom(folder),history:[request("user","HARNESS_QA_"+scenario+" รัน check.cjs ด้วย Node")],allow:scenario==="EARLY"?["run_node_check"]:[]});
      assert.equal(result.status,"unverified",result.error);
      assert.match(result.answer.content,/^> \*\*ยังยืนยันผลไม่ได้\*\*/u);
      assert.equal(result.answer.outcome.exitCode,scenario==="EARLY"?1:undefined);
    }
    assert.equal(await readFile(path.join(folder,"calc.cjs"),"utf8"),calculation);
  });
  await t.test("convert chart-derived HTML to a chat table, retry plain prose, and preserve explicit HTML",async()=>{
    const table=await run({room,history:[...history,request("user","HARNESS_QA_TABLE วิเคราะห์กราฟในแชตแล้วทำตาราง 3 แถว")],chatArtifacts:[doc]});
    assert.equal(table.status,"completed",table.error);
    for(const value of ["| Llama 8B | 28.57 |","| Qwen 9B | 40.00 |","| DeepSeek 14B | 55.56 |","Assumes a constant rate."])assert.ok(table.answer.content.includes(value),value);
    assert.doesNotMatch(table.answer.content,/<html|alert\(|<table/iu);
    assert.deepEqual(table.answer.events,[]);
    const retry=await run({room,history:[...history,request("user","HARNESS_QA_TABLE_RETRY วิเคราะห์กราฟในแชตแล้วทำตาราง")],chatArtifacts:[doc]});
    assert.equal(retry.status,"completed",retry.error);
    assert.match(retry.answer.content,/\| Llama 8B \| 28\.57 \|/u);
    assert.equal(requests.filter(record=>record.scenario==="TABLE_RETRY").length,2);
    const html=await run({room:newRoom(root),history:[request("user","HARNESS_QA_HTML สร้างตาราง HTML") ]});
    assert.equal(html.status,"completed",html.error);
    assert.match(html.answer.content,/<table>/u);
  });
  await t.test("ordinary conversation does not invoke Web Research",async()=>{
    const result=await run({room:newRoom(root),history:[request("user","HARNESS_QA_WEB อาหารไทยมีอะไรน่าสนใจบ้าง")]});
    assert.equal(result.status,"completed",result.error);
    assert.deepEqual(result.answer.events,[]);
  });
  assert.ok(requests.some(record=>record.scenario==="FOLLOWUP"));
  assert.deepEqual(errors,[]);
  assert.equal((await readdir(root)).some(item=>item==="workspace-that-was-moved"),false);
});
