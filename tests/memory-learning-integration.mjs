import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {mkdtemp,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';

test('automatic memory collects each agent own work, records empty/invalid/off, and leaves no raw-output payload',{timeout:65000},async t=>{
 const dir=await mkdtemp(path.join(tmpdir(),'prism-memory-390-')),folder=await mkdtemp(path.join(tmpdir(),'prism-memory-project-390-')),calls=[];
 const mock=createServer(async(req,res)=>{
  let raw='';for await(const chunk of req)raw+=chunk;const body=JSON.parse(raw),messages=body.messages||[];
  const learning=messages[0]?.content?.startsWith('Extract at most three durable notes');
  const send=delta=>{res.writeHead(200,{'content-type':'text/event-stream'});res.end('data: '+JSON.stringify({choices:[{delta}]})+'\n\ndata: '+JSON.stringify({choices:[],usage:{prompt_tokens:30,completion_tokens:20,total_tokens:50}})+'\n\ndata: [DONE]\n\n')};
  if(learning){
   const p=JSON.parse(messages.at(-1).content);calls.push({model:body.model,learning:true,payload:p});
   assert.ok(!raw.includes('RAW_PRIVATE_FILE_BODY_390'));assert.ok(!raw.includes('RAW_PREVIEW_390'));
   if(p.final.includes('MEMORY_INVALID_390'))return send({content:'not a learning JSON object'});
   if(p.final.includes('MEMORY_EMPTY_390'))return send({content:'{"notes":[],"instruction":""}'});
   const notes=body.model==='builder-memory'?[{kind:'fact',title:'CommonJS ของโครงการ',content:'โครงการนี้ใช้ CommonJS และไม่ติดตั้ง dependency',tags:'โครงการ,Node',basis:'work',support:'โครงการนี้ใช้ CommonJS',evidence:[p.own.evidence.find(e=>e.tool==='create_file').id]}]:[{kind:'preference',title:'รูปแบบคำตอบที่ชอบ',content:'ผู้ใช้ชอบคำตอบสั้น',tags:'รูปแบบ',basis:'user',support:'ฉันชอบคำตอบสั้น',evidence:[]}];
   return send({content:JSON.stringify({notes,instruction:''})});
  }
  const user=messages.findLast(message=>message.role==='user')?.content||'',results=messages.filter(message=>message.role==='tool');calls.push({model:body.model,learning:false});
  const call=(name,args)=>({tool_calls:[{index:0,id:randomUUID(),type:'function',function:{name,arguments:JSON.stringify(args)}}]});
  if(user.includes('MEMORY_SINGLE_390')){const names=(body.tools||[]).map(tool=>tool.function.name);assert.ok(!names.includes('ask_agent'));assert.ok(!names.includes('tell_agent'));return send({content:'ไม่มีเพื่อนในห้องนี้ครับ'});}
  if(user.includes('MEMORY_CHILD_390'))return send(results.length?{content:'โครงการนี้ใช้ CommonJS และไม่ติดตั้ง dependency'}:call('create_file',{path:'project-note.txt',content:'RAW_PRIVATE_FILE_BODY_390\nUse CommonJS without external dependencies.'}));
  if(user.includes('MEMORY_TEAM_390'))return send(results.length?{content:'Builder สร้างไฟล์แล้ว และฉันจะตอบสั้นตามที่คุณชอบ'}:call('tell_agent',{agent:'@builder',message:'MEMORY_CHILD_390 สร้าง project-note.txt โดยใช้ CommonJS ไม่มี dependency แล้วรายงานหลักการของโครงการ'}));
  return send({content:'รับทราบครับ'});
 });await new Promise(resolve=>mock.listen(0,'127.0.0.1',resolve));t.after(()=>{mock.closeAllConnections();mock.close()});
 const base=(process.env.PRISM_TEST_URL||'http://127.0.0.1:3213')+'/api/agent';
 const owner=randomUUID(),url='http://127.0.0.1:'+mock.address().port+'/v1';
 async function api(operation,fields={}){const r=await fetch(base,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'run_center',owner,operation,...fields})});const v=await r.json();assert.ok(r.ok,v.error);return v;}
 await api('set_approval_mode',{mode:'auto'});
 const members=['lead','builder'].map(id=>({agent:{id,handle:id==='lead'?'prism':id,name:id,prompt:'ทำงานตามโจทย์และตอบไทย',localAccess:'write',memory:'auto',toolAccess:'all',toolPacks:[]},config:{provider:'strata',url,model:id==='lead'?'lead-memory':'builder-memory'},thinking:'none'}));
 async function run(prompt,extras={}){const id=randomUUID(),room={id:randomUUID(),kind:'room',title:'Memory integration',mode:'chat',projectFolder:folder,agentId:'lead'};await api('start',{id,room,roomSection:'rooms',...members[0],roomAgents:members,builtins:false,memoryLearning:true,memories:[],connectors:[],skills:[],history:[{id:randomUUID(),role:'user',content:prompt,at:Date.now()}],...extras});for(let i=0;i<200;i++){const r=(await api('get',{id})).run;if(!['queued','running'].includes(r.status)){assert.equal(r.status,'completed',r.error);return r}await delay(60)}throw new Error('Memory fixture timed out')}
 const team=await run('MEMORY_TEAM_390 ฉันชอบคำตอบสั้น ส่งให้ builder สร้างไฟล์ตามหลักการ CommonJS แล้วสรุป');
 assert.equal(team.teamPlan.tasks.length,2);assert.equal(team.learnedResults.length,2);assert.deepEqual(team.learningActivity.map(x=>x.status),['extracted','extracted']);
 assert.ok(team.learnedResults.some(x=>x.agent.id==='builder'&&x.answerId.startsWith('mission:'+team.id+':reply:')));assert.ok(team.learnedResults.some(x=>x.agent.id==='lead'));
 const child=calls.find(x=>x.learning&&x.model==='builder-memory');assert.equal(child.payload.final,'');assert.deepEqual(Object.keys(child.payload).sort(),['final','own','task']);assert.ok(!JSON.stringify(child).includes('MEMORY_TEAM_390'));
 assert.match(await readFile(path.join(folder,'project-note.txt'),'utf8'),/RAW_PRIVATE_FILE_BODY_390/);
 await run('MEMORY_SINGLE_390 ตอบธรรมดา',{memoryLearning:false,roomAgents:[members[0]]});
 const empty=await run('MEMORY_EMPTY_390 ตอบสวัสดีแบบทั่วไป');assert.equal(empty.learningActivity[0].status,'empty');
 const invalid=await run('MEMORY_INVALID_390 ตอบสั้น ๆ');assert.equal(invalid.learningActivity[0].status,'error');assert.equal(invalid.learningActivity[0].reason,'invalid_learning_reply');
 const before=calls.filter(x=>x.learning).length;const off=await run('MEMORY_OFF_390 ฉันชอบคำตอบสั้น',{memoryLearning:false});assert.equal(off.learningActivity[0].status,'skipped');assert.equal(calls.filter(x=>x.learning).length,before);
});
