import assert from "node:assert/strict";
import { test } from "node:test";
import { builtinTools } from "../lib/tool-catalog.js";
import { projectTools } from "../lib/local-tool-catalog.js";
import { advancedTools } from "../lib/advanced-tool-catalog.js";
import { conversationTools, directoryTools } from "../lib/room-context.mjs";
import { assertToolArguments, parseToolArguments, validateToolArguments } from "../lib/tool-arguments.mjs";
import { prioritizeTools, readToolGuide, toolGuide, toolGuidePrompt, toolFailureFeedback, withToolGuide } from "../lib/tool-guidance.mjs";
import { parseNativeToolReply } from "../lib/native-tools.mjs";

const tools = [...builtinTools, ...projectTools, ...advancedTools, ...conversationTools, ...directoryTools];
const named = name => tools.find(tool => tool.name === name);

test("all supplied handbook examples validate against their current catalogue schema", () => {
  let examples = 0;
  for (const tool of tools) {
    const guide = toolGuide(tool);
    assert.equal(guide.parameters, tool.parameters);
    assert.deepEqual(guide.required, tool.parameters.required || []);
    if (guide.exampleArguments) {
      examples++;
      assert.deepEqual(validateToolArguments(tool, guide.exampleArguments), { ok: true }, tool.name);
    }
  }
  assert.ok(examples >= 22);
  assert.equal(typeof toolGuide(named("create_chart_report")).exampleArguments.report, "string");
  assert.ok(Array.isArray(toolGuide(named("create_project_files")).exampleArguments.files));
});

test("invalid types, nested arrays, enum values and unexpected fields are rejected without mutation", () => {
  for (const [name, args, path] of [
    ["calculate", { operation: "plus", a: 2, b: 3 }, "allowed values"],
    ["calculate", { operation: "add", a: "2", b: 3 }, "number"],
    ["read_conversation", { limit: 41 }, "40"],
    ["create_project_files", { path: "demo", files: '[{"name":"a","content":"b"}]' }, "array"],
    ["create_project_files", { path: "demo", files: [{ name: "a" }] }, "content"],
    ["read_file", { path: "a", shell: "secret" }, "shell"],
  ]) {
    const before = JSON.stringify(args);
    const result = validateToolArguments(named(name), args);
    assert.equal(result.ok, false, name);
    assert.match(result.issues.join(" "), new RegExp(path));
    assert.equal(JSON.stringify(args), before);
  }
  assert.throws(() => parseToolArguments('{"path":"bad\njson"}'), error => error.code === "PRISM_TOOL_ARGUMENTS");
  assert.throws(() => assertToolArguments(named("read_file"), {}), /path/);
});

test("external JSON Schemas support references and union types; unavailable schema dialects fail before execution", () => {
  const schema = { type: "object", $defs: { item: { type: ["number", "null"] } }, properties: { value: { $ref: "#/$defs/item" } }, required: ["value"] };
  assert.equal(validateToolArguments({ parameters: schema }, { value: null }).ok, true);
  assert.equal(validateToolArguments({ parameters: schema }, { value: "no" }).ok, false);
  assert.equal(validateToolArguments({ parameters: { $ref: "https://invalid.example/private-schema" } }, {}).code, "PRISM_TOOL_SCHEMA");
  const modern = { $schema: "https://json-schema.org/draft/2020-12/schema", type: "object", properties: { count: { type: "integer", minimum: 1 } }, required: ["count"], unevaluatedProperties: false };
  assert.equal(validateToolArguments({ parameters: modern }, { count: 2 }).ok, true);
  assert.equal(validateToolArguments({ parameters: modern }, { count: 2, extra: true }).ok, false);

});

test("guide discovery is limited to this request's permitted catalogue", () => {
  assert.throws(() => readToolGuide("run_command", [named("read_file")]), /permitted/);
  assert.equal(readToolGuide("read_file", [named("read_file")]).guide.name, "read_file");
  const external = { name: "mcp_0_0", description: "Find a calendar entry", parameters: { type: "object", required: ["id"], properties: { id: { type: "string" } } } };
  assert.equal(toolGuide(external).parameters, external.parameters);
  assert.equal(toolGuide(external).exampleArguments, undefined, "Unknown integration arguments are never invented");
});

test("contextual ordering preserves all permitted tools and each step gets only its current guide", () => {
  const selected = [named("list_files"), named("read_artifact"), named("read_conversation"), named("calculate")];
  const sorted = prioritizeTools(selected, { chatReview: "chart" });
  assert.equal(sorted[0].name, "read_artifact");
  assert.deepEqual(new Set(sorted), new Set(selected));
  const messages = [{ role: "system", content: "Original rules" }, { role: "user", content: "Review this chart" }];
  const review = withToolGuide(messages, [named("read_artifact")], { chatReview: "chart" });
  assert.match(review[0].content, /Chat review/);
  assert.doesNotMatch(review[0].content, /"tool":"run_command"/);
  assert.equal(messages[0].content, "Original rules");
  assert.equal(withToolGuide(messages, [], {}), messages);
  const chart = toolGuidePrompt([named("create_chart_report")], { wantsInlineChart: true });
  assert.match(chart, /JSON-encoded string/);
  assert.ok(chart.length <= 6600);
});

test("handbook contains no fabricated examples when the source schema changes", () => {
  const changed = { ...named("read_file"), parameters: { type: "object", required: ["filename"], properties: { filename: { type: "string" } }, additionalProperties: false } };
  const guide = toolGuide(changed);
  assert.deepEqual(guide.required, ["filename"]);
  assert.equal(guide.exampleArguments, undefined);
});

test("standard and account-bridge calls use the same validator and useful correction feedback", () => {
  const calculate = named("calculate");
  const args = { operation: "multiply", a: 3, b: 4 };
  const bridged = parseNativeToolReply(JSON.stringify({ tool_calls: [{ name: "calculate", arguments: args }] }), [calculate]);
  assertToolArguments(calculate, parseToolArguments(bridged.calls[0].function.arguments));
  try { assertToolArguments(calculate, { operation: "plus", a: 3, b: 4 }); }
  catch (error) {
    const feedback = toolFailureFeedback(calculate, error);
    assert.equal(feedback.executed, false);
    assert.equal(feedback.code, "PRISM_TOOL_ARGUMENTS");
    assert.equal(feedback.exampleArguments.operation, "multiply");
  }
  assert.equal(toolFailureFeedback(calculate, new Error("Command ran but exited nonzero")), undefined);
  assert.equal(toolFailureFeedback(calculate, new SyntaxError("Remote reply malformed after execution")), undefined);
});
