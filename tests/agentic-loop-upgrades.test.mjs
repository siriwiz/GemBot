import assert from "node:assert/strict";
import { test } from "node:test";
import { directToolMenu } from "../lib/tool-exposure.mjs";
import { CHECKPOINT_PREFIX, compactSessionCheckpoint, compactToolHistory, estimateRequestTokens, fitContextRequest } from "../lib/context-budget.mjs";
import { captureContext } from "../lib/context-snapshot.mjs";
import { createDoomLoopGuard, normalizeErrorSignature } from "../lib/loop-guard.mjs";
import { partitionToolWaves } from "../lib/parallel-wave.mjs";
import { runEphemeralSubagent, subagentTool } from "../lib/subagent-runner.mjs";
import { streamCompatible } from "../lib/compatible-stream.mjs";

test("KV Prompt Cache Stability: directToolMenu appends discovered MCP tools without shifting base prefix", () => {
  const base = [{ name: "read_file" }, { name: "glob_files" }, { name: "run_tool_script" }];
  const dir = [{ name: "mcp_servers", directoryTool: true }, { name: "find_tools", directoryTool: true }];
  const mcp = [{ name: "mcp_0_0" }, { name: "mcp_1_0" }];

  const turn1 = directToolMenu([...base, ...dir], [], 0, 64, true).map(t => t.name);
  const turn2 = directToolMenu([...base, ...dir, mcp[0]], ["mcp_0_0"], 1, 64, true).map(t => t.name);
  const turn3 = directToolMenu([...base, ...dir, ...mcp], ["mcp_0_0", "mcp_1_0"], 2, 64, true).map(t => t.name);

  assert.deepEqual(turn1, ["read_file", "glob_files", "run_tool_script", "mcp_servers", "find_tools"]);
  assert.deepEqual(turn2.slice(0, turn1.length), turn1, "Turn 2 keeps Turn 1 tool list as exact immutable prefix");
  assert.equal(turn2.at(-1), "mcp_0_0");
  assert.deepEqual(turn3.slice(0, turn2.length), turn2, "Turn 3 keeps Turn 2 tool list as exact immutable prefix");
  assert.equal(turn3.at(-1), "mcp_1_0");
});

test("KV-Stable High-Watermark Batch Compaction leaves prefix untouched under 78% and folds cleanly above threshold", () => {
  const messages = [
    { role: "system", content: "You are an engineer." },
    { role: "user", content: "Inspect and fix src/app.ts" },
    { role: "assistant", content: null, tool_calls: [{ id: "c1", type: "function", function: { name: "read_file", arguments: '{"path":"src/app.ts"}' } }] },
    { role: "tool", tool_call_id: "c1", content: JSON.stringify({ path: "src/app.ts", lines: [{ line: 1, text: "A".repeat(800) }] }) },
    { role: "assistant", content: null, tool_calls: [{ id: "c2", type: "function", function: { name: "apply_patch", arguments: '{"path":"src/app.ts"}' } }] },
    { role: "tool", tool_call_id: "c2", content: JSON.stringify({ path: "src/app.ts", verified: true, diff: "+fixed\n" + "B".repeat(800) }) },
  ];
  const snapshotBefore = JSON.stringify(messages);

  // Under 78% of a 10,000-token budget: MUST NOT mutate a single byte!
  const noop = compactToolHistory(messages, 2, 10_000);
  assert.equal(noop.compacted, false);
  assert.equal(JSON.stringify(messages), snapshotBefore, "Prefix must remain byte-identical below high watermark");

  // Add more rounds so total tokens cross 78% of a 2,000-token budget
  for (let i = 3; i <= 7; i++) {
    messages.push(
      { role: "assistant", content: `Step ${i}`, tool_calls: [{ id: "c" + i, type: "function", function: { name: "check_diagnostics", arguments: "{}" } }] },
      { role: "tool", tool_call_id: "c" + i, content: JSON.stringify({ checked: ["src/app.ts"], diagnostics: i < 7 ? [{ file: "src/app.ts", line: i, message: "Type mismatch" }] : [], pad: "X".repeat(900) }) }
    );
  }
  const beforeTokens = estimateRequestTokens(messages);
  const res = compactToolHistory(messages, 2, 2000);
  assert.equal(res.compacted, true);
  assert.ok(res.afterTokens < beforeTokens, "Compaction must materially reduce token count");
  assert.equal(messages[0].content, "You are an engineer.", "System prompt stays immutable");
  assert.ok(messages[2].content.startsWith(CHECKPOINT_PREFIX), "Structured session checkpoint inserted after baseLength");
  assert.ok(res.checkpoint.filesModified.includes("src/app.ts"), "Checkpoint tracks modified files");

  // Verify every remaining assistant(tool_calls) is immediately followed by its matching tool message
  for (let i = 0; i < messages.length; i++) {
    if (messages[i].role === "assistant" && messages[i].tool_calls?.length) {
      assert.equal(messages[i + 1]?.role, "tool", "Assistant tool_calls must remain paired with tool response");
    }
  }

  // Verify context-snapshot UI recognizes the checkpoint as compacted
  const snap = captureContext({ messages });
  assert.equal(snap.compacted, true);
});

