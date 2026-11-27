import {test} from 'node:test';
import assert from 'node:assert/strict';
import {joinsPreviousMessage} from '../lib/chat-presentation.mjs';
test('groups consecutive messages only for the same speaker, short interval and task scope',()=>{
 const a={role:'assistant',agentId:'builder',at:1700000000000};assert.equal(joinsPreviousMessage(a,{...a,at:a.at+20000}),true);
 for(const b of [{...a,agentId:'reviewer'},{...a,at:a.at+180001},{...a,at:a.at-1},{...a,error:'failed'},{...a,missionReply:{taskId:'new'}},{...a,taskInspection:{id:'task'}},{...a,role:'user'},{...a,at:undefined}])assert.equal(joinsPreviousMessage(a,b),false);
 assert.equal(joinsPreviousMessage(null,a),false);
});
