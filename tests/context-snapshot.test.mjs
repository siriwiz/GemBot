import {test} from 'node:test';
import assert from 'node:assert/strict';
import {captureContext,latestContext} from '../lib/context-snapshot.mjs';
test('context records request metadata and known references, never raw prompts, outputs, credentials or a fabricated model window',()=>{
 const result=captureContext({agent:{id:'builder',name:'Builder',prompt:'PRIVATE_AGENT_PROMPT',personality:'PRIVATE_PERSONALITY'},config:{model:'qwen',provider:'strata',key:'PRIVATE_KEY',contextLength:999999},messages:[{role:'system',content:'PRIVATE_AGENT_PROMPT PRIVATE_PERSONALITY'},{role:'user',content:'Read sales.csv artifact-1 PRIVATE_RAW_FILE'},{role:'tool',content:JSON.stringify({path:'data/sales.csv',output:'PRIVATE_OUTPUT',password:'PRIVATE_PASSWORD'})}],attachments:[{name:'sales.csv',text:'PRIVATE_ATTACHMENT'},{name:'unused.csv',text:'PRIVATE_UNUSED'}],artifacts:[{id:'artifact-1',title:'Sales report'},{id:'artifact-2',title:'Unused'}],memories:[{id:'memory-1',title:'Concise replies',content:'PRIVATE_MEMORY'}],skills:['Data review'],tools:[{name:'read_file',description:'READ_TOOL'}],historyCount:9,now:123});
 const text=JSON.stringify(result);for(const secret of ['PRIVATE_AGENT_PROMPT','PRIVATE_PERSONALITY','PRIVATE_KEY','PRIVATE_RAW_FILE','PRIVATE_OUTPUT','PRIVATE_PASSWORD','PRIVATE_ATTACHMENT','PRIVATE_UNUSED','PRIVATE_MEMORY'])assert.ok(!text.includes(secret),secret);
 assert.equal(result.contextWindow,null);assert.equal(result.messageCount,3);assert.equal(result.toolCount,1);assert.equal(result.artifacts.length,1);assert.deepEqual(result.files.map(f=>f.name),['sales.csv','data/sales.csv']);assert.equal(result.reportedInputTokens,null);assert.ok(result.estimatedInputTokens>0);assert.equal(result.instructions.length,3);
});
test('context distinguishes compaction, API counts and estimates without pretending older messages have source details',()=>{
 const snapshot=captureContext({messages:[{role:'user',content:'Earlier conversation excerpts and recorded tool evidence. []'},{role:'tool',content:'{"compacted":true,"excerpt":"old"}'}]});
 assert.equal(snapshot.compacted,true);assert.equal(snapshot.compactedToolResults,1);
 const chat={messages:[{id:'one',role:'assistant',contextSnapshot:snapshot}]};assert.equal(latestContext(chat).estimated,true);snapshot.reportedInputTokens=42;assert.equal(latestContext(chat).tokens,42);assert.equal(latestContext(chat).estimated,false);
 assert.equal(latestContext({messages:[{id:'old',role:'assistant',contextEstimate:20}]}).snapshot,null);
 assert.equal(latestContext({messages:[{role:'user',contextTokens:99}]}),null);
});

test('source matching handles multiline instructions and quoted filenames in multimodal messages',()=>{
 const prompt='First line\nSecond line';
 const result=captureContext({agent:{prompt,personality:'Calm\nand concise'},messages:[{role:'system',content:prompt+'\nCalm\nand concise'},{role:'user',content:[{type:'text',text:'Read sales "final".csv and artifact-1'}]}],attachments:[{name:'sales "final".csv'}],artifacts:[{id:'artifact-1',title:'Report'}]});
 assert.deepEqual(result.instructions,['System and tool instructions','Agent instructions','Personality and voice']);assert.equal(result.files[0].name,'sales "final".csv');assert.equal(result.artifacts.length,1);
});