test("fitContextRequest rescues long-horizon sessions via Structured Session Compaction instead of throwing", () => {
  const messages = [
    { role: "system", content: "System instructions." },
    { role: "user", content: "Complete a 12-turn migration." },
  ];
  for (let i = 1; i <= 12; i++) {
    messages.push(
      { role: "assistant", content: `Working on batch ${i}`, tool_calls: [{ id: "t" + i, type: "function", function: { name: "read_file", arguments: `{"path":"src/f${i}.js"}` } }] },
      { role: "tool", tool_call_id: "t" + i, content: JSON.stringify({ path: `src/f${i}.js`, text: "Z".repeat(1200) }) }
    );
  }
  assert.ok(estimateRequestTokens(messages) > 4000);
  const fitted = fitContextRequest({ messages, tools: [] }, 2, 3000);
  assert.equal(fitted.compactedHistory, true);
  assert.ok(estimateRequestTokens(fitted.messages) <= 3000, "Fitted request must stay under inputBudget");
  assert.equal(fitted.messages[0].content, "System instructions.");
  assert.ok(fitted.messages.some(m => typeof m.content === "string" && m.content.startsWith(CHECKPOINT_PREFIX)));
});

test("Doom-Loop Guard normalizes shifting line numbers, triggers pivot at 3 and halt at 5, and resets on clean pass", () => {
  assert.equal(
    normalizeErrorSignature("TypeError at line 12:4 in foo.ts"),
    normalizeErrorSignature("TypeError at line 45:9 in foo.ts")
  );

  const guard = createDoomLoopGuard({ pivotAt: 3, haltAt: 5 });
  // 2 failures: no trigger yet
  assert.equal(guard.record({ tool: "check_diagnostics", args: {}, status: "Completed", result: { diagnostics: [{ file: "src/a.ts", line: 10, message: "Type 'string' is not assignable to type 'number'." }] } }), null);
  assert.equal(guard.record({ tool: "check_diagnostics", args: {}, status: "Completed", result: { diagnostics: [{ file: "src/a.ts", line: 14, message: "Type 'string' is not assignable to type 'number'." }] } }), null);

  // 3rd failure: pivot!
  const pivot = guard.record({ tool: "check_diagnostics", args: {}, status: "Completed", result: { diagnostics: [{ file: "src/a.ts", line: 18, message: "Type 'string' is not assignable to type 'number'." }] } });
  assert.equal(pivot?.level, "pivot");
  assert.equal(pivot?.pattern, "repeated_failure");

  // 4th failure: silent between pivot and halt
  assert.equal(guard.record({ tool: "check_diagnostics", args: {}, status: "Completed", result: { diagnostics: [{ file: "src/a.ts", line: 19, message: "Type 'string' is not assignable to type 'number'." }] } }), null);

  // 5th failure: halt!
  const halt = guard.record({ tool: "check_diagnostics", args: {}, status: "Completed", result: { diagnostics: [{ file: "src/a.ts", line: 20, message: "Type 'string' is not assignable to type 'number'." }] } });
  assert.equal(halt?.level, "halt");

  // Clean passing check resets failure streak
  assert.equal(guard.record({ tool: "check_diagnostics", args: {}, status: "Completed", result: { diagnostics: [] } }), null);
  assert.equal(guard.record({ tool: "check_diagnostics", args: {}, status: "Completed", result: { diagnostics: [{ file: "src/a.ts", line: 21, message: "Type 'string' is not assignable to type 'number'." }] } }), null);

  // Duplicate read spin detection at same fileRevision
  const g2 = createDoomLoopGuard({ pivotAt: 3, haltAt: 5 });
  assert.equal(g2.record({ tool: "read_file", args: { path: "a.js" }, status: "Completed", result: { path: "a.js" }, readOnly: true, fileRevision: 1 }), null);
  assert.equal(g2.record({ tool: "read_file", args: { path: "a.js" }, status: "Completed", result: { path: "a.js" }, readOnly: true, fileRevision: 1 }), null);
  const spin = g2.record({ tool: "read_file", args: { path: "a.js" }, status: "Completed", result: { path: "a.js" }, readOnly: true, fileRevision: 1 });
  assert.equal(spin?.level, "pivot");
  assert.equal(spin?.pattern, "duplicate_read_spin");
});

