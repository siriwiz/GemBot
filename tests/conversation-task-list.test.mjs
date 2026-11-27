import test from 'node:test';import assert from 'node:assert/strict';
import {conversationRuns,conversationTaskRows,taskCategory,taskElapsed} from '../lib/conversation-task-list.mjs';
test('conversation run list scopes by chat and deduplicates recorded plans against newer server revisions',()=>{
 const chat={id:'one',messages:[{missionRun:{id:'r',revision:1,startedAt:10}}]};
 const rows=conversationRuns(chat,[{id:'r',chatId:'one',revision:2,startedAt:10},{id:'other',chatId:'two',revision:5},{id:'r',chatId:'one',revision:0}]);
 assert.equal(rows.length,1);assert.equal(rows[0].revision,2);
});
test('team tasks retain run/task identities and individual outcomes; failed work stays visible',()=>{
 const rows=conversationTaskRows([{id:'r',status:'failed',startedAt:100,updatedAt:8000,teamPlan:{tasks:[{id:'a',title:'Build',status:'completed',agentId:'builder'},{id:'b',title:'QA',status:'failed',agentId:'qa'}]}}]);
 assert.equal(rows[0].id,'r:a');assert.equal(rows[0].agentId,'builder');assert.equal(taskCategory(rows[0].status),'completed');assert.equal(taskCategory(rows[1].status),'waiting');
 assert.equal(taskCategory('running'),'running');assert.equal(taskCategory('approval'),'waiting');assert.equal(taskCategory('stopped'),'waiting');
});
test('ordinary chat runs remain inspectable without artificial plan tasks',()=>{
 const [row]=conversationTaskRows([{id:'r',status:'running',agentId:'one',lastUser:{content:'Explain this\nLong detail'},startedAt:100}]);
 assert.equal(row.title,'Explain this');assert.equal(row.taskId,undefined);assert.equal(row.runId,'r');
});
test('completed elapsed time freezes and missing evidence never fabricates a duration',()=>{
 assert.equal(taskElapsed({startedAt:1000,finishedAt:62000,status:'completed'},200000),'1m 1s');
 assert.equal(taskElapsed({startedAt:1000,status:'running'},5000),'4s');
 assert.equal(taskElapsed({status:'completed'},5000),'');assert.equal(taskElapsed({startedAt:1000,status:'failed'},5000),'');
});
