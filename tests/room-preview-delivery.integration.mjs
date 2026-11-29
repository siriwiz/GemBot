import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { mkdtemp, mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright-core";

const origin = process.env.PRISM_TEST_URL || "http://127.0.0.1:3213";
const outputDir = process.env.GEMBOT_DELIVERY_EVIDENCE;
const prompt = "ทำงาน เป็นทีมหน่อย สร้าง html svg เกี่ยวกับ สวนสัตว์ ว่าควรมีอะไรบ้าง ตรวจความเรียบร้อยด้วย นะ";
const entry = "zoo-exhibit/index.html";
const fixture = '<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Zoo · สวนสัตว์</title>'
  + '<style>html{color:#18352c;background:#e9eee4;font:16px system-ui}body{margin:0;padding:32px 20px}main{max-width:900px;margin:auto}header{background:#16362c;color:#f6f8ec;border-radius:24px;padding:28px;display:flex;align-items:center;gap:26px;flex-wrap:wrap}header div{flex:1;min-width:210px}h1{font-size:clamp(32px,5vw,64px);margin:.2em 0}p{line-height:1.6}svg{width:min(280px,100%);height:auto}section{margin:24px 0;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,210px),1fr));gap:12px}article{background:#f9fbf5;border:1px solid #cdd7c9;border-radius:16px;padding:18px}article h2{margin-top:0;font-size:20px}button{background:#16362c;color:#fff;border:0;border-radius:10px;padding:10px 16px;font:inherit}#note{margin-left:12px}</style>'
  + '<main><header><div><p>คู่มือสวนสัตว์</p><h1>สวนสัตว์ควรมีอะไรบ้าง</h1><p>พื้นที่สำหรับสัตว์ ผู้เยี่ยมชม และการเรียนรู้</p></div>'
  + '<svg viewBox="0 0 280 180" aria-label="แผนผังสวนสัตว์" role="img"><rect width="280" height="180" rx="20" fill="#e6eeda"/><path d="M38 135 Q62 28 137 45 T238 130" fill="none" stroke="#88af63" stroke-width="17" stroke-linecap="round"/><circle cx="52" cy="113" r="19" fill="#497846"/><circle cx="137" cy="45" r="18" fill="#ce935d"/><circle cx="226" cy="111" r="18" fill="#3f818f"/><rect x="110" y="120" width="62" height="31" rx="8" fill="#c69f66"/><text id="entry-label" x="112" y="163" font-size="12" fill="#18352c">ทางเข้า</text></svg></header>'
  + '<section><article><h2>พื้นที่สัตว์</h2><p>ถิ่นอาศัยเหมาะกับสัตว์ มีที่หลบพักและพื้นที่เคลื่อนไหว</p></article><article><h2>เส้นทางและบริการ</h2><p>ทางเดินเข้าถึงได้ ป้ายข้อมูล น้ำดื่ม และที่พัก</p></article><article><h2>การเรียนรู้</h2><p>ศูนย์อนุรักษ์และกิจกรรมสำหรับครอบครัว</p></article></section>'
  + '<button id="map-toggle">ดูแผนผัง</button><span id="note" hidden>แผนผังพร้อมแล้ว</span></main><script>document.querySelector("#map-toggle").addEventListener("click",()=>document.querySelector("#note").hidden=false)</script></html>';

function tool(...calls) {
  return { tool_calls: calls.map(([name, args], index) => ({
    index, id: randomUUID(), type: "function", function: { name, arguments: JSON.stringify(args) }
  })) };
}
const steps = [
  { action: "expect_visible", selector: "svg" },
  { action: "expect_text", selector: "#entry-label", value: "ทางเข้า" },
  { action: "click", selector: "#map-toggle" },
  { action: "expect_visible", selector: "#note" },
];
const verify = () => tool(
  ["inspect_preview", { path: entry, width: 1280, height: 900, steps }],
  ["inspect_preview", { path: entry, width: 390, height: 844, steps }]
);

test("single HTML delivery uses either Gem or one builder and one browser QA", { skip: process.platform !== "win32", timeout: 70000 }, async t => {
  const scratch = await mkdtemp(path.join(tmpdir(), "gembot-delivery-"));
  t.after(() => rm(scratch, { recursive: true, force: true }));
  if (outputDir) await mkdir(outputDir, { recursive: true });
  const assertions = [];
  const requests = {};
  const mock = createServer(async (req, res) => {
    try {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      const { messages, tools = [], model } = JSON.parse(raw);
      requests[model] = (requests[model] || 0) + 1;
      const results = messages.filter(item => item.role === "tool").map(item => JSON.parse(item.content));
      const names = tools.map(item => item.function.name);
      let delta;
      if (model === "coordinator" || model === "skip-check") {
        assert.ok(names.includes("tell_agent"));
        assert.ok(!names.includes("ask_agent") && !names.includes("create_file") && !names.includes("inspect_preview"));
        if (!results.length) delta = tool(["tell_agent", { agent: "builder", message: "Create the Thai zoo HTML and return the path." }]);
        else if (model === "skip-check") delta = { content: "สร้างไฟล์แล้วครับ" };
        else if (results.length === 1) {
          assert.deepEqual(results[0].files, [entry]);
          delta = tool(["tell_agent", { agent: "qa", message: "Inspect the final HTML and test the map toggle." }]);
        } else {
          assert.equal(results[1].status, "completed");
          assert.equal(results[1].evidence.filter(event => event.tool === "inspect_preview" && event.exitCode === 0).length, 2);
          delta = { content: "สร้างหน้าเว็บสวนสัตว์แล้ว QA ตรวจบนเดสก์ท็อปและมือถือผ่านทั้งสองขนาดครับ" };
        }
      } else if (model === "qa") {
        assert.ok(names.includes("inspect_preview"), "QA menu: " + names.join(", "));
        assert.ok(!names.includes("run_command") && !names.includes("tell_agent") && !names.includes("spawn_subagent"));
        if (!results.length) delta = verify();
        else {
          assert.ok(results.every(result => result.exitCode === 0 && result.steps.length === 4 && result.overflowX === false));
          delta = { content: "Browser Work passed on both viewports and the map button worked." };
        }
      } else {
        assert.ok(names.includes("create_project_files"));
        assert.ok(!names.includes("tell_agent") && !names.includes("ask_agent") && !names.includes("spawn_subagent"));
        if (!results.length) delta = tool(["create_project_files", { path: "zoo-exhibit", files: [{ name: "index.html", content: fixture }] }]);
        else if (model === "solo" && results.length === 1) delta = verify();
        else if (results.length === (model === "solo" ? 3 : 1)) delta = tool(["publish_artifact", { path: entry }]);
        else delta = { content: "สร้างและส่งไฟล์หน้าเว็บสวนสัตว์แล้วครับ" };
      }
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.end("data: " + JSON.stringify({ choices: [{ delta }] }) + "\n\ndata: [DONE]\n\n");
    } catch (error) {
      assertions.push(error.message);
      res.writeHead(500).end("Fixture assertion failed");
    }
  });
  await new Promise(resolve => mock.listen(0, "127.0.0.1", resolve));
  t.after(() => { mock.closeAllConnections(); mock.close(); });

  const config = model => ({ provider: "custom", model, url: "http://127.0.0.1:" + mock.address().port + "/v1" });
  const participant = (id, name, model) => ({
    agent: { id, handle: id === "prism" ? "gem" : id, name, prompt: "Complete the assigned project work.", memory: "off", localAccess: "terminal" },
    config: config(model), thinking: "none"
  });

  async function run(name, goal) {
    const owner = randomUUID(), id = randomUUID();
    const folder = await mkdtemp(path.join(scratch, name + "-"));
    const members = [participant("builder", "Code Studio", "builder"), participant("qa", "QA", "qa"), participant("research", "Research Analyst", "unexpected")];
    const api = async (operation, fields) => {
      const response = await fetch(origin + "/api/agent", { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "run_center", operation, owner, id, ...fields }), signal: AbortSignal.timeout(15000) });
      const data = await response.json();
      assert.ok(response.ok, data.error);
      return data;
    };
    await api("set_approval_mode", { mode: "auto" });
    const lead = participant("prism", "Gem", name);
    let { run: state } = await api("start", { ...lead,
      room: { id: randomUUID(), title: "TEAM · Zoo", kind: "room", mode: "local", projectFolder: folder },
      roomSection: "rooms", builtins: true, memoryLearning: false, roomAgents: members,
      participants: [lead, ...members].map(({ agent }) => agent),
      history: [{ role: "user", content: goal, at: Date.now(), id: randomUUID() }]
    });
    for (let i = 0; ["queued", "running", "approval"].includes(state.status); i++) {
      assert.ok(i < 300, "Room run timed out");
      await delay(75);
      ({ run: state } = await api("get"));
    }
    const { events } = await api("events");
    const done = events.filter(event => event.type === "tool.completed");
    assert.equal(await readFile(path.join(folder, entry), "utf8"), fixture);
    const summary = {
      name, runId: id, status: state.status, elapsedMs: state.updatedAt - state.startedAt, prompt: goal,
      toolCalls: done.map(({ tool, agentId, detail, status, elapsedMs, exitCode }) => ({ tool, agentId, detail, status, elapsedMs, exitCode })),
      tasks: state.teamPlan.tasks.map(({ agentName, role, status, verified, files, evidence }) => ({ agentName, role, status, verified, files, evidence })),
      artifacts: state.documents.map(({ title, source }) => ({ title, path: source?.path }))
    };
    if (outputDir) {
      await writeFile(path.join(outputDir, name + ".jsonl"), events.map(event => JSON.stringify(event)).join("\n") + "\n");
      await writeFile(path.join(outputDir, name + ".json"), JSON.stringify(summary, null, 2));
    }
    return { summary, state };
  }

  const solo = await run("solo", prompt.replace("ทำงาน เป็นทีมหน่อย ", ""));
  assert.equal(solo.state.status, "completed", solo.state.error);
  assert.equal(solo.summary.tasks.length, 1);
  assert.equal(solo.summary.toolCalls.filter(event => event.tool === "inspect_preview" && event.agentId === "prism" && event.exitCode === 0).length, 2);
  assert.equal(solo.summary.artifacts.filter(doc => doc.path === entry).length, 1);

  const team = await run("coordinator", prompt);
  assert.equal(team.state.status, "completed", [team.state.error, ...assertions].join("\n"));
  assert.deepEqual(team.summary.tasks.map(task => task.agentName), ["Gem", "Code Studio", "QA"]);
  assert.equal(team.summary.tasks[2].verified, true);
  assert.equal(team.summary.toolCalls.filter(event => event.tool === "tell_agent").length, 2);
  assert.equal(team.summary.toolCalls.filter(event => event.tool === "inspect_preview" && event.agentId === "qa" && event.exitCode === 0).length, 2);
  assert.equal(team.summary.artifacts.filter(doc => doc.path === entry).length, 1);

  const skipped = await run("skip-check", prompt);
  assert.equal(skipped.state.status, "unverified");
  assert.equal(skipped.summary.tasks.length, 2);
  assert.deepEqual(assertions, []);
  assert.equal(requests.unexpected, undefined);
  assert.equal(requests.builder, 2, "Each successful builder hands off immediately after its verified HTML write.");
  console.log(JSON.stringify({ solo: solo.summary, team: team.summary, missingQa: skipped.summary.status, requests }));

  if (outputDir) {
    const browser = await chromium.launch({ channel: "msedge", headless: true });
    try {
      const context = await browser.newContext();
      await context.route("**/*", route => route.abort());
      const page = await context.newPage();
      for (const [name, size] of [["desktop", { width: 1280, height: 900 }], ["mobile", { width: 390, height: 844 }]]) {
        await page.setViewportSize(size);
        await page.setContent(team.state.documents.find(doc => doc.source?.path === entry).content, { waitUntil: "load" });
        await page.locator("#map-toggle").click();
        await page.locator("#note").waitFor();
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        await page.screenshot({ path: path.join(outputDir, "zoo-" + name + ".png"), fullPage: true });
      }
    } finally { await browser.close(); }
  }
});