test("Ephemeral Subagent is parallel-wave safe, blocks nesting depth >= 1, and isolates context cleanly", async () => {
  const waves = partitionToolWaves([
    { id: "s1", function: { name: "spawn_subagent", arguments: '{"role":"A","task":"Check src"}' } },
    { id: "s2", function: { name: "spawn_subagent", arguments: '{"role":"B","task":"Check data"}' } },
  ], [subagentTool]);
  assert.equal(waves.length, 1);
  assert.equal(waves[0].parallel, true);
  assert.equal(waves[0].items.length, 2);

  await assert.rejects(
    runEphemeralSubagent({
      runAgent: async () => ({ content: "" }),
      args: { role: "Nested", task: "Try nesting" },
      parentConfig: { provider: "custom", model: "mock" },
      parentRoom: { id: "r1", projectFolder: "C:\\fake" },
      parentAgent: { id: "a1", name: "Main" },
      api: async () => ({}),
      signal: AbortSignal.timeout(5000),
      depth: 1,
    }),
    /maximum depth is 1/i
  );

  let receivedArgs;
  const out = await runEphemeralSubagent({
    runAgent: async opts => {
      receivedArgs = opts;
      return {
        content: "Found 2 bugs in src/a.ts:L12",
        events: [{ tool: "code_outline", detail: "src/a.ts", status: "Completed" }],
      };
    },
    args: { role: "Code Auditor", task: "Check src/a.ts", scope: "src", maxTurns: 6 },
    parentConfig: { provider: "custom", model: "mock" },
    parentRoom: { id: "r1", title: "Main Room", projectFolder: "C:\\fake" },
    parentAgent: { id: "a1", name: "Main" },
    api: async () => ({}),
    signal: AbortSignal.timeout(5000),
    depth: 0,
  });

  assert.equal(receivedArgs.isSubagent, true);
  assert.equal(receivedArgs.subagentDepth, 1);
  assert.equal(receivedArgs.agent.localAccess, "read");
  assert.equal(receivedArgs.history.length, 1, "Worker starts with clean isolated context");
  assert.equal(receivedArgs.maxRounds, 6);
  assert.equal(out.status, "completed");
  assert.equal(out.role, "Code Auditor");
  assert.deepEqual(out.filesInspected, ["src/a.ts"]);
  assert.match(out.summary, /Found 2 bugs/);
});

