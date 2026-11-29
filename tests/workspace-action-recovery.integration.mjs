import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const base = (process.env.PRISM_TEST_URL || "http://127.0.0.1:3213") + "/api/agent";
const tool = (...calls) => ({ tool_calls: calls.map(([name, args], index) => ({
  index, id: randomUUID(), type: "function", function: { name, arguments: JSON.stringify(args) }
})) });
const samples = [
  { name: "sales-a.csv", content: "city,total\nBKK,61000\nCNX,24000\nHKT,18000" },
  { name: "sales-b.csv", content: "city,total\nBKK,36000\nCNX,35000\nHKT,25000" },
  { name: "billing.ts", content: 'export function calcTax(amount: number) { return amount * 0.07; }\nexport const taxRate: number = "0.07";' },
  { name: "health.js", content: 'export function health() { return 200; console.log("unreachable"); }' },
];
const benchmarkPath = "harness-benchmark01";
const benchmarkPrompt = "สร้างโฟลเดอร์ harness-benchmark01 และไฟล์ตัวอย่าง 4 ไฟล์ รัน worker สองคนแบบขนานเพื่อตรวจข้อมูลและโค้ด "
  + "แล้วเขียน report.md อ่านไฟล์กลับและส่งลิงก์ไฟล์ในแชต\nห้ามแก้ไฟล์ตัวอย่างระหว่างเทสต์ ใช้เครื่องมือของ GemBot โดยไม่ต้องใช้ PowerShell";

