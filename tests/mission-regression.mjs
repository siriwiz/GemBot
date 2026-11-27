import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { mkdtemp, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { conversationTools, directoryTools } from "../lib/room-context.mjs";
import { validatePlan } from "../lib/mission-plan.mjs";
import { roomAssignments, handoffFor } from "../lib/room-dispatch.mjs";
import { missionHistory, recordMissionReply, reviewReply } from "../lib/mission-dialogue.mjs";

const contextNames = [...conversationTools, ...directoryTools].map(tool => tool.name);
const teamNames = ["update_plan", "ask_agent", "tell_agent", "list_tasks", "get_task"];

test("mission replies preserve author, handoff and repair links across attempts", () => {
  const build={id:"b",role:"builder",title:"Build",summary:"Created report.txt.",files:["report.txt"],status:"completed",attempts:1,dependsOn:[],finishedAt:100};
  const review={id:"r",role:"reviewer",title:"Review",summary:"Fix the title.",status:"running",attempts:1,dependsOn:["b"],finishedAt:101};
  const run={id:"run",input:{},startedAt:90,mission:{tasks:[build,review]}};
  assert.equal(missionHistory(run)[0].agentName,"Code Studio");
  run.mission.replies=missionHistory(run);
  const feedback=recordMissionReply(run,review,"changes_requested",["b"]);
  assert.equal(run.mission.replies.at(-1).missionReply.replyTo.id,"mission:run:reply:b:1");
  assert.equal(run.mission.replies.at(-1).missionReply.recipients[0].name,"Code Studio");
  run.mission.repairRequests={b:{replyId:feedback}};
  build.attempts=2;build.summary="Fixed the title.";build.finishedAt=102;
  recordMissionReply(run,build,"completed");
  recordMissionReply(run,build,"completed");
  assert.equal(run.mission.replies.length,3);
  assert.equal(run.mission.replies.at(-1).missionReply.replyTo.id,feedback);
  assert.equal(run.mission.replies[0].content,"Created report.txt.");
  assert.deepEqual(reviewReply(JSON.stringify({decision:"changes_requested",summary:"Fix the title."})),{summary:"Fix the title.",passed:false});
});
test("Room team messages route explicit addressed work and preserve inline references", () => {
  const members = [
    {id:"b",handle:"builder",name:"Code Studio"},
    {id:"r",handle:"reviewer",name:"Reviewer"},
    {id:"q",handle:"qa",name:"QA"},
    {id:"c",handle:"ช่าง",name:"ช่าง"},
  ];
  const chat = roomAssignments("@ช่าง สรุป 12 กับ 18 แล้วให้ @reviewer ตรวจยอด", members, false);
  assert.deepEqual(chat.map(task => [task.agentId, task.role, task.dependsOn]), [["c","builder",[]],["r","reviewer",["turn-1"]]]);
  const local = roomAssignments("@builder สร้าง report.txt\n2. @reviewer ตรวจไฟล์\n3. @qa รัน check.cjs ด้วย Node\n4. @builder สรุปผล", members, true);
  assert.deepEqual(local.map(task => task.agentId), ["b","r","q","b"]);
  assert.equal(local[2].role, "qa");
  assert.equal(roomAssignments("@reviewer ตรวจงานล่าสุดของ @builder", members, true).length, 0);
  assert.equal(roomAssignments("@builder ตอบปกติ\n~~~\n@reviewer sample\n~~~", members, false).length, 0);
  assert.equal(handoffFor("งานเสร็จ\nส่งต่อ: @ช่าง คำนวณผลต่าง", "ช่าง"), "คำนวณผลต่าง");
  assert.equal(handoffFor("Handoff: @reviewer Check this.", "qa"), undefined);
});
test("reject a plan cycle", () => {
  const tasks = [
    { id: "build", title: "Build", role: "builder", prompt: "Build.", dependsOn: ["verify"] },
    { id: "verify", title: "Verify", role: "qa", prompt: "Verify.", dependsOn: ["build"] },
  ];
  assert.throws(() => validatePlan(tasks), /cycle/);
});

test("Mission verifies and delivers real files, repairs a bad report, and resumes on server startup", { timeout: 95000 }, async t => {
  const workspace = await mkdtemp(path.join(tmpdir(), "prism-mission-project-"));
  const dataDir = await mkdtemp(path.join(tmpdir(), "prism-mission-runs-"));
  const probe = createServer();
  await new Promise(resolve => probe.listen(0, "127.0.0.1", resolve));
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  const base = "http://127.0.0.1:" + port + "/api/agent";
  const owner = randomUUID();
  const config = { provider: "demo" };
  const team = Object.fromEntries(["builder", "reviewer", "qa"].map(role => [role, { agent: { id: role, name: role, prompt: "Use evidence." }, config }]));
  const room = { id: randomUUID(), title: "Mission QA workspace", mode: "local", projectFolder: workspace };
  const goal = "Create an HTML report from sales.csv and verify it.";
  const setup = { room, team, goal, kind: "csv", csvPath: "sales.csv", column: "amount" };
  let server;
  const stop = () => server && !server.killed ? new Promise(resolve => { server.once("exit", resolve); server.kill(); }) : undefined;
  t.after(stop);
  async function start() {
    server = spawn(process.execPath, [".next/standalone/server.js"], {
      env: { ...process.env, HOSTNAME: "127.0.0.1", PORT: String(port), PRISM_RUN_DATA: dataDir, PRISM_DESKTOP_SECRET: "", PRISM_REMOTE: "0", NEXT_TELEMETRY_DISABLED: "1" },
      stdio: "ignore", windowsHide: true,
    });
    for (let i = 0; i < 60; i++) {
      if (await fetch(base).then(r => r.ok, () => false)) return;
      await delay(250);
    }
    throw new Error("Prism did not start");
  }
  async function api(operation, fields = {}) {
    const r = await fetch(base, { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "run_center", operation, owner, ...fields }) });
    const value = await r.json();
    assert.ok(r.ok, value.error);
    return value;
  }
  async function finish(id, wanted) {
    for (let i = 0; i < 100; i++) {
      const { run } = await api("get", { id });
      if (run.status === wanted) return run;
      if (!["queued", "running", "interrupted"].includes(run.status)) throw new Error(run.status + ": " + run.error);
      await delay(150);
    }
    throw new Error("Mission did not reach " + wanted);
  }
  await writeFile(path.join(workspace, "sales.csv"), "month,amount\r\nJan,100.20\r\nFeb,200.90\r\nMarch,-1.10\r\n");
  await start();
  const plan = await api("plan_mission", setup);
  assert.equal(plan.tasks.length, 4);
  assert.deepEqual(plan.tasks[2].dependsOn, ["build", "baseline"]);
  const id = randomUUID();
  await api("start_mission", { ...setup, id, tasks: plan.tasks });
  const run = await finish(id, "completed");
  assert.equal(run.mission.verification.total, "300");
  assert.equal(run.mission.verification.rows, 3);
  assert.equal(run.mission.verification.passed, true);
  assert.equal(run.mission.delivery.length, 2);
  assert.match(await readFile(path.join(workspace, "prism-delivery-" + id, "report.html"), "utf8"), /<strong data-total>300<\/strong>/);
  assert.equal((await readdir(path.join(workspace, "prism-delivery-" + id))).length, 2);

  const missing = randomUUID();
  await api("start_mission", { ...setup, csvPath: "missing.csv", id: missing });
  const blocked = await finish(missing, "needs_input");
  assert.match(blocked.error, /missing\.csv/u);
  await writeFile(path.join(workspace, "missing.csv"), "month,amount\nX,3\n");
  await api("resume", { id: missing });
  await finish(missing, "completed");

  // Persist a checkpoint equivalent to a worker stopping before its QA task.
  await stop();
  const recoveredId = randomUUID();
  const record = JSON.parse(await readFile(path.join(dataDir, owner, id + ".json"), "utf8"));
  Object.assign(record, { id: recoveredId, status: "running", phase: "QA", documents: [], startedAt: Date.now() });
  Object.assign(record.mission, {
    beganAt: Date.now(), completedAt: undefined, deliveryStarted: undefined, delivery: undefined,
    verification: undefined, report: record.mission.report.replace("data-total>300<", "data-total>1<"),
  });
  for (const task of record.mission.tasks.filter(task => ["verify", "deliver"].includes(task.id))) {
    Object.assign(task, { status: task.id === "verify" ? "running" : "pending", attempts: task.id === "verify" ? 1 : 0 });
  }
  await writeFile(path.join(dataDir, owner, recoveredId + ".json"), JSON.stringify(record));
  const expiredId = randomUUID();
  const expired = structuredClone(record);
  expired.id = expiredId;
  expired.mission.minutes = 1;
  expired.mission.beganAt = Date.now() - 61000;
  // Keep the interrupted task at its checkpoint while the time budget is exhausted.
  await writeFile(path.join(dataDir, owner, expiredId + ".json"), JSON.stringify(expired));
  await start();
  const timedOut = await finish(expiredId, "unverified");
  assert.match(timedOut.error, /time budget/iu);
  assert.equal(timedOut.mission.tasks.find(task => task.id === "build").status, "completed");
  await api("extend_mission", { id: expiredId });
  await api("resume", { id: expiredId });
  await finish(expiredId, "completed");
  const recovered = await finish(recoveredId, "completed");
  assert.equal(recovered.mission.repairs, 1);
  assert.match(recovered.mission.lastCorrection, /Expected total 300, report shows 1/u);
  assert.equal(recovered.mission.tasks.find(task => task.id === "baseline").attempts, 2);
  assert.equal(recovered.mission.verification.total, "300");
  assert.equal(recovered.mission.delivery.length, 2);
  assert.equal((await readdir(path.join(workspace, "prism-delivery-" + recoveredId))).length, 2);
  await api("start_mission", { ...setup, id: recoveredId });
  assert.equal((await api("get", { id: recoveredId })).run.status, "completed");

  // Exercise the same dispatcher against the Local Work tools with a mock OpenAI-compatible model.
  const observed = [];
  let holdReview = true;
  let reviewing = false;
  const makeCall = (name, args) => ({ tool_calls: [{ index: 0, id: randomUUID(), type: "function", function: { name, arguments: JSON.stringify(args) } }] });
  const mock = createServer(async (req, res) => {
    let wire = "";
    for await (const part of req) wire += part;
    const { messages, tools = [] } = JSON.parse(wire);
    const user = messages.findLast(message => message.role === "user")?.content || "";
    const results = messages.filter(message => message.role === "tool");
    const tool = results[0];
    const names = tools.map(item => item.function.name);
    let delta;
    if (messages[0].content.startsWith("Plan a Local Work mission")) {
      const reuse = user.includes("reuse recorded verification");
      delta = { content: JSON.stringify({ tasks: reuse ? [
        { id: "build", title: "Build and check", role: "builder", dependsOn: [], prompt: "Create new folder sealed with report.txt and check.cjs. Run check.cjs with Node." },
        { id: "review", title: "Review handoff", role: "reviewer", dependsOn: ["build"], prompt: "Read project file report.txt and check.cjs and review their exact text." },
        { id: "verify", title: "Verify acceptance evidence", role: "qa", dependsOn: ["review"], prompt: "Run node <folder>/check.cjs and report the exit code." },
      ] : [
        { id: "build", title: "Build file", role: "builder", dependsOn: [], prompt: "Create project file report.txt with text Mission passed." },
        { id: "review", title: "Review file", role: "reviewer", dependsOn: ["build"], prompt: "Read project file report.txt and report its exact text." },
        { id: "verify", title: "Run acceptance check", role: "qa", dependsOn: ["review"], prompt: "Run check.cjs with Node in the workspace and report the exit code." },
      ] }) };
    } else if (user.startsWith("Draft source fixture")) {
      observed.push({ role: "draft-text", names });
      delta = { content: "Draft code. " + "x".repeat(1600) + " FULL_DRAFT_MARKER" };
    } else if (user.startsWith("Review source fixture")) {
      observed.push({ role: "review-text", names, fullDraft: user.includes("FULL_DRAFT_MARKER") });
      delta = { content: "Reviewed the full draft without opening project files." };
    } else if (user.startsWith("Create new folder sealed")) {
      const files = [{ name: "report.txt", content: "Mission passed.\n" }, { name: "check.cjs", content: "process.stdout.write(\"PASS\");\n" }];
      delta = !results.length ? makeCall("create_project_files", { path: "sealed", files }) : results.length === 1 ?
        makeCall("run_node_check", { path: "sealed/check.cjs" }) : { content: "Built and checked the files." };
    } else if (user.startsWith("Create project file")) {
      observed.push({ role: "build", tool: Boolean(tool), names });
      delta = tool ? { content: "Created report.txt." } : makeCall("create_file", { path: "report.txt", content: "Mission passed.\n" });
    } else if (user.startsWith("Read project file")) {
      if (holdReview && !tool) { reviewing = true; return; }
      observed.push({ role: "review", tool: Boolean(tool), names, hasFile: user.includes("Mission passed.") });
      delta = { content: "The exact content is Mission passed." };
    } else {
      observed.push({ role: "qa", tool: Boolean(tool), names });
      delta = tool ? { content: "The workspace check passed." } : makeCall("run_node_check", { path: "check.cjs" });
    }
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.end("data: " + JSON.stringify({ choices: [{ delta }] }) + "\n\ndata: [DONE]\n\n");
  });
  await new Promise(resolve => mock.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => mock.close(resolve)));
  const strata = { provider: "strata", url: "http://127.0.0.1:" + mock.address().port + "/v1", model: "mission-fixture" };
  const delivery = { kind: "general", room, goal: "Create a report.txt, review it, and run check.cjs with Node.", team:
    Object.fromEntries(Object.entries(team).map(([role, member]) =>
      [role, { ...member, agent: { ...member.agent, localAccess: role === "qa" ? "terminal" : role === "reviewer" ? "read" : "write" }, config: strata, thinking: "none" }])) };
  await writeFile(path.join(workspace, "check.cjs"), "require('node:assert/strict').equal(require('node:fs').readFileSync('report.txt','utf8').trim(),'Mission passed.');\n");
  const customPlan = await api("plan_mission", delivery);
  const customId = randomUUID();
  await api("start_mission", { ...delivery, id: customId, tasks: customPlan.tasks });
  const approvals = [];
  let custom;
  let restarted = false;
  for (let i = 0; i < 120; i++) {
    if (reviewing && !restarted) {
      assert.equal((await api("get", { id: customId })).run.mission.tasks[0].status, "completed");
      await stop();
      holdReview = false;
      await start();
      restarted = true;
    }
    custom = (await api("get", { id: customId })).run;
    if (custom.status === "approval") {
      approvals.push(custom.pending.tool.name);
      await api("decide", { id: customId, approvalId: custom.pending.id, approved: true });
    } else if (!["running", "queued", "interrupted"].includes(custom.status)) break;
    await delay(150);
  }
  assert.equal(custom.status, "completed", custom.error);
  assert.equal(restarted, true);
  assert.equal(custom.mission.tasks.find(task => task.id === "build").attempts, 1);
  assert.equal(custom.mission.tasks.find(task => task.id === "review").attempts, 1);
  assert.deepEqual(approvals, ["create_file", "run_node_check"]);
  assert.equal(custom.mission.tasks.find(task => task.id === "verify").verified, true);
  assert.match(await readFile(path.join(workspace, "report.txt"), "utf8"), /Mission passed/);
  assert.equal(custom.mission.delivery[0]?.path, "report.txt");
  assert.ok(observed.some(call => call.role === "review" && call.hasFile && call.names.every(name => [...contextNames, ...teamNames].includes(name))));
  assert.ok(observed.some(call => call.role === "qa" && call.names.includes("run_node_check") && !call.names.includes("run_command")));


  const reusable = { ...delivery, goal: "Build and reuse recorded verification.", team: { ...delivery.team,
    builder: { ...delivery.team.builder, agent: { ...delivery.team.builder.agent, localAccess: "terminal" } },
    qa: { ...delivery.team.qa, agent: { ...delivery.team.qa.agent, localAccess: "read" } },
  } };
  const { tasks: reuseTasks } = await api("plan_mission", reusable);
  const reusableId = randomUUID();
  const qaCallsBefore = observed.filter(call => call.role === "qa").length;
  await api("start_mission", { ...reusable, id: reusableId, tasks: reuseTasks });
  let reused;
  const reuseApprovals = [];
  for (let i = 0; i < 100; i++) {
    reused = (await api("get", { id: reusableId })).run;
    if (reused.status === "approval") {
      reuseApprovals.push(reused.pending.tool.name);
      await api("decide", { id: reusableId, approvalId: reused.pending.id, approved: true });
    } else if (!["running", "queued"].includes(reused.status)) break;
    await delay(150);
  }
  assert.equal(reused.status, "completed", reused.error);
  assert.deepEqual(reuseApprovals, ["create_project_files", "run_node_check"]);
  assert.equal(observed.filter(call => call.role === "qa").length, qaCallsBefore);
  const receipt = reused.mission.tasks.find(task => task.role === "qa").evidence[0];
  assert.equal(receipt.exitCode, 0);
  assert.equal(receipt.detail, "sealed/check.cjs");
  assert.equal(receipt.agent, "builder");
  assert.match(receipt.output, /PASS/u);

  // A source file changed after the check. Read-only QA must wait for new evidence.
  const stale = JSON.parse(await readFile(path.join(dataDir, owner, reusableId + ".json"), "utf8"));
  await stop();
  const staleId = randomUUID();
  stale.id = staleId;
  stale.status = "running";
  stale.mission.delivery = [];
  stale.mission.tasks.find(task => task.role === "qa").status = "pending";
  await writeFile(path.join(workspace, "sealed", "report.txt"), "Edited after check.\n");
  await writeFile(path.join(dataDir, owner, staleId + ".json"), JSON.stringify(stale));
  await start();
  const needsNewCheck = await finish(staleId, "needs_input");
  assert.match(needsNewCheck.error, /unchanged Node result was unavailable/u);
  assert.equal(needsNewCheck.mission.repairs, 0);
  assert.equal(needsNewCheck.mission.tasks.find(task => task.role === "builder").attempts, 1);


  const workflowRoom = { ...room, id: randomUUID(), mode: "chat", title: "Workflow Room" };
  const workflow = { id: randomUUID(), title: "Verify reusable workflow", chatId: workflowRoom.id,
    steps: [
      { title: "Draft", prompt: "Draft a short report.", agentId: "builder", status: "completed", output: "Old draft" },
      { title: "Review", prompt: "Review the report.", agentId: "reviewer", status: "completed", output: "Old review" },
    ] };
  const workflowIds = [randomUUID(), randomUUID()];
  for (const workflowId of workflowIds) {
    await api("start_plan", { id: workflowId, workflow, room: workflowRoom, runners: [team.builder, team.reviewer] });
    const finished = await finish(workflowId, "completed");
    assert.equal(finished.planId, workflow.id);
    assert.equal(finished.mission.tokenBudget, null);
    assert.equal(finished.mission.replies.length, 2);
    assert.ok(finished.mission.replies.every(reply => !reply.content.startsWith("Old")));
    const { task } = await api("get_task", { taskId: workflowId + ":step-2", chatId: workflowRoom.id });
    assert.equal(task.status, "completed");
    assert.equal(task.dependencies[0].id, workflowId + ":step-1");
  }
  const rejected = await fetch(base, { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "run_center", operation: "get_task", owner, chatId: randomUUID(), taskId: workflowIds[0] + ":step-1" }) });
  assert.equal(rejected.ok, false);
  const single = randomUUID();
  await api("start_task", { id: single, room: workflowRoom, goal: "Summarize this test", assignee: team.builder });
  const completedTask = await finish(single, "completed");
  assert.equal(completedTask.mission.tasks.length, 1);
  assert.equal(completedTask.mission.replies[0].agentId, "builder");


  const workflowProject = await mkdtemp(path.join(tmpdir(), "prism-workflow-files-"));
  await writeFile(path.join(workflowProject, "check.cjs"), "require('node:assert/strict').equal(require('node:fs').readFileSync('report.txt','utf8').trim(),'Mission passed.');\n");
  const localRoom = { id: randomUUID(), title: "Workflow Local Work", mode: "local", projectFolder: workflowProject };
  const localWorkflow = { id: randomUUID(), title: "Create and verify", chatId: localRoom.id,
    steps: [
      { title: "Build", prompt: "Create project file report.txt with text Mission passed.", agentId: "builder" },
      { title: "Review", prompt: "Read project file report.txt and report its exact text.", agentId: "reviewer" },
      { title: "QA", prompt: "Run check.cjs with Node in the workspace and report the exit code.", agentId: "qa" },
    ] };
  const localRunId = randomUUID();
  await api("start_plan", { id: localRunId, workflow: localWorkflow, room: localRoom, runners: Object.values(delivery.team) });
  let workflowRun;
  const workflowApprovals = [];
  for (let i = 0; i < 120; i++) {
    workflowRun = (await api("get", { id: localRunId })).run;
    if (workflowRun.status === "approval") {
      workflowApprovals.push(workflowRun.pending.tool.name);
      await api("decide", { id: localRunId, approvalId: workflowRun.pending.id, approved: true });
    } else if (!["running", "queued"].includes(workflowRun.status)) break;
    await delay(100);
  }
  assert.equal(workflowRun.status, "completed", workflowRun.error);
  assert.deepEqual(workflowApprovals, ["create_file", "run_node_check"]);
  assert.deepEqual(workflowRun.mission.replies.map(reply => reply.agentId), ["builder", "reviewer", "qa"]);
  const { task: qaTask } = await api("get_task", { taskId: localRunId + ":step-3", chatId: localRoom.id });
  assert.equal(qaTask.evidence.at(-1).exitCode, 0);


  const draftRoom = { ...localRoom, id: randomUUID(), title: "Local Work text review" };
  const draftWorkflow = { id: randomUUID(), title: "Review a text handoff", chatId: draftRoom.id, steps: [
    { title: "Draft", prompt: "Draft source fixture calc.cjs for review in chat.", agentId: "builder" },
    { title: "Review", prompt: "Review source fixture from the previous draft for arithmetic in chat.", agentId: "reviewer" },
  ] };
  const draftId = randomUUID();
  await api("start_plan", { id: draftId, workflow: draftWorkflow, room: draftRoom, runners: [delivery.team.builder, delivery.team.reviewer] });
  const textReview = await finish(draftId, "completed");
  assert.equal(textReview.mission.tasks[1].summary, "Reviewed the full draft without opening project files.");
  assert.deepEqual(observed.filter(call => call.role === "draft-text" || call.role === "review-text").map(call => ({ ...call, names: call.names.filter(name => ![...contextNames, ...teamNames].includes(name)) })),
    [{ role: "draft-text", names: [] }, { role: "review-text", names: [], fullDraft: true }]);

});
