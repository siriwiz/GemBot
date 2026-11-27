import test from "node:test";
import assert from "node:assert/strict";
import { runTelemetry, runAnalytics, recordRunTiming } from "../lib/run-observability.mjs";
const run = extra => ({id:"r",status:"completed",startedAt:1000,updatedAt:5000,answer:{id:"a",events:[]},...extra});
const check = {tool:"run_node_check",name:"Run check",status:"Completed",exitCode:0,detail:"check.cjs",elapsedMs:120};
test("completion alone is delivered, a real passing check is verified",()=>{
 assert.equal(runTelemetry(run()).outcome,"delivered");
 assert.equal(runTelemetry(run({answer:{id:"a",events:[check]}})).verified,true);
 assert.equal(runTelemetry(run({status:"failed",answer:{id:"a",events:[check]}})).verified,false);
});
test("later edits and failed checks invalidate an earlier passing check",()=>{
 for(const event of [{tool:"write_project_file",status:"Completed",fileChanges:[{}]},{...check,status:"Failed",exitCode:1}]) assert.equal(runTelemetry(run({answer:{events:[check,event]}})).verified,false);
});
test("journal and final answer are not double counted; repeated real calls remain separate",()=>{
 const t=runTelemetry(run({steps:{one:{result:{activity:check}}},answer:{id:"a",events:[check,check]}}));
 assert.equal(t.tools[0].completed,2);
});
test("recovery requires verification and recorded errors; cancelled runs excluded from rates",()=>{
 const rows=[run({id:"one",answer:{id:"a",events:[{...check,status:"Failed",exitCode:1},check]}}),run({id:"two",status:"failed"}),run({id:"three",status:"stopped"}),run({id:"four"})];
 const a=runAnalytics(rows);assert.equal(a.recovered,1);assert.equal(a.errorRuns,2);assert.equal(a.evaluated,3);assert.equal(a.verifiedRate,1/3);assert.equal(a.failedRate,1/3);assert.equal(a.firstPass,0);
});
test("phase timings accumulate observed intervals without counting stopped or offline gaps",()=>{
 const r=run({status:"running",phase:"thinking"});recordRunTiming(r,1000);r.phase="tools";recordRunTiming(r,2000);r.status="approval";recordRunTiming(r,2300);r.status="completed";recordRunTiming(r,3300);recordRunTiming(r,9900);
 assert.deepEqual(r.observability.durations,{model:1000,tools:300,approval:1000});
 const live=run({status:"running",phase:"thinking"});recordRunTiming(live,1000);const t=runTelemetry(live,"running",2000);const a=runAnalytics([{...live,telemetry:t}],3000);assert.equal(a.rows[0].telemetry.timings.model,2000);
 assert.equal(runTelemetry(run()).timings,null);
});
test("tokens, model rate, memory and handoff ledger use recorded evidence only",()=>{
 const r=run({usage:[{id:"u",totalTokens:150,tokensPerSecond:20,rateMs:1000},{id:"v",totalTokens:50,tokensPerSecond:40,rateMs:1000}],answer:{id:"a",events:[],memoryReferences:[{id:"m",title:"Preference"}],memorySaved:[{id:"s",title:"Lesson"}]},memories:[{id:"s",title:"Lesson"}],teamPlan:{tasks:[{id:"t",agentId:"builder",parentTaskId:"p",status:"completed"}]}});
 const t=runTelemetry(r);assert.equal(t.tokens,200);assert.equal(t.rate,30);assert.equal(t.memory.saved.length,1);assert.equal(t.memory.used.length,1);assert.equal(runAnalytics([r]).delegated.length,1);
 assert.equal(runTelemetry(run()).rate,null);
});

test("multi-model runs attribute tokens and rates to the model that actually generated them",()=>{
 const r=run({usage:[{id:"one",model:"A",provider:"custom",connectionId:"a",totalTokens:100,tokensPerSecond:20,rateMs:1000},{id:"two",model:"B",provider:"strata",connectionId:"b",totalTokens:300,tokensPerSecond:40,rateMs:2000}]});
 const models=runAnalytics([r]).models;assert.equal(models.length,2);assert.equal(models[0].name,"B");assert.equal(models[0].tokens,300);assert.equal(models[0].rate,40);assert.equal(models[1].tokens,100);
});
