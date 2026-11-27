import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
const endpoint=(process.env.PRISM_TEST_URL||'http://127.0.0.1:3213')+'/api/agent';
test('real runtime records prepared request metadata, provider input count and source titles without copying source bodies',{timeout:30000},async t=>{
 let inspected=false;
 const server=createServer(async(req,res)=>{let raw='';for await(const chunk of req)raw+=chunk;const body=JSON.parse(raw),text=JSON.stringify(body.messages);assert.ok(text.includes('PRIVATE_AGENT_BODY'));assert.ok(text.includes('numbers.csv'));assert.ok(text.includes('PRIVATE_FILE_BODY'));inspected=true;
 res.writeHead(200,{'content-type':'text/event-stream'});res.end('data: '+JSON.stringify({choices:[{delta:{content:'The supplied data is ready for review.'}}]})+'\n\ndata: '+JSON.stringify({choices:[],usage:{prompt_tokens:89,completion_tokens:12,total_tokens:101}})+'\n\ndata: [DONE]\n\n');});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>{server.closeAllConnections();server.close();});
 const owner=randomUUID(),id=randomUUID(),room={id:randomUUID(),title:'Context QA',direct:true,agentId:'context-agent',mode:'chat'},agent={id:'context-agent',name:'Context QA',prompt:'PRIVATE_AGENT_BODY',personality:'PRIVATE_PERSONALITY_BODY',memory:'all',toolAccess:'none',toolPacks:[]};
 const api=async(operation,fields={})=>{const res=await fetch(endpoint,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'run_center',operation,owner,...fields})});const value=await res.json();assert.ok(res.ok,value.error);return value;};
 await api('start',{id,room,agent,config:{provider:'custom',url:'http://127.0.0.1:'+server.address().port+'/v1',model:'context-fixture'},toolMode:false,builtins:false,memoryLearning:false,connectors:[],skills:[],memories:[{id:'known-pref',title:'Concise report preference',content:'PRIVATE_MEMORY_BODY',kind:'preference',scope:'workspace',pinned:true}],history:[{id:randomUUID(),role:'user',content:'Read numbers.csv for this report. Answer with one short sentence.',files:[{name:'numbers.csv',text:'PRIVATE_FILE_BODY\nitem,value\na,42'}],at:Date.now()}]});
 let run;for(let i=0;i<150;i++){run=(await api('get',{id})).run;if(!['queued','running','approval'].includes(run.status))break;await delay(60);}
 assert.equal(run.status,'completed',run.error);assert.ok(inspected);const snapshot=run.answer.contextSnapshot;assert.equal(snapshot.stage,'prepared-request');assert.equal(snapshot.model,'context-fixture');assert.equal(snapshot.reportedInputTokens,89);assert.equal(run.answer.contextTokens,89);assert.equal(snapshot.contextWindow,null);assert.ok(snapshot.estimatedInputTokens>0);assert.ok(snapshot.files.some(f=>f.name==='numbers.csv'));assert.ok(snapshot.memories.some(m=>m.id==='known-pref'));for(const secret of ['PRIVATE_AGENT_BODY','PRIVATE_PERSONALITY_BODY','PRIVATE_FILE_BODY','PRIVATE_MEMORY_BODY'])assert.ok(!JSON.stringify(snapshot).includes(secret),secret);
});
