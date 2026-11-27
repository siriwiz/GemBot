import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { mkdtemp, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { test } from "node:test";

const base = (process.env.PRISM_TEST_URL || "http://127.0.0.1:3213") + "/api/agent";
const call = (name, args) => ({ tool_calls: [{ index: 0, id: randomUUID(), type: "function", function: { name, arguments: JSON.stringify(args) } }] });

test("handbook and validation run through Prism with scripted compatible providers", { timeout: 150000 }, async t => {
  const failures = [], requests = [], results = [];
  const server = createServer(async (req, res) => {
    try {
      let wire = "";
      for await (const chunk of req) wire += chunk;
      const { messages, tools = [] } = JSON.parse(wire);
      const scenario = /GUIDE_QA_(\w+)/u.exec(messages.find(message => message.role === "user" && /GUIDE_QA_/u.test(message.content))?.content || "")[1];
      const outcomes = messages.filter(message => message.role === "tool").map(message => JSON.parse(message.content));
      const names = tools.map(tool => tool.function.name);
      requests.push({ scenario, names });
      if (names.length) assert.ok(messages[0].content.includes("Prism tool handbook for this model step"));
      let delta, deltas;
      if (scenario === "GUIDE") {
        if (!outcomes.length) delta = call("read_tool_guide", { name: "calculate" });
        else if (outcomes.length === 1) {
          assert.equal(outcomes[0].guide.name, "calculate");
          assert.equal(outcomes[0].guide.parameters.properties.operation.type, "string");
          delta = call("calculate", { operation: "multiply", a: 17, b: 13 });
        } else { assert.equal(outcomes.at(-1).result, 221);delta = { content: "221" }; }
      } else if (scenario === "INPUT") {
        if (!outcomes.length) delta = call("calculate", { operation: "times", a: "17", b: 13 });
        else if (outcomes.length === 1) {
          assert.equal(outcomes[0].guidance.executed, false);
          assert.equal(outcomes[0].guidance.code, "PRISM_TOOL_ARGUMENTS");
          assert.ok(outcomes[0].guidance.issues.length >= 2);
          delta = call("calculate", { operation: "multiply", a: 17, b: 13 });
        } else { assert.equal(outcomes.at(-1).result, 221);delta = { content: "221" }; }
      } else if (scenario === "REPEAT") {
        if (!outcomes.length || tools.length) delta = call("calculate", { operation: "times", a: 17, b: 13 });
        else {
          assert.equal(outcomes.length, 2);
          assert.equal(outcomes.at(-1).guidance.recoveryLimitReached, true);
          delta = { content: "Input remained invalid; no calculation ran." };
        }
      } else if (scenario === "SCOPED") {
        if (!outcomes.length) delta = call("read_tool_guide", { name: "forbidden_secret_tool" });
        else { assert.match(outcomes[0].error, /permitted catalogue/u);assert.equal(outcomes[0].guide, undefined);delta = { content: "That tool is unavailable." }; }
      } else if (scenario.startsWith("STREAM")) {
        if (!outcomes.length) {
          const names = scenario === "STREAM" ? ["calculate", "calculate", "calculate"] : ["c", "calc", "calculate"];
          const args = scenario === "STREAM" ? ['{"operation":"multiply",', '"a":17,', '"b":13}']
            : ['{"operation":', '{"operation":"multiply","a":17,', '{"operation":"multiply","a":17,"b":13}'];
          deltas = args.map((arguments_, index) => ({ tool_calls: [{ index: 0, ...(index === 0 ? { id: "gateway-stream-call" } : {}),
            type: "function", function: { name: names[index], arguments: arguments_ } }] }));
        } else {
          const historyCalls = messages.flatMap(message => message.tool_calls || []);
          assert.equal(historyCalls.length, 1);
          assert.equal(historyCalls[0].function.name, "calculate");
          assert.deepEqual(JSON.parse(historyCalls[0].function.arguments), { operation: "multiply", a: 17, b: 13 });
          assert.equal(outcomes.length, 1);
          assert.equal(outcomes[0].result, 221);
          delta = { content: "221" };
        }
      } else if (scenario === "WRITE") {
        if (!outcomes.length) delta = call("create_project_files", { path: "must-not-exist", files: 42 });
        else { assert.equal(outcomes[0].guidance.executed, false);delta = { content: "File creation was rejected before execution." }; }
      } else throw new Error("Unexpected fixture scenario");
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.end((deltas || [delta]).map(value => "data: " + JSON.stringify({ choices: [{ delta: value }] }) + "\n\n").join("") + "data: [DONE]\n\n");
    } catch (error) { failures.push(error.message);res.writeHead(502);res.end("Fixture assertion failed"); }
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const project = await mkdtemp(path.join(tmpdir(), "prism-tool-guide-"));
  await fetch(base, { signal: AbortSignal.timeout(120000) });
  for (const provider of ["strata", "custom"]) {
    for (const scenario of ["GUIDE", "INPUT", "REPEAT", "SCOPED", "WRITE", "STREAM", "STREAM_CUMULATIVE"]) {
      await t.test(provider + " / " + scenario, { timeout: 20000 }, async () => {
        const owner = randomUUID(), id = randomUUID(), roomId = randomUUID();
        async function api(operation, data = {}) {
          const response = await fetch(base, { method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "run_center", operation, owner, id, ...data }), signal: AbortSignal.timeout(18000) });
          const value = await response.json();assert.ok(response.ok, value.error);return value.run;
        }
        const started = Date.now();
        let run;
        try {
          run = await api("start", {
            room: { id: roomId, title: "Tool guide fixture", kind: "room", mode: scenario === "WRITE" ? "local" : "chat", ...(scenario === "WRITE" ? { projectFolder: project } : {}) },
            roomSection: "rooms", agent: { id: "guide-fixture", name: "Guide fixture", prompt: "Follow the current task.", memory: "off", toolPacks: [], localAccess: scenario === "WRITE" ? "write" : "off" },
            config: { provider, url: "http://127.0.0.1:" + server.address().port + "/v1", model: "scripted-guide-fixture", reasoningMode: "none" },
            history: [{ id: randomUUID(), role: "user", content: scenario === "WRITE" ? "สร้างโฟลเดอร์และไฟล์ตามโจทย์ ถ้าข้อมูลไม่ถูกต้องให้รายงานข้อผิดพลาด GUIDE_QA_WRITE" : "ใช้เครื่องมือ calculate คูณ 17 กับ 13 แล้วสรุปผลจริง GUIDE_QA_" + scenario, at: Date.now() }],
            builtins: true, memoryLearning: false, thinking: "none",
          });
          for (let attempt = 0; ["queued", "running", "approval"].includes(run.status); attempt++) {
            assert.ok(attempt < 100, "Fixture timed out");
            assert.ok(run.pending == null, "Validation-only fixture must not request approval");
            await delay(80);run = await api("get");
          }
          assert.equal(run.status, "completed", run.error || run.answer?.error);
          const events = run.answer.events;
          if (["GUIDE", "INPUT", "STREAM", "STREAM_CUMULATIVE"].includes(scenario)) {
            assert.equal(events.filter(event => event.tool === "calculate" && event.status === "Completed").length, 1);
            assert.match(run.answer.content, /221/u);
          }
          if (scenario === "REPEAT") assert.equal(events.filter(event => event.status === "Failed").length, 2);
          if (scenario === "WRITE") {
            assert.equal(events.find(event => event.tool === "create_project_files").status, "Failed");
            assert.deepEqual(await readdir(project), []);
            assert.equal(run.checkpoints.length, 0);
          }
          results.push({ provider, scenario, elapsedMs: Date.now() - started, toolAttempts: events.length, passed: true });
        } finally { if (run && ["queued", "running", "approval"].includes(run.status)) await api("stop").catch(() => {}); }
      });
    }
  }
  assert.deepEqual(failures, []);
  await writeFile(new URL("../release/tool-guidance-integration.json", import.meta.url), JSON.stringify({ source: "Scripted loopback providers, not external model benchmarks", externalModelCalls: 0, results, modelRequests: requests.length }, null, 2));
});
