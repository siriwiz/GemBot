import assert from "node:assert/strict";
import { test } from "node:test";
import { codexToolReply, parseNativeToolReply } from "../lib/native-tools.mjs";

const tools = [{ name: "read_file" }];
const action = JSON.stringify({ tool_calls: [{ name: "read_file", arguments: { path: "report.txt" } }] });

test("Codex commentary does not contaminate its final Prism tool envelope", () => {
  const buffer = codexToolReply();
  buffer.delta("intro", "I'll review the files.");
  buffer.complete({ type: "agentMessage", id: "intro", phase: "commentary", text: "I'll review the files." });
  buffer.delta("final", action.slice(0, 30));
  buffer.delta("final", action.slice(30));
  buffer.complete({ type: "agentMessage", id: "final", phase: "final_answer", text: action });
  buffer.complete({ type: "agentMessage", id: "intro", phase: "commentary", text: "I'll review the files." });
  assert.deepEqual(parseNativeToolReply(buffer.text(), tools, () => "fixture"), {
    type: "calls", calls: [{ id: "call_fixture", type: "function", function: { name: "read_file", arguments: '{"path":"report.txt"}' } }],
  });
});

test("Tool bridge accepts final prose and requires complete, allowed JSON before acting", () => {
  assert.deepEqual(parseNativeToolReply("The draft still needs review.", tools), { type: "text", text: "The draft still needs review." });
  assert.equal(parseNativeToolReply('{"answer":"I reviewed the draft."}', tools).text, "I reviewed the draft.");
  assert.throws(() => parseNativeToolReply('{"tool_calls":[{"name":"read_file"', tools), /malformed/);
  assert.throws(() => parseNativeToolReply('{"tool_calls":[{"name":"shell","arguments":{}}]}', tools), /permissions/);
  assert.throws(() => parseNativeToolReply('Here is the tool I propose: ' + action, tools), /malformed/);
  const commentary = codexToolReply();
  commentary.complete({ type: "agentMessage", id: "only", phase: "commentary", text: "Still working." });
  assert.equal(commentary.text(), "");
  commentary.delta("legacy", "Plain final");
  assert.equal(commentary.text(), "Plain final");
});



test("required native actions expose only permitted tool names and strict input schemas", async () => {
  const { nativeActionSchema } = await import("../lib/native-tools.mjs");
  const schema=nativeActionSchema([{name:"read_web_page",parameters:{type:"object",properties:{url:{type:"string"},optional:{type:"boolean"}},required:["url"]}}]);
  const action=schema.properties.tool_calls.items.anyOf[0];
  assert.deepEqual(action.properties.name.enum,["read_web_page"]);
  assert.deepEqual(Object.keys(action.properties.arguments.properties),["url"]);
  assert.equal(action.properties.arguments.additionalProperties,false);
  assert.deepEqual(schema.required,["tool_calls"]);
});

test("a malformed final packet retries only the model once and preserves completed action evidence",async()=>{
 const {withNativeReplyRepair}=await import("../lib/native-tools.mjs");
 const completed=[{role:"tool",content:JSON.stringify({memorySaved:true,id:"already-completed-memory"})}];
 let attempts=0,repairs=0;
 const result=await withNativeReplyRepair(()=>{attempts++;return parseNativeToolReply('{"answer":"bad\njson"}',tools);},()=>{repairs++;assert.equal(JSON.parse(completed[0].content).id,"already-completed-memory");return parseNativeToolReply('{"answer":"บันทึกเรียบร้อย"}',tools);});
 assert.equal(attempts,1);assert.equal(repairs,1);assert.equal(result.text,"บันทึกเรียบร้อย");
 await assert.rejects(withNativeReplyRepair(()=>{throw new Error("The account model returned malformed Prism tool JSON.");},()=>{throw new Error("second failure");}),/second failure/);
 let unsafeRetry=false;await assert.rejects(withNativeReplyRepair(()=>parseNativeToolReply('{"tool_calls":[{"name":"shell","arguments":{}}]}',tools),()=>{unsafeRetry=true;}),/permissions/);assert.equal(unsafeRetry,false);
});

test('a rejected inert native proposal repairs its format once, but an external abort never repairs',async()=>{
 const {withNativeReplyRepair}=await import('../lib/native-tools.mjs');let repairs=0;
 const denied=new Error('OpenCode requested native execution instead of an allowed Prism tool. No native code was executed.');
 assert.equal(await withNativeReplyRepair(()=>{throw denied},()=>{repairs++;return 'repaired';}),'repaired');assert.equal(repairs,1);
 const abort=new AbortController();abort.abort();await assert.rejects(withNativeReplyRepair(()=>{throw denied},()=>{repairs++},abort.signal));assert.equal(repairs,1);
});
