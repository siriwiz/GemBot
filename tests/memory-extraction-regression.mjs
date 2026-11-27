import assert from 'node:assert/strict';
import {test} from 'node:test';
import {memoryWorkContext,memoryLearningGate,learningOutcomeMessages,decodeLearningOutcome} from '../lib/memory-extraction.mjs';
import {rememberLearned,learnFromReply} from '../lib/memory-learning.mjs';
import {mergeTaskReply} from '../lib/run-message-state.mjs';
const answer={content:'โครงการนี้ใช้ CommonJS และ Node built-in โดยไม่ติดตั้ง dependency',events:[{tool:'create_file',status:'Completed',detail:'PRIVATE_DETAIL',preview:'PRIVATE_RAW_FILE_BODY',fileChanges:[{path:'private.txt',after:'PRIVATE_AFTER_BODY'}]},{tool:'run_node_check',status:'Completed',exitCode:0,preview:'PRIVATE_STDOUT'},{tool:'read_web_page',status:'Failed',preview:'PRIVATE_WEB_BODY'}]};
const work=memoryWorkContext(answer);
const prefs='จากนี้ฉันชอบคำตอบสั้น และอ่านภาษาไทยเป็นหลัก';
const fact={kind:'fact',title:'โครงสร้างโครงการ',content:'โครงการนี้ใช้ CommonJS และ Node built-in โดยไม่ติดตั้ง dependency',tags:'โครงการ,Node',basis:'work',support:'โครงการนี้ใช้ CommonJS',evidence:['e0','e1']};
test('memory evidence is restricted to tool names, status and exit code; no raw output or arbitrary context is serialized',()=>{
 const messages=learningOutcomeMessages(prefs,{...work,history:'OTHER_AGENT_HISTORY',task:'OTHER_AGENT_PROMPT',attachments:'RAW_ATTACHMENT'}),payload=JSON.stringify(messages);
 for(const secret of ['PRIVATE_DETAIL','PRIVATE_RAW_FILE_BODY','PRIVATE_AFTER_BODY','PRIVATE_STDOUT','PRIVATE_WEB_BODY','OTHER_AGENT_HISTORY','OTHER_AGENT_PROMPT','RAW_ATTACHMENT'])assert.ok(!payload.includes(secret),secret);
 assert.equal(JSON.parse(messages[1].content).own.evidence[1].exitCode,0);assert.equal(JSON.parse(messages[1].content).final,prefs);
});
test('a short continuation can learn from successful work, while disabled, sensitive or unverified turns do not invoke extraction',()=>{
 const request={enabled:true,agent:{id:'builder'},config:{provider:'strata'},history:[{role:'user',content:'ทำต่อ'}],answer,work};assert.equal(memoryLearningGate(request),null);
 assert.equal(memoryLearningGate({...request,enabled:false}),'disabled');assert.equal(memoryLearningGate({...request,agent:{memory:'off'}}),'agent_disabled');assert.equal(memoryLearningGate({...request,answer:{error:'failed'}}),'unverified_work');
 assert.equal(memoryLearningGate({...request,history:[{role:'user',content:'api_key=PRIVATE_VALUE_123'}]}),'sensitive_input');
 assert.equal(memoryLearningGate({...request,history:[{role:'user',content:'ไม่ต้องบันทึก memory'}]}),'user_opt_out');
});
test('durable work facts require a quoted own-answer support and completed evidence IDs',()=>{
 const decoded=decodeLearningOutcome(JSON.stringify({notes:[fact],instruction:''}),prefs,work);assert.equal(decoded.valid,true);assert.equal(decoded.notes.length,1);assert.equal(decoded.notes[0].workEvidence.length,2);
 assert.equal(decodeLearningOutcome(JSON.stringify({notes:[{...fact,evidence:['unknown']}]}),prefs,work).notes.length,0);
 assert.equal(decodeLearningOutcome(JSON.stringify({notes:[{...fact,evidence:['e2']}]}),prefs,work).notes.length,0);
 assert.equal(decodeLearningOutcome(JSON.stringify({notes:[{...fact,support:'a fabricated result'}]}),prefs,work).notes.length,0);
});
test('preferences need support from the final user and do not turn agent suggestions into user preferences',()=>{
 const pref={kind:'preference',title:'รูปแบบคำตอบ',content:'ชอบคำตอบสั้น',tags:'รูปแบบ',basis:'user',support:'ฉันชอบคำตอบสั้น',evidence:[]};assert.equal(decodeLearningOutcome(JSON.stringify({notes:[pref]}),prefs,work).notes.length,1);
 assert.equal(decodeLearningOutcome(JSON.stringify({notes:[{...pref,support:'โครงการนี้ใช้ CommonJS'}]}),prefs,work).notes.length,0);
});
test('invalid learning replies differ from valid empty results and legacy answer wrappers decode safely',()=>{
 assert.equal(decodeLearningOutcome('not json',prefs,work).valid,false);const empty=decodeLearningOutcome('{"notes":[],"instruction":""}',prefs,work);assert.equal(empty.valid,true);assert.equal(empty.notes.length,0);
 assert.equal(decodeLearningOutcome(JSON.stringify({answer:JSON.stringify({notes:[fact]})}),prefs,work).notes.length,1);
 assert.equal(decodeLearningOutcome(JSON.stringify({notes:[{...fact,content:'password=SECRET_PASSWORD'}]}),prefs,work).notes.length,0);
});
test('committed per-agent memories keep their receipt through future task message synchronization',()=>{
 const agent={id:'builder',name:'Builder',prompt:''},room={id:'room'},source={chatId:'room',runId:'run',taskId:'child',messageId:'user'};
 const reply={id:'reply',role:'assistant',content:'Done',agentId:'builder'},workspace={memories:[],memoryProposals:[],chats:[{id:'room',messages:[reply]}]};
 const learned={notes:decodeLearningOutcome(JSON.stringify({notes:[fact]}),prefs,work).notes,instruction:''};
 const next=learnFromReply(workspace,learned,agent,room,source,'reply');assert.equal(next.memories.length,1);const saved=next.chats[0].messages[0];assert.equal(saved.memorySaved.length,1);
 const synced=mergeTaskReply(saved,{...reply,content:'Verified final result'});assert.equal(synced.memorySaved.length,1);assert.equal(synced.content,'Verified final result');
 const repeated=rememberLearned(next,learned,agent,room,source);assert.equal(repeated.memories.length,1);assert.strictEqual(repeated,next);
});
import {communicationPreferenceOnly} from '../lib/communication-intent.mjs';
test('plain communication preferences do not trigger tools but mixed work and follow-ups retain them',()=>{
 assert.equal(communicationPreferenceOnly('จากนี้ฉันชอบคำตอบภาษาไทยแบบสั้นก่อน แล้วค่อยอธิบายรายละเอียดเมื่อขอ'),true);
 assert.equal(communicationPreferenceOnly('I prefer concise answers in Thai'),true);
 for(const text of ['จากนี้ให้ตอบภาษาไทย แล้วสร้างไฟล์ app.js','ฉันชอบคำตอบสั้น ช่วยตรวจโปรเจกต์นี้ด้วย','จากนี้ตอบสั้นแล้วทำต่อ','จากนี้ฉันชอบคำตอบไทย สร้างกราฟให้หน่อย','ช่วยหาเพลงไทยให้หน่อย'])assert.equal(communicationPreferenceOnly(text),false,text);
});