test("Structured Session Compaction preserves subagent summaries and inspected file references", () => {
  const messages = [
    { role: "system", content: "You are an orchestrator." },
    { role: "user", content: "Summarize sales and code health." },
    { role: "assistant", content: null, tool_calls: [{ id: "sub1", type: "function", function: { name: "spawn_subagent", arguments: '{"role":"Data Analyst","task":"Sum sales.csv"}' } }] },
    {
      role: "tool",
      tool_call_id: "sub1",
      content: JSON.stringify({
        subagentId: "subagent-1",
        role: "Data Analyst",
        scope: "data",
        status: "completed",
        toolsUsed: ["query_project_data"],
        filesInspected: ["data/sales.csv"],
        summary: "Verified total revenue is 199,000 THB from data/sales.csv (BKK 97,000, CNX 59,000, HKT 43,000).",
      }),
    },
    { role: "assistant", content: null, tool_calls: [{ id: "r2", type: "function", function: { name: "read_file", arguments: '{"path":"README.md"}' } }] },
    { role: "tool", tool_call_id: "r2", content: JSON.stringify({ path: "README.md", text: "X".repeat(2500) }) },
  ];

  const res = compactSessionCheckpoint(messages, 2, { budget: 1000, keepTailGroups: 1, force: true });
  assert.equal(res.compacted, true);
  assert.ok(res.checkpoint.filesInspected.includes("data/sales.csv"), "Subagent inspected file must survive compaction");
  assert.equal(res.checkpoint.subagentFindings?.length, 1);
  assert.match(res.checkpoint.subagentFindings[0].summary, /199,000/);
  assert.match(messages[2].content, /199,000/);
  assert.match(messages[2].content, /data\/sales\.csv/);

  // Oversized kept-tail and single-turn fallback clips must also preserve status and toolsUsed (e.g. failed worker).
  const singleTurn = [
    { role: "system", content: "You are an orchestrator." },
    { role: "user", content: "Analyze data." },
    { role: "assistant", content: null, tool_calls: [{ id: "sub-fail", type: "function", function: { name: "spawn_subagent", arguments: '{"role":"Data Analyst","task":"Check"}' } }] },
    {
      role: "tool",
      tool_call_id: "sub-fail",
      content: JSON.stringify({
        subagentId: "subagent-fail",
        role: "Data Analyst",
        scope: "data",
        status: "failed",
        error: "Subagent timed out",
        toolsUsed: ["query_project_data"],
        filesInspected: ["data/sales.csv"],
        summary: "Partial result before failure: " + "P".repeat(2500),
      }),
    },
  ];
  const singleClip = compactToolHistory(singleTurn, 2, 400);
  assert.equal(singleClip.compacted, true);
  const clippedSingle = JSON.parse(singleTurn[3].content);
  assert.equal(clippedSingle.status, "failed");
  assert.deepEqual(clippedSingle.toolsUsed, ["query_project_data"]);
  assert.deepEqual(clippedSingle.filesInspected, ["data/sales.csv"]);

  const multiTurnLargeTail = [
    { role: "system", content: "You are an orchestrator." },
    { role: "user", content: "Analyze data." },
    { role: "assistant", content: null, tool_calls: [{ id: "r1", type: "function", function: { name: "read_file", arguments: '{"path":"a.js"}' } }] },
    { role: "tool", tool_call_id: "r1", content: JSON.stringify({ path: "a.js", text: "A".repeat(1200) }) },
    { role: "assistant", content: null, tool_calls: [{ id: "sub-fail-2", type: "function", function: { name: "spawn_subagent", arguments: '{"role":"Data Analyst","task":"Check"}' } }] },
    {
      role: "tool",
      tool_call_id: "sub-fail-2",
      content: JSON.stringify({
        subagentId: "subagent-fail-2",
        role: "Data Analyst",
        scope: "data",
        status: "failed",
        error: "Partial timeout",
        toolsUsed: ["query_project_data", "code_outline"],
        filesInspected: ["data/sales.csv"],
        summary: "Partial work: " + "Q".repeat(2500),
      }),
    },
  ];
  const tailClip = compactSessionCheckpoint(multiTurnLargeTail, 2, { budget: 600, keepTailGroups: 1, force: true });
  assert.equal(tailClip.compacted, true);
  const keptToolMsg = multiTurnLargeTail.findLast(m => m.role === "tool");
  const clippedTail = JSON.parse(keptToolMsg.content);
  assert.equal(clippedTail.status, "failed");
  assert.deepEqual(clippedTail.toolsUsed, ["query_project_data", "code_outline"]);
});

test("streamCompatible retries unsupported tool_choice and stream_options independently of rejection order", async () => {
  for (const rejectOrder of [
    ["tool_choice", "stream_options"],
    ["stream_options", "tool_choice"],
  ]) {
    const seenPayloads = [];
    const events = [];
    const req = async payload => {
      seenPayloads.push({ hasStreamOptions: "stream_options" in payload, toolChoice: payload.tool_choice });
      for (const field of rejectOrder) {
        if (field === "tool_choice" && payload.tool_choice === "required") {
          return new Response(JSON.stringify({ error: { message: "only tool_choice auto and none are supported" } }), { status: 400 });
        }
        if (field === "stream_options" && payload.stream_options) {
          return new Response(JSON.stringify({ error: { message: "unsupported field stream_options" } }), { status: 400 });
        }
      }
      const sse = 'data: {"choices":[{"delta":{"content":"ok"}}]}\n\ndata: [DONE]\n\n';
      return new Response(sse, { status: 200, headers: { "Content-Type": "text/event-stream" } });
    };

    for await (const ev of streamCompatible({
      config: { provider: "custom", model: "mock", url: "http://127.0.0.1:9999/v1" },
      messages: [{ role: "user", content: "hi" }],
      tools: [{ name: "read_file", description: "read", parameters: { type: "object" } }],
      toolChoice: "required",
      requestCompletion: req,
      signal: AbortSignal.timeout(5000),
    })) {
      events.push(ev);
    }

    assert.equal(seenPayloads.length, 3, `Order ${rejectOrder.join(" -> ")} should drop each unsupported field once and succeed on attempt 3`);
    assert.deepEqual(seenPayloads[2], { hasStreamOptions: false, toolChoice: undefined });
    assert.ok(events.some(e => e.type === "text" && e.text === "ok"));
  }
});
