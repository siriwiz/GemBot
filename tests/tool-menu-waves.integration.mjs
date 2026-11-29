import assert from "node:assert/strict";
import test from "node:test";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const base = (process.env.PRISM_TEST_URL || "http://127.0.0.1:3213") + "/api/agent";
const payloadOnly = process.env.GEMBOT_TOOL_PAYLOAD_ONLY === "1";
const evidenceDir = process.env.GEMBOT_TOOL_MENU_EVIDENCE;
const files = Array.from({ length: 18 }, (_, i) => "src/f" + (i + 1) + ".js");
const attachmentTools = ["list_attachments", "read_attachment", "search_attachments", "summarize_attachment", "inspect_document", "query_tables"];
const gitTools = ["git_status", "git_diff", "git_history", "open_draft_pr", "read_pr_checks"];
const jobTools = ["list_project_jobs", "job_status", "stop_project_job"];
const readCalls = (...requests) => ({ tool_calls: requests.map(([name, args], index) => ({
  index, id: randomUUID(), type: "function", function: { name, arguments: JSON.stringify(args) },
})) });

test("Local Work prunes irrelevant tools and returns all 18 outlines in one model round", { timeout: 60000 }, async t => {
  const folder = await mkdtemp(path.join(tmpdir(), "gembot-tool-menu-"));
  t.after(() => rm(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 75 }));
  await mkdir(path.join(folder, "src"));
  await Promise.all(files.map((file, i) => writeFile(path.join(folder, file), "export function f" + (i + 1) + "() { return " + i + "; }\n")));
  const failures = [];
  const snapshots = new Map();
  const mock = createServer(async (req, res) => {
    try {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      const { messages, tools = [], model, reasoning_effort } = JSON.parse(raw);
      const names = tools.map(item => item.function.name);
      const system = messages[0].content;
      const results = messages.filter(item => item.role === "tool").map(item => JSON.parse(item.content));
      const usage = snapshots.get(model) || [];
      snapshots.set(model, usage);
      usage.push({ names, toolsChars: JSON.stringify(tools).length, systemChars: system.length, toolResults: results.length, reasoningEffort: reasoning_effort });
      assert.equal(reasoning_effort, "medium");
      let delta;
      if (payloadOnly) delta = { content: "Captured initial Local Work request." };
      else if (model === "outline") {
        assert.ok(names.includes("code_outline") && names.includes("find_tools"));
        assert.ok(!names.some(name => [...attachmentTools, ...gitTools, ...jobTools, "create_chart_report"].includes(name)));
        assert.doesNotMatch(system, /fenced prism-report block/);
        if (!results.length) delta = readCalls(...files.map(file => ["code_outline", { path: file }]));
        else {
          assert.deepEqual(results.map(item => item.file?.replaceAll("\\", "/")), files);
          assert.equal(usage.length, 2);
          assert.deepEqual(usage[0].names, usage[1].names);
          delta = { content: "Read and verified all 18 source outlines." };
        }
      } else if (model === "discover") {
        if (!results.length) {
          assert.ok(names.includes("find_tools"));
          assert.ok(!names.includes("git_status"));
          delta = readCalls(["find_tools", { query: "git_status" }]);
        } else {
          assert.ok(results[0].tools.some(tool => tool.name === "git_status"));
          assert.deepEqual(names.slice(0, usage[0].names.length), usage[0].names);
          assert.ok(names.includes("git_status"));
          delta = { content: "The Git tool was discovered." };
        }
      } else if (model === "repository") {
        assert.ok(names.includes("git_status") && names.includes("git_diff") && names.includes("git_history"));
        assert.ok(!names.includes("open_draft_pr"));
        delta = { content: "Repository tools are available." };
      } else if (model === "explicit-git") {
        assert.ok(names.includes("git_status"));
        delta = { content: "Git can check this folder." };
      } else if (model === "attachment") {
        assert.ok(attachmentTools.every(name => names.includes(name)));
        if (!results.length) delta = readCalls(["read_attachment", { name: "data.csv" }]);
        else {
          assert.match(JSON.stringify(results[0]), /Bangkok/);
          delta = { content: "The earlier attachment contains Bangkok." };
        }
      } else if (model === "jobs") {
        if (!results.length) {
          assert.ok(names.includes("start_project_job"));
          assert.ok(jobTools.every(name => !names.includes(name)));
          delta = readCalls(["start_project_job", { command: 'node -e "console.log(42)"' }]);
        } else if (results.length === 1) {
          assert.ok(jobTools.every(name => names.includes(name)));
          assert.deepEqual(names.slice(0, usage[0].names.length), usage[0].names);
          delta = readCalls(["job_status", { id: results[0].id }]);
        } else {
          assert.equal(results[1].id, results[0].id);
          delta = { content: "Retrieved the background job's status." };
        }
      } else if (model === "chart") {
        assert.ok(names.includes("create_chart_report"));
        assert.match(system, /fenced prism-report block/);
        delta = readCalls(["create_chart_report", { report: JSON.stringify({ title: "Sales", chart: { type: "bar", labels: ["Bangkok"], series: [{ label: "Sales", values: [10] }] } }) }]);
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

  async function run(model, prompt, project = folder, previous = []) {
    const id = randomUUID(), owner = randomUUID();
    const api = async (operation, fields = {}) => {
      const response = await fetch(base, { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "run_center", operation, owner, id, ...fields }), signal: AbortSignal.timeout(12000) });
      const result = await response.json();
      assert.ok(response.ok, result.error);
      return result;
    };
    await api("set_approval_mode", { mode: "auto" });
    let { run: state } = await api("start", {
      agent: { id: "prism", name: "Gem", handle: "gem", prompt: "Follow the requested task.", memory: "off", localAccess: "terminal" },
      config: { provider: "custom", url: origin + "/v1", model, reasoningMode: "effort" },
      thinking: "medium", builtins: true, memoryLearning: false,
      room: { id: randomUUID(), title: "Tool menu fixture", kind: "room", mode: "local", projectFolder: project },
      roomSection: "rooms", history: [...previous, { role: "user", content: prompt, at: Date.now(), id: randomUUID() }],
    });
    for (let i = 0; ["queued", "running", "approval"].includes(state.status); i++) {
      assert.ok(i < 300, "Room test timed out");
      await delay(65);
      ({ run: state } = await api("get"));
    }
    assert.equal(state.status, "completed", failures[0] || state.error || state.answer?.content);
    return api("events");
  }

  const prompt = "Summarize the current project source files.";
  let waves;
  if (payloadOnly) await run("outline", prompt);
  else {
    const outline = (await run("outline", prompt)).events;
    const starts = outline.filter(event => event.type === "tool.started" && event.tool === "code_outline");
    assert.equal(starts.length, 18);
    waves = starts.map(event => event.waveSize);
    assert.deepEqual(waves, [...Array(12).fill(12), ...Array(6).fill(6)]);
    assert.ok(starts.every(event => event.stepKey.startsWith("tool:0:")));
    await run("discover", prompt);
    await run("explicit-git", "Show Git status in this project.");
    const repo = path.join(folder, "repo");
    await mkdir(repo);
    const initialized = spawnSync("git", ["init", "--quiet", repo], { windowsHide: true });
    assert.equal(initialized.status, 0, initialized.stderr?.toString());
    await mkdir(path.join(repo, "nested"));
    await run("repository", prompt, path.join(repo, "nested"));
    await run("attachment", "Summarize the CSV from my earlier message.", folder, [
      { role: "user", content: "Here is the sales CSV.", at: Date.now() - 5000, id: randomUUID(), files: [{ name: "data.csv", text: "city,sales\nBangkok,10", type: "text/csv" }] },
    ]);
    const jobs = (await run("jobs", "Start the helper process in this project.")).events;
    assert.ok(jobs.some(event => event.type === "tool.completed" && event.tool === "job_status" && event.status === "Completed"));
    const chart = (await run("chart", "Create a bar chart of product sales in this chat.")).events;
    assert.ok(chart.some(event => event.type === "tool.completed" && event.tool === "create_chart_report" && event.status === "Completed"));
  }
  assert.deepEqual(failures, []);
  const summary = { payloadOnly, waves, snapshots: Object.fromEntries(snapshots) };
  if (evidenceDir) {
    await mkdir(evidenceDir, { recursive: true });
    await writeFile(path.join(evidenceDir, (payloadOnly ? "payload-baseline" : "tool-menu-verified") + ".json"), JSON.stringify(summary, null, 2));
  }
  const [{ names, toolsChars, systemChars, reasoningEffort }] = snapshots.get("outline");
  console.log(JSON.stringify({ payloadOnly, tools: names.length, toolsChars, systemChars, reasoningEffort, waves }));
});