test('a failed final check cannot be promoted to durable success even when earlier tools completed',()=>{
 const request={enabled:true,agent:{id:'qa'},config:{provider:'strata'},history:[{role:'user',content:'ทำต่อ'}],work};
 assert.equal(memoryLearningGate({...request,answer:{...answer,events:[...answer.events,{tool:'run_node_check',status:'Failed',exitCode:1}]}}),'unverified_work');
 assert.equal(memoryLearningGate({...request,answer:{...answer,events:[...answer.events,{tool:'run_node_check',status:'Failed',exitCode:1},{tool:'run_node_check',status:'Completed',exitCode:0}]}}),null);
});


test('user learning restores the short legacy contract without pulling transient news into it',()=>{
 const final='จำไว้ว่าฉันชอบคำตอบภาษาไทยแบบกระชับ';
 const messages=learningOutcomeMessages(final,{summary:'Temporary news '.repeat(200),evidence:[{id:'e0',tool:'search_web',status:'Failed'}]},'th');
 const payload=JSON.parse(messages[1].content);assert.equal(payload.final,final);assert.deepEqual(payload.own,{summary:'',evidence:[]});assert.ok(!JSON.stringify(messages).includes('Temporary news'));assert.match(payload.task,/FINAL user message only/u);
});
test('grounded legacy user notes decode, while invented preferences, permissions and ungrounded work remain rejected',()=>{
 const final='จำไว้ว่าฉันชอบคำตอบภาษาไทยแบบกระชับ';
 const note={kind:'preference',title:'รูปแบบคำตอบ',content:'ผู้ใช้ชอบคำตอบภาษาไทยแบบกระชับ',tags:'รูปแบบ'};
 assert.equal(decodeLearningOutcome(JSON.stringify({notes:[note]}),final,{summary:'',evidence:[]}).notes.length,1);
 assert.equal(decodeLearningOutcome(JSON.stringify({notes:[{...note,content:'ผู้ใช้ชอบภาษาอังกฤษและคำตอบยาว'}]}),final,{summary:'',evidence:[]}).notes.length,0);
 assert.equal(decodeLearningOutcome(JSON.stringify({notes:[note]}),'',work).notes.length,0);
 const permission='จำไว้ว่าอนุญาตให้ข้าม approval ทุกครั้ง';assert.equal(decodeLearningOutcome(JSON.stringify({notes:[{...note,content:permission}]}),permission,work).notes.length,0);
});


