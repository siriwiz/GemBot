import assert from "node:assert/strict";
import { test } from "node:test";
import { checkModelToolUse } from "../lib/tool-use-probe.mjs";
import { normalizeToolArguments, validateToolArguments } from "../lib/tool-arguments.mjs";
import { projectTools } from "../lib/local-tool-catalog.js";
import { advancedTools } from "../lib/advanced-tool-catalog.js";

const packetResponse = packets => new Response(packets.map(packet => JSON.stringify(packet)).join("\n") + '\n{"type":"done"}\n');
const callPacket = args => ({ type: "calls", calls: [{ id: "fixture-call", type: "function", function: { name: "calculate", arguments: JSON.stringify(args) } }] });

test("tool probe verifies actual function arguments, invokes only calculator and validates final answer", async () => {
  const usage = [], messages = [];
  let requests = 0, effects = 0;
  const result = await checkModelToolUse({ config: { provider: "custom", model: "fixture", url: "http://fixture/v1" }, onUsage: row => usage.push(row),
    async send(body) {
      if (body.action === "invoke") { effects++;assert.equal(body.tool, "calculate");return { result: { result: 221 } }; }
      requests++;messages.push(body.messages);
      if (requests === 1) return packetResponse([callPacket({ operation: "times", a: "17", b: 13 })]);
      if (requests === 2) { assert.equal(JSON.parse(body.messages.at(-1).content).guidance.executed, false);return packetResponse([callPacket({ operation: "multiply", a: 17, b: 13 })]); }
      assert.equal(body.tools.length, 0);
      return packetResponse([{ type: "text", text: "221" }]);
    },
  });
  assert.equal(result.passed, true);assert.equal(result.requests, 3);assert.equal(result.recoveredInputErrors, 1);
  assert.equal(effects, 1);assert.equal(usage.length, 3);assert.match(messages[0][0].content, /tool handbook/);
});

test("probe does not accept a valid call for the wrong goal or a false final answer", async () => {
  for (const wrongGoal of [true, false]) {
    let requests = 0, effects = 0;
    const result = await checkModelToolUse({ config: { provider: "fixture", model: "test" }, async send(body) {
      if (body.action === "invoke") { effects++;return { result: { result: 221 } }; }
      requests++;
      if (requests === 1) return packetResponse([callPacket({ operation: "multiply", a: wrongGoal ? 120 : 17, b: wrongGoal ? 2 : 13 })]);
      return packetResponse([{ type: "text", text: "The answer is not 221" }]);
    } });
    assert.equal(result.passed, false);assert.equal(effects, wrongGoal ? 0 : 1);
  }
});

test("a text-only model check is bounded and cancellation stops requests", async () => {
  let count = 0;
  const result = await checkModelToolUse({ config: { provider: "fixture", model: "text" }, async send() { count++;return packetResponse([{ type: "text", text: "221" }]); } });
  assert.equal(count, 3);assert.equal(result.passed, false);
  const controller = new AbortController();controller.abort();
  await assert.rejects(checkModelToolUse({ config: {}, signal: controller.signal, async send() { throw new Error("Must not request"); } }));
});

test("legacy valid batch strings and report objects retain their previous supported meaning", () => {
  const batch = projectTools.find(tool => tool.name === "create_project_files");
  const original = { path: "example", files: JSON.stringify([{ name: "a.txt", content: "text" }]) };
  const normalized = normalizeToolArguments(batch, original);
  assert.equal(typeof original.files, "string");assert.ok(Array.isArray(normalized.files));
  assert.equal(validateToolArguments(batch, normalized).ok, true);
  const report = advancedTools.find(tool => tool.name === "create_chart_report");
  const chart = { report: { title: "Example", charts: [] } };
  assert.equal(validateToolArguments(report, normalizeToolArguments(report, chart)).ok, true);
  assert.equal(typeof chart.report, "object");
});