test("Room recovers known failures and completes only with confirmed workspace output", { timeout: 90000 }, async t => {
  const folder = await mkdtemp(path.join(tmpdir(), "gem-room-action-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const failures = [];
  const mock = createServer(async (req, res) => {
    if (req.method === "GET") {
      res.writeHead(req.url === "/ok" ? 200 : 404, { "content-type": "text/html" });
      res.end('<p id="ready">Ready</p>');
      return;
    }
    try {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      const { messages, model, tools = [], reasoning_effort } = JSON.parse(raw);
      const results = messages.filter(message => message.role === "tool").map(message => JSON.parse(message.content));
      const user = messages.find(message => message.role === "user")?.content || "";
      const step = { action: "expect_text", selector: "#ready", value: "Ready" };
      let delta;
      if (model.startsWith("python-")) {
        const file = model + ".py";
        const names = tools.map(item => item.function.name);
        assert.match(messages[0].content, /PTC runs JavaScript and has no Python execution method/);
        if (!results.length) {
          assert.equal(reasoning_effort, "medium");
          delta = tool(["apply_patch", { path: file, edits: [{ before: "print(unknown)", after: model === "python-pass" ? 'print("Total: 2,400.00")' : 'raise ValueError("test failed")' }] }]);
        } else if (results.length === 1) {
          assert.equal(reasoning_effort, "medium");
          assert.ok(names.includes("run_command"));
          delta = tool(["run_command", { command: "python " + file }]);
        } else if (model === "python-pass") {
          assert.equal(results.length, 2, "successful Python run should go straight to an answer");
          assert.match(results.at(-1).output, /Total: 2,400.00/);
          assert.equal(reasoning_effort, "medium");
          assert.ok(names.includes("apply_patch"), "incorrect output must still be repairable");
          assert.match(messages.at(-1).content, /Check its recorded output/);
          delta = { content: "แก้แล้วและรันผ่าน ยอดรวม 2,400.00 บาทครับ" };
        } else {
          assert.equal(results.at(-1).exitCode, 1);
          assert.equal(reasoning_effort, "medium");
          assert.doesNotMatch(messages.at(-1).content, /The requested Python script exited successfully/);
          delta = { content: "สคริปต์ยังรันไม่ผ่านครับ" };
        }
      } else if (model === "blocked") {
        assert.ok(!tools.some(item => item.function.name === "create_file"));
        delta = { content: "Workspace tools are unavailable." };
      } else if (model === "empty") {
        delta = results.length ? { content: "I created the folder." } : tool(["make_directory", { path: "empty" }]);
      } else if (model === "browser") {
        if (!results.length) {
          assert.equal(tools.find(item => item.function.name === "inspect_preview").function.parameters.properties.steps.maxItems, 12);
          delta = tool(["inspect_preview", { url: origin + "/ok", steps: Array(14).fill(step) }]);
        } else if (results.length === 1) {
          assert.match(results[0].error, /more than 12 items/);
          delta = tool(["inspect_preview", { url: origin + "/missing", steps: [step] }]);
        } else if (results.length === 2) {
          assert.match(results[1].error, /HTTP 404/);
          assert.equal(results[1].url, origin + "/missing");
          assert.deepEqual(results[1].steps, []);
          delta = tool(["inspect_preview", { url: origin + "/ok", steps: [step] }]);
        } else {
          assert.equal(results[2].exitCode, 0);
          delta = { content: "Verified the browser preview." };
        }
      } else if (user.startsWith("Assigned role: Data Analyst")) {
        if (!results.length) {
          const paths = samples.slice(0, 2).map(file => benchmarkPath + "/" + file.name);
          delta = tool(["query_project_data", { paths, sql: "select sum(total) as total from (select total from table_1 union all select total from table_2)" }]);
        } else {
          assert.equal(Number(results[0].rows[0].total), 199000);
          delta = { content: "Verified total: 199,000." };
        }
      } else if (user.startsWith("Assigned role: Code Reviewer")) {
        if (!results.length) {
          const paths = samples.slice(2).map(file => benchmarkPath + "/" + file.name);
          const code = "const outline = await tools.codeOutline({path:" + JSON.stringify(paths[0])
            + "}); const report = await tools.checkDiagnostics({paths:" + JSON.stringify(paths)
            + "}); return {symbols:outline.symbols, diagnostics:report.diagnostics};";
          delta = tool(["run_tool_script", { code }]);
        } else {
          const result = results[0].result;
          assert.ok(result.symbols.some(symbol => symbol.name === "calcTax"));
          assert.deepEqual(result.diagnostics.map(item => item.file).sort(), [benchmarkPath + "/billing.ts", benchmarkPath + "/health.js"]);
          delta = { content: "Verified diagnostics: billing.ts:2, health.js:1." };
        }
      } else if (!results.length) {
        assert.ok(tools.some(item => item.function.name === "create_project_files"));
        delta = tool(["create_project_files", { path: benchmarkPath, files: samples }]);
      } else if (results.length === 1) {
        delta = tool(
          ["spawn_subagent", { role: "Data Analyst", task: "Calculate the CSV total.", scope: benchmarkPath }],
          ["spawn_subagent", { role: "Code Reviewer", task: "Inspect sample TS and JS diagnostics.", scope: benchmarkPath }]
        );
      } else if (results.length === 3) {
        assert.match(results[1].summary, /199,000/);
        assert.match(results[2].summary, /billing\.ts:2, health\.js:1/);
        delta = tool(["create_file", { path: benchmarkPath + "/report.md", content: results.slice(1).map(item => item.summary).join("\n") }]);
      } else if (results.length === 4) {
        delta = tool(["read_file", { path: benchmarkPath + "/report.md" }]);
      } else if (results.length === 5) {
        assert.match(results[4].lines[0].text, /199,000/);
        delta = tool(["publish_artifact", { path: benchmarkPath + "/report.md" }]);
      } else {
        assert.ok(results[5].documentId);
        delta = { content: "สร้างไฟล์ รัน worker และส่งรายงานแล้วครับ" };
      }
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.end("data: " + JSON.stringify({ choices: [{ delta }] }) + "\n\ndata: [DONE]\n\n");
    } catch (error) {
      failures.push(error.message);
      res.writeHead(500).end("Fixture assertion failed");
    }
  });
  await new Promise(resolve => mock.listen(0, "127.0.0.1", resolve));
  t.after(() => { mock.closeAllConnections(); mock.close(); });
  const origin = "http://127.0.0.1:" + mock.address().port;

  async function run(model, prompt, localAccess = "terminal", thinking = "none") {
    const id = randomUUID();
    const owner = randomUUID();
    const api = async (operation, fields) => {
      const response = await fetch(base, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "run_center", operation, owner, id, ...fields }),
        signal: AbortSignal.timeout(30000)
      });
      const payload = await response.json();
      assert.ok(response.ok, payload.error);
      return payload.run;
    };
    await api("set_approval_mode", { mode: "auto" });
    await api("start", {
      agent: { id: "prism", name: "Gem", handle: "gem", prompt: "Complete the assigned work.", memory: "off", localAccess },
      config: { provider: "custom", url: origin + "/v1", model, ...(model.startsWith("python-") && { reasoningMode: "effort" }) },
      room: { id: randomUUID(), title: "TEAM", kind: "room", mode: "local", projectFolder: folder },
      roomSection: "rooms", builtins: true, memoryLearning: false, thinking,
      history: [{ id: randomUUID(), role: "user", content: prompt, at: Date.now() }]
    });
    for (let i = 0; i < 300; i++) {
      const state = await api("get");
      if (!["queued", "running", "approval"].includes(state.status)) return state;
      await delay(100);
    }
    await api("stop");
    assert.fail("Room fixture timed out");
  }

  const blocked = await run("blocked", "Create a file named blocked.txt in the workspace.", "off");
  assert.equal(blocked.status, "blocked");
  assert.equal(blocked.answer.missionReply.result, "blocked");
  const empty = await run("empty", "Create a folder called empty and a file named result.txt inside it.");
  assert.equal(empty.status, "unverified");
  assert.equal(empty.answer.missionReply.result, "unverified");
  if (process.platform === "win32") {
    const browser = await run("browser", "Test the web page in a browser using inspect_preview.");
    assert.equal(browser.status, "completed", browser.error);
    assert.deepEqual(browser.uncertain, []);
    assert.deepEqual(browser.answer.events.filter(event => event.tool === "inspect_preview").map(event => event.status), ["Failed", "Failed", "Completed"]);
  }
  if (process.platform === "win32") {
    for (const model of ["python-pass", "python-fail"]) {
      await writeFile(path.join(folder, model + ".py"), "print(unknown)\n");
      const state = await run(model, "ช่วยแก้ " + model + ".py ให้สรุปยอดขายถูกต้อง รันไฟล์จริงแล้วบอกผลด้วย", "terminal", "medium");
      const expected = model === "python-pass" ? "completed" : "unverified";
      assert.equal(state.status, expected, failures[0] || state.error || state.answer?.content);
      assert.deepEqual(state.answer.events.map(event => event.tool).filter(tool => tool && tool !== "publish_artifact"), ["apply_patch", "run_command"]);
      assert.equal(state.answer.events.find(event => event.tool === "run_command").exitCode, model === "python-pass" ? 0 : 1);
      if (model === "python-pass") assert.match(state.answer.content, /2,400\.00/);
    }
  }
  const savedLog = process.env.GEMBOT_BENCHMARK_RUN_LOG;
  const originalPrompt = savedLog
    ? JSON.parse(await readFile(savedLog, "utf8")).input.history.findLast(message => message.role === "user").content
    : benchmarkPrompt;
  const benchmark = await run("benchmark", originalPrompt);
  assert.deepEqual(failures, []);
  assert.equal(benchmark.status, "completed", benchmark.error);
  const workers = benchmark.answer.events.filter(event => event.tool === "spawn_subagent");
  assert.equal(workers.length, 2);
  assert.ok(workers.every(event => event.status === "Completed" && event.parallelWave === 2));
  assert.equal(benchmark.documents.length, 5);
  assert.match(await readFile(path.join(folder, benchmarkPath, "report.md"), "utf8"), /199,000/);
  for (const file of samples) assert.equal(await readFile(path.join(folder, benchmarkPath, file.name), "utf8"), file.content);
});
