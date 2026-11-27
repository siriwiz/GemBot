import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {appConnector} from '../lib/app-services.mjs';
const base=(process.env.PRISM_TEST_URL||'http://127.0.0.1:3213')+'/api/agent';
test('local API hides secrets, rejects foreign origins and renders failed OAuth callbacks safely',async()=>{
 const owner=randomUUID(),payload={action:'app_connections',operation:'list',owner};const r=await fetch(base,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload)});assert.equal(r.status,200);assert.deepEqual(await r.json(),{accounts:[],clients:{}});
 const cross=await fetch(base,{method:'POST',headers:{'content-type':'application/json',origin:'https://other.invalid','sec-fetch-site':'cross-site'},body:JSON.stringify(payload)});assert.equal(cross.status,403);
 const malformed=await fetch(base,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({...payload,owner:'../../outside'})});assert.equal(malformed.status,400);
 const callback=await fetch(new URL('/api/apps/callback?state=invalid&code=invalid',base));assert.equal(callback.status,400);assert.equal(callback.headers.get('cache-control'),'no-store');assert.match(callback.headers.get('content-security-policy'),/frame-ancestors 'none'/);assert.match(await callback.text(),/Connection incomplete/);
});
test('an agent gets granted app schemas, calls the connector and receives its real disconnected-account error',{timeout:30000},async t=>{
 let sawTool=false,sawResult=false;const mock=createServer(async(req,res)=>{let raw='';for await(const part of req)raw+=part;const body=JSON.parse(raw),messages=body.messages||[],result=messages.findLast(m=>m.role==='tool');let delta;
 if(result){assert.match(result.content,/disconnected/i);sawResult=true;delta={content:'The app account is disconnected. Reconnect Gmail in Settings.'};}
 else{const app=(body.tools||[]).find(item=>item.function.description.includes('Search Gmail'));assert.ok(app,'Gmail search schema must reach the selected model');sawTool=true;delta={tool_calls:[{index:0,id:'app-call',type:'function',function:{name:app.function.name,arguments:JSON.stringify({query:'is:unread'})}}]};}
 res.writeHead(200,{'content-type':'text/event-stream'});res.end('data: '+JSON.stringify({choices:[{delta}]})+'\n\ndata: [DONE]\n\n');});await new Promise(resolve=>mock.listen(0,'127.0.0.1',resolve));t.after(()=>{mock.closeAllConnections();mock.close();});
 const owner=randomUUID(),id=randomUUID();const api=async(operation,fields={})=>{const res=await fetch(base,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'run_center',owner,operation,...fields})});const value=await res.json();assert.ok(res.ok,value.error);return value;};
 const connector=appConnector({id:randomUUID(),service:'gmail',label:'fixture@example.test'},owner);
 await api('start',{id,room:{id:randomUUID(),title:'App tool fixture',mode:'chat',direct:true,agentId:'apps-qa'},agent:{id:'apps-qa',name:'Apps QA',prompt:'Use the connected Gmail tool when asked; report errors accurately.',memory:'off',toolAccess:'all',toolPacks:[]},config:{provider:'custom',url:'http://127.0.0.1:'+mock.address().port+'/v1',model:'apps-fixture'},builtins:false,memoryLearning:false,connectors:[connector],history:[{id:randomUUID(),role:'user',content:'APP_RUNTIME Search Gmail for unread messages.',at:Date.now()}]});
 let final;for(let i=0;i<150;i++){const {run}=await api('get',{id});if(run.status==='approval')await api('decide',{id,approvalId:run.pending.id,approved:true});if(!['running','queued','approval'].includes(run.status)){final=run;break;}await delay(60);}
 assert.ok(final,'Run should finish');assert.ok(sawTool);assert.ok(sawResult);assert.ok(final.answer.events.some(e=>e.status==='Failed'&&/disconnected/i.test(e.result||e.detail||e.preview||'')));assert.match(final.answer.content,/disconnected/i);
});
