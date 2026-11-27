import assert from 'node:assert/strict';
import {test} from 'node:test';
import {proposedPrismCalls,openPrismToolMailbox} from '../lib/opencode-tool-mailbox.mjs';
const tools=[{name:'calculate',description:'Calculator',parameters:{type:'object',properties:{a:{type:'number'},b:{type:'number'},operation:{type:'string'}},required:['a','b','operation']}}];
test('native execute proposals are parsed as inert literal data, including multiple calls and result variables',()=>{
 const calls=proposedPrismCalls('const r = await tools.prism.calculate({a: -6, b: 7, operation: "multiply"}); return r;',tools);
 assert.equal(calls[0].arguments.a,-6);assert.equal(calls[0].name,'calculate');
 assert.equal(proposedPrismCalls('return [await tools.prism.calculate({a:1}), await tools.prism.calculate({a:2})];',tools).length,2);
 assert.deepEqual(JSON.parse(JSON.stringify(proposedPrismCalls('await tools.prism.calculate({nested: [true, null, {x: "ok"}]});',tools)[0].arguments)),{nested:[true,null,{x:'ok'}]});
});
test('executable arguments, native namespaces, dynamic tool names and additional effects are rejected without evaluation',()=>{
 for(const code of [
  'return await tools.opencode.calculate({a:6});',
  'return await tools.prism.missing({a:6});',
  'return await tools.prism["calculate"]({a:6});',
  'return await tools.prism.calculate({a: process.exit(1)});',
  'return await tools.prism.calculate({a: (() => { throw 42 })()});',
  'return await tools.prism.calculate({...process.env});',
  'return await tools.prism.calculate({get a(){ return 6 }});',
  'return await tools.prism.calculate({a: 6}); process.exit(1);',
  'const r = await tools.prism.calculate({a:6}); console.log(r);',
  'return await tools.prism.calculate({a:NaN});',
  'return await tools.prism.calculate({a:1e999});',
  'return await tools.prism.calculate({a:1,a:2});',
 ])assert.throws(()=>proposedPrismCalls(code,tools));
 assert.throws(()=>proposedPrismCalls(Array.from({length:5},()=> 'await tools.prism.calculate({a:1});').join(''),tools));
});
test('mailbox exposes only this turn tools and captures once without executing; authorization is required',async t=>{
 const captured=[],box=await openPrismToolMailbox(tools,calls=>captured.push(calls));t.after(()=>box.close());
 const url=box.descriptor.url,headers={'content-type':'application/json',authorization:box.descriptor.headers[0].value};
 const send=async(method,params)=>{const r=await fetch(url,{method:'POST',headers,body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})});assert.equal(r.status,200);return r.json()};
 assert.equal((await fetch(url,{method:'POST',body:'{}'})).status,401);
 assert.deepEqual((await send('tools/list')).result.tools.map(tool=>tool.name),['calculate']);
 assert.ok((await send('tools/call',{name:'run_command',arguments:{command:'NO'}})).error);assert.equal(captured.length,0);
 assert.ok((await send('tools/call',{name:'calculate',arguments:{a:6,b:7,operation:'multiply'}})).result);assert.equal(captured.length,1);
 assert.ok((await send('tools/call',{name:'calculate',arguments:{a:6,b:7,operation:'multiply'}})).error);assert.equal(captured.length,1);
});

test('independent Promise.all proposals and literal argument bindings are captured without executing code',()=>{
 const code='const op="multiply"; const [a,b] = await Promise.all([tools.prism.calculate({a:6,b:7,operation:op}),tools.prism.calculate({a:8,b:9,operation:op})]); return {a,b};';
 const calls=proposedPrismCalls(code,tools);assert.equal(calls.length,2);assert.equal(calls[0].arguments.operation,'multiply');
 assert.equal(proposedPrismCalls('const x="multi"; return await tools.prism.calculate({operation:x+"ply", a:6,b:7});',tools)[0].arguments.operation,'multiply');
 assert.throws(()=>proposedPrismCalls('const r=await tools.prism.calculate({a:6}); return tools.prism.calculate({a:r});',tools),'Queued results cannot become fabricated arguments');
});

test('zero-argument tools with no required input are normalized to an empty object',()=>{
 const names=[...tools,{name:'list_tasks',parameters:{type:'object',required:[]}}];
 const calls=proposedPrismCalls('return await Promise.all([tools.prism.list_tasks(), tools.prism.calculate({a:6,b:7,operation:"multiply"})]);',names);
 assert.deepEqual(JSON.parse(JSON.stringify(calls[0].arguments)),{});assert.throws(()=>proposedPrismCalls('return tools.prism.calculate();',names));
});

test('Promise.allSettled is an inert independent proposal batch, not a native promise execution',()=>{
 const calls=proposedPrismCalls('const results=await Promise.allSettled([tools.prism.calculate({a:6,b:7,operation:"multiply"})]); return results;',tools);assert.equal(calls.length,1);
});