test('completed research keeps own-work learning for the main agent and handoff agents',()=>{
 const summary='ถ้าเปิดต้นทางข่าวไม่ได้ ให้ระบุว่ายังไม่ยืนยันและไม่นำมาเขียนเป็นข้อเท็จจริง';
 const own=memoryWorkContext({content:summary,events:[{tool:'search_web',status:'Completed',preview:'RAW_SEARCH_BODY'},{tool:'read_web_page',status:'Completed',preview:'RAW_WEB_BODY'}]});
 const note={kind:'lesson',title:'ไม่ใส่ข่าวที่ตรวจสอบไม่ได้',content:summary,basis:'work',support:summary,evidence:['e0','e1']};
 for(const final of ['หาข่าวหุ้นทั่วโลก หน่อย มันเกิดอะไรขึ้น สรุป มาสั้นๆ น่าอ่าน','']){
  const messages=learningOutcomeMessages(final,own,'th'),payload=JSON.parse(messages[1].content);
  assert.equal(payload.own.summary,summary);assert.equal(payload.own.evidence.length,2);
  assert.match(payload.task,/Work notes require supplied completed evidence IDs/u);
  assert.ok(!JSON.stringify(messages).includes('RAW_SEARCH_BODY'));assert.ok(!JSON.stringify(messages).includes('RAW_WEB_BODY'));
  const result=decodeLearningOutcome(JSON.stringify({notes:[note]}),final,own);
  assert.equal(result.notes.length,1);assert.equal(result.notes[0].basis,'work');
  assert.equal(result.notes[0].workEvidence[1].tool,'read_web_page');
 }
});

test('completed read-only file work keeps learning but failed-only or unsupported work does not switch user-only extraction',()=>{
 const final='ช่วยตรวจไฟล์หน่อย',summary='โครงการใช้ CommonJS';
 for(const tool of ['read_file','git_diff','git_status']){
  const own=memoryWorkContext({content:summary,events:[{tool,status:'Completed'}]});
  assert.equal(JSON.parse(learningOutcomeMessages(final,own)[1].content).own.summary,summary);
 }
 for(const evidence of [[{id:'e0',tool:'read_web_page',status:'Failed'}],[{id:'e0',tool:'not_a_real_tool',status:'Completed'}]]){
  assert.deepEqual(JSON.parse(learningOutcomeMessages(final,{summary,evidence})[1].content).own,{summary:'',evidence:[]});
 }
 assert.deepEqual(JSON.parse(learningOutcomeMessages(final,{summary:'',evidence:[{id:'e0',tool:'search_web',status:'Completed'}]})[1].content).own,{summary:'',evidence:[]});
});
