import assert from 'node:assert/strict';
import {test} from 'node:test';
import {missionDisplayHistory} from '../lib/mission-dialogue.mjs';
import {reconcileTaskMessages,taskRecoveryRunIds,mergeTaskReply} from '../lib/run-message-state.mjs';
const member={agent:{id:'research',name:'Research',icon:'search',color:'blue'}};
function fixture(status='stopped',taskStatus='pending') {
 const task={id:'child',parentTaskId:'root',role:'builder',agentId:'research',title:'Research',prompt:'Read source',attempts:1,startedAt:100,status:taskStatus,dependsOn:[],answer:{content:'Partial work',thought:'Partial thought',events:[{id:'tool',tool:'read_web_page',status:'Running',preview:'partial evidence'}]}};
 return {id:'run',status,startedAt:90,input:{roomAgents:[member]},teamPlan:{tasks:[task],replies:[]}};
}
test('stopped nested tasks with pending state publish a terminal reply with the same identity and preserved work',()=>{
 const run=fixture(),[reply]=missionDisplayHistory(run);assert.equal(reply.id,'mission:run:reply:child:1');assert.equal(reply.taskLive,false);assert.equal(reply.missionReply.result,'stopped');assert.equal(reply.content,'Partial work');assert.equal(reply.thought,'Partial thought');assert.equal(reply.events[0].status,'Stopped');assert.equal(reply.events[0].preview,'partial evidence');
});
test('interrupted server snapshots cannot present raw running tasks as live',()=>{
 const run=fixture('interrupted','running'),[reply]=missionDisplayHistory(run);assert.equal(reply.taskLive,false);assert.equal(reply.missionReply.result,'interrupted');assert.equal(reply.events[0].status,'Interrupted');
});
test('active task streaming is retained, while unstarted pending tasks do not create fake messages',()=>{
 const run=fixture('running','running');assert.equal(missionDisplayHistory(run)[0].taskLive,true);run.teamPlan.tasks[0].status='pending';delete run.teamPlan.tasks[0].startedAt;assert.equal(missionDisplayHistory(run).length,0);
});
test('completed replies are never relabelled as interrupted when their parent stops later',()=>{
 const run=fixture();const saved={id:'saved',content:'Done',role:'assistant',missionReply:{runId:'run',taskId:'completed',result:'completed'}};run.teamPlan.replies=[saved];const replies=missionDisplayHistory(run);assert.strictEqual(replies[0],saved);assert.equal(replies[1].taskLive,false);
});
test('legacy stale placeholders are reconciled even when no new server reply exists, without affecting another run',()=>{
 const run=fixture('stopped');const old={id:'legacy-id',taskLive:true,content:'Keep this',events:[{tool:'read_file',status:'Running'}],missionReply:{runId:'run',taskId:'child',attempt:1}};const other={...old,id:'other',missionReply:{runId:'other-run',taskId:'child'}};
 const result=reconcileTaskMessages([old,other],run);assert.equal(result[0].taskLive,false);assert.equal(result[0].content,'Keep this');assert.equal(result[0].missionReply.result,'stopped');assert.strictEqual(result[1],other);assert.equal(old.taskLive,true);
});
test('old task attempts close independently while the current attempt remains live',()=>{
 const run=fixture('running','running');run.teamPlan.tasks[0].attempts=2;
 const old={taskLive:true,missionReply:{runId:'run',taskId:'child',attempt:1}},current={taskLive:true,missionReply:{runId:'run',taskId:'child',attempt:2}};
 const result=reconcileTaskMessages([old,current],run);assert.equal(result[0].taskLive,false);assert.equal(result[0].missionReply.result,'interrupted');assert.strictEqual(result[1],current);
});
test('recovery looks up stale references directly and does not continually refetch verified live tasks',()=>{
 const message={taskLive:true,missionReply:{runId:'old-run'}};const workspace={chats:[{id:'room',messages:[message]}],runSync:[{id:'old-run',revision:9,status:'stopped'}]};
 assert.deepEqual(taskRecoveryRunIds(workspace,'room'),['old-run']);workspace.runSync[0]={id:'old-run',revision:10,status:'running',taskStateVersion:1};assert.deepEqual(taskRecoveryRunIds(workspace,'room'),[]);
});
test('terminal incoming placeholders retain unsynced local partial text instead of erasing it',()=>{
 const before={content:'Local partial',thought:'Local thought',taskLive:true};const next={content:'',taskLive:false,taskStatusLabel:'หยุดแล้ว'};const result=mergeTaskReply(before,next);assert.equal(result.content,'Local partial');assert.equal(result.thought,'Local thought');assert.equal(result.taskLive,false);
});
