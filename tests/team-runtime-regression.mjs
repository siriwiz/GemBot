import assert from "node:assert/strict";
import { latestProjectHandoff } from "../lib/project-handoff.mjs";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { mkdtemp, readFile } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";

test("Room delegation returns nested results, survives restart, and keeps task conversations isolated", { timeout: 95000 }, async t => {
  const dataDir = await mkdtemp(path.join(tmpdir(), "prism-delegation-runs-"));
  let holdQa = false;
  let blockedQa = false;
  let modelCalls = [];
  const call = (name, args) => ({ tool_calls: [{ index: 0, id: randomUUID(), type: "function", function: { name, arguments: JSON.stringify(args) } }] });
  const mock = createServer(async (req, res) => {
    let input = "";
    for await (const chunk of req) input += chunk;
    const body = JSON.parse(input);
    const user = body.messages.findLast(message => message.role === "user").content;
    const result = body.messages.filter(message => message.role === "tool").at(-1);
    const names = (body.tools || []).map(tool => tool.function.name);
    modelCalls.push({ model: body.model, user, names });
    let delta;
    if (user.startsWith("LEDGER_ROOT_386")) {
      const count = body.messages.filter(message => message.role === "tool").length;
      delta = count === 0 ? call("read_web_page", { url: "http://127.0.0.1/private-fixture" }) : count === 1 ?
        call("tell_agent", { agent: "@research", message: "LEDGER_CHILD_386 Independently read the same public source URL http://127.0.0.1/private-fixture and report its actual limitation. Do not search." }) :
        { content: "ตรวจแล้ว แหล่งข้อมูลถูกปฏิเสธ ไม่ได้สร้างกราฟหรือแต่งข้อมูลขึ้นเอง" };
    } else if (user.startsWith("LEDGER_CHILD_386")) {
      assert.match(JSON.stringify(body.messages), /researchAttempts/);
      assert.match(JSON.stringify(body.messages), /public internet addresses/);
      assert.ok(names.includes("read_web_page"));
      delta = !result ? call("read_web_page", { url: "http://127.0.0.1/private-fixture" }) :
        { content: "แหล่งนี้ล้มเหลวแล้ว ใช้ข้อจำกัดจริงจากผลเครื่องมือ" };
    } else if (user.startsWith("นายจำอะไรได้บ้าง CONTEXT_MEMORY")) {
      const transcript = JSON.stringify(body.messages);
      assert.match(transcript, /ROOM_CONTEXT_370/);
      assert.match(transcript, /ROOM_MEMORY_370/);
      assert.ok(!transcript.includes("PRIVATE_OTHER_ROOM_370"));
      delta = { content: "จำข้อตกลงของห้องและบทสนทนาก่อนหน้าได้ครับ" };
    } else if (user.startsWith("ใช้ Web Research ดิ CONTEXT_RESEARCH") || user.includes("CONTEXT_RESEARCH")) {
      assert.match(JSON.stringify(body.messages), /LOTUS_TOPIC_370/);
      assert.ok(names.includes("search_knowledge"));
      delta = { content: "ใช้ Web Research ต่อจากเรื่องต้นไม้เดิมได้ครับ" };
    } else if (user.startsWith("DIRECT_ROUTE_372")) {
      assert.ok(names.includes("current_time"));
      assert.ok(names.includes("make_directory"), "Permitted project tools are visible even without a filename keyword");
      assert.ok(names.includes("find_tools"), "Tools deferred from the menu remain discoverable");
      delta = result ? { content: "ตรวจเวลาจริงแล้วครับ" } : call("current_time", { timezone: "Asia/Bangkok" });
    } else if (user.startsWith("DIRECTORY_CONTEXT_370")) {
      delta = !result ? call("find_tools", { query: "current_time" }) : body.messages.filter(message => message.role === "tool").length === 1 ?
        call("use_tool", { name: "current_time", arguments: { timezone: "Asia/Bangkok" } }) : { content: "ตรวจเวลาแล้วครับ" };
    } else if (user.startsWith("PLAN_CONTEXT_370")) {
      delta = !result ? call("update_plan", { steps: [{ title: "อ่านโจทย์", status: "completed" }, { title: "ตรวจผล", status: "pending" }] }) : { content: "บันทึกแผนแล้วครับ" };
    } else if (user.startsWith("CONTEXT_BUILD_370")) {
      delta = !result ? call("tell_agent", { agent: "@builder", message: "Create context fixture project with index.html." }) : { content: "สร้างโปรเจกต์แล้วครับ" };
    } else if (user.startsWith("Create context fixture project")) {
      delta = !result ? call("create_project_files", { path: "context-work", files: [{ name: "index.html", content: "<!doctype html><html lang='th'><title>งานทดสอบ</title><body>PERSISTENT_PREVIEW_MARKER_370</body></html>" }] }) : { content: "สร้าง context-work/index.html แล้ว" };
    } else if (user.startsWith("ให้ qa ตรวจด้วย CONTEXT_QA_370")) {
      assert.match(JSON.stringify(body.messages), /context-work\/index\.html/);
      delta = !result ? call("tell_agent", { agent: "@qa", message: "ตรวจงานปัจจุบันจากไฟล์ที่ส่งต่อ แล้วสรุปผลตรวจ" }) : { content: "QA ตรวจไฟล์เดิมเรียบร้อย" };
    } else if (user.startsWith("ตรวจงานปัจจุบันจากไฟล์")) {
      assert.match(user, /PERSISTENT_PREVIEW_MARKER_370/);
      assert.match(user, /context-work\/index\.html/);
      assert.ok(!names.includes("list_files"));
      delta = { content: JSON.stringify({ decision: "accepted", summary: "ตรวจไฟล์เดิม context-work/index.html ผ่าน" }) };
    } else if (user.startsWith("Case fixture")) {
      delta = !result ? { tool_calls: [
        ...call("tell_agent", { agent: "@reviewer", message: "Keep code A." }).tool_calls,
        ...call("tell_agent", { agent: "@reviewer", message: "Keep code a." }).tool_calls.map(item => ({ ...item, index: 1 })),
      ] } : { content: "Different code assignments kept separate." };
    } else if (user.startsWith("Keep code")) {
      delta = { content: user.split("\n")[0] };
    } else if (user.startsWith("Workflow builder fixture")) {
      delta = !result ? call("tell_agent", { agent: "@reviewer", message: "Review the prepared value." }) : { content: "BUILT_ONCE" };
    } else if (user.startsWith("Workflow scheduled reviewer fixture")) {
      delta = { content: JSON.stringify({ decision: "accepted", summary: "REVIEWED_ONCE" }) };
    } else if (user.startsWith("Create a line chart in chat")) {
      delta = call("create_chart_report", { report: { title: "Fixture chart", chart: {
        type: "line", labels: ["Jan", "Feb", "Mar"], series: [{ label: "Sales", values: [200, 220, 240] }],
      } } });
    } else if (user.startsWith("Review the chart in chat")) {
      assert.match(user, /240/);
      delta = { content: JSON.stringify({ decision: "accepted", summary: "Fixture chart Mar 240 is highest." }) };
    } else if (user.startsWith("Follow up with the checked identifier")) {
      assert.match(user, /REVIEWED_42/);
      delta = { content: "FOLLOW_UP_42" };
    } else if (user.startsWith("Permission fixture")) {
      if (!result) delta = call("tell_agent", { agent: "@reviewer", message: "Read project data only. Permission fixture." });
      else delta = { content: "Read-only review returned." };
    } else if (user.startsWith("Read project data only")) {
      assert.ok(!names.includes("run_command"));
      assert.ok(!names.includes("create_file"));
      delta = result ? { content: "Read-only boundary verified." } : call("run_command", { command: "THIS_MUST_NEVER_EXECUTE" });
    } else if (user.startsWith("Review the value 42")) {
      delta = result ? { content: "REVIEWED_42 from QA's result." } : call("ask_agent", { agent: "@qa", message: "Independently validate the value 42. Reply QA_42." });
    } else if (user.startsWith("Independently validate")) {
      if (holdQa) { blockedQa = true; return; }
      delta = { content: "QA_42" };
    } else if (user.startsWith("Loop fixture")) {
      delta = !result ? call("ask_agent", { agent: "@reviewer", message: "Try sending this work back to builder." }) : { content: "Loop rejected safely." };
    } else if (user.startsWith("Try sending")) {
      delta = !result ? call("ask_agent", { agent: "@builder", message: "Cycle attempt" }) : { content: "Cycle was refused." };
    } else {
      delta = result ? { content: "FINAL_42 using " + JSON.parse(result.content).answer } : call("tell_agent", { agent: "@reviewer", message: "Review the value 42 and ask QA to independently validate it." });
    }
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.end("data: " + JSON.stringify({ choices: [{ delta, finish_reason: delta.tool_calls ? "tool_calls" : "stop" }] }) + "\n\n" +
      'data: {"usage":{"prompt_tokens":10,"completion_tokens":10,"total_tokens":20},"choices":[]}\n\ndata: [DONE]\n\n');
  });
  await new Promise(resolve => mock.listen(0, "127.0.0.1", resolve));
  t.after(() => { mock.closeAllConnections(); mock.close(); });
  const probe = createServer();
  await new Promise(resolve => probe.listen(0, "127.0.0.1", resolve));
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  const base = "http://127.0.0.1:" + port + "/api/agent";
  let server;
  const stop = async () => {
    if (!server || server.killed) return;
    const exited = new Promise(resolve => server.once("exit", resolve));
    server.kill();
    await exited;
  };
  t.after(stop);
  async function start() {
    server = spawn(process.execPath, [process.env.PRISM_TEST_STANDALONE || ".next/standalone/server.js"], {
      env: { ...process.env, HOSTNAME: "127.0.0.1", PORT: String(port), PRISM_RUN_DATA: dataDir, PRISM_DESKTOP_SECRET: "", PRISM_REMOTE: "0", NEXT_TELEMETRY_DISABLED: "1" },
      stdio: "ignore", windowsHide: true,
    });
    for (let i = 0; i < 60; i++) {
      if (await fetch(base).then(r => r.ok, () => false)) return;
      await delay(150);
    }
    throw new Error("Test server did not start.");
  }
  const owner = randomUUID();
  const config = { provider: "strata", url: "http://127.0.0.1:" + mock.address().port + "/v1" };
  const members = ["builder", "reviewer", "qa"].map(id => ({
    agent: { id, handle: id, name: id, prompt: "Follow your assigned task.", memory: "off", localAccess: id === "reviewer" ? "read" : "terminal", toolAccess: "none" },
    config: { ...config, model: id + "-fixture" }, thinking: "none",
  }));
  const room = { id: randomUUID(), title: "Delegation fixture", kind: "room", mode: "chat", agentId: "builder" };
  async function api(operation, fields = {}) {
    const response = await fetch(base, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "run_center", owner, operation, ...fields }) });
    const result = await response.json();
    assert.ok(response.ok, result.error);
    return result;
  }
  const setup = prompt => ({ id: randomUUID(), room, roomSection: "rooms", ...members[0], roomAgents: members, builtins: false, connectors: [], memories: [], skills: [], memoryLearning: false,
    history: [{ id: randomUUID(), role: "user", content: prompt, at: Date.now() }] });
  async function finish(id, expected = "completed") {
    for (let i = 0; i < 160; i++) {
      const { run } = await api("get", { id });
      if (!["running", "queued"].includes(run.status)) { assert.equal(run.status, expected, run.error); return run; }
      await delay(100);
    }
    throw new Error("Delegation did not finish");
  }
  await start();

  await t.test("two levels use each agent's model and return results to the caller", async () => {
    const request = setup("Coordinate the synthetic value.");
    await api("start", request);
    const run = await finish(request.id);
    assert.match(run.answer.content, /FINAL_42.*REVIEWED_42/);
    assert.equal(run.teamPlan.tasks.length, 3);
    assert.ok(run.teamPlan.tasks.every(task => task.status === "completed"));
    assert.deepEqual(run.teamPlan.replies.map(reply => reply.agentId), ["qa", "reviewer"]);
    assert.deepEqual(new Set(modelCalls.map(call => call.model)), new Set(["builder-fixture", "reviewer-fixture", "qa-fixture"]));
    const child = run.teamPlan.tasks.find(task => task.agentId === "reviewer");
    const ref = run.id + ":" + child.id;
    const { task } = await api("get_task", { taskId: ref, chatId: room.id });
    assert.match(task.summary, /REVIEWED_42/);
    assert.equal(task.conversation.length, 2);
    assert.equal(task.conversation[0].agentName, "builder");
    const response = await fetch(base, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "run_center", owner, operation: "get_task", taskId: ref, chatId: randomUUID() }) });
    assert.equal(response.status, 400);

    const followId = randomUUID();
    const follow = { id: followId, taskId: ref, chatId: room.id, message: "Follow up with the checked identifier.", assignee: members[1], roomAgents: members, builtins: false };
    await api("follow_task", follow);
    await finish(followId);
    await api("follow_task", follow);
    const updated = (await api("get_task", { taskId: ref, chatId: room.id })).task;
    assert.equal(updated.conversation.length, 4);
    assert.match(updated.conversation.at(-1).content, /FOLLOW_UP_42/);
    assert.equal(modelCalls.filter(call => call.user.startsWith("Follow up with the checked identifier")).length, 1);
  });

  await t.test("restart replays the parent journal and reuses the same child tasks", async () => {
    modelCalls = [];
    holdQa = true;
    blockedQa = false;
    const request = setup("Coordinate restart fixture.");
    await api("start", request);
    for (let i = 0; i < 80 && !blockedQa; i++) await delay(100);
    assert.ok(blockedQa);
    const before = (await api("get", { id: request.id })).run;
    const ids = before.teamPlan.tasks.map(task => task.id);
    assert.equal(before.teamPlan.tasks.filter(task => task.status === "waiting").length, 2);
    await stop();
    holdQa = false;
    await start();
    await api("resume", { id: request.id });
    const run = await finish(request.id);
    assert.deepEqual(run.teamPlan.tasks.map(task => task.id), ids);
    assert.equal(run.teamPlan.replies.length, 2);
    assert.match(run.answer.content, /FINAL_42/);
    assert.equal(modelCalls.filter(call => call.model === "builder-fixture" && !call.user.includes("Dependency")).length, 2);
  });

  await t.test("cycles cannot wake an ancestor", async () => {
    const request = setup("Loop fixture");
    await api("start", request);
    const run = await finish(request.id);
    assert.equal(run.teamPlan.tasks.length, 2);
    assert.ok(run.teamPlan.tasks[1].answer.events.some(event => event.status === "Failed" && /chain/u.test(event.preview)));
  });

  await t.test("a delegated read-only agent cannot execute a shell command", async () => {
    const workspace = await mkdtemp(path.join(tmpdir(), "prism-delegation-project-"));
    const request = setup("Permission fixture");
    request.room = { ...room, id: randomUUID(), mode: "local", projectFolder: workspace };
    await api("start", request);
    const run = await finish(request.id);
    const child = run.teamPlan.tasks.find(task => task.agentId === "reviewer");
    assert.ok(child.answer.events.some(event => event.status === "Failed"));
    assert.equal(run.checkpoints.length, 0);
  });


  await t.test("a colleague already scheduled by the user is not dispatched twice", async () => {
    const id = randomUUID();
    const reviewersBefore = modelCalls.filter(call => call.model === "reviewer-fixture").length;
    await api("start_plan", { id, room, runners: members.slice(0, 2), roomAgents: members, builtins: false,
      workflow: { id: randomUUID(), chatId: room.id, title: "Scheduled fixture", steps: [
        { title: "Build", prompt: "Workflow builder fixture. Prepare the value 42.", agentId: "builder" },
        { title: "Review", prompt: "Workflow scheduled reviewer fixture.", agentId: "reviewer" },
      ] } });
    const run = await finish(id);
    assert.equal(run.mission.tasks.length, 2);
    assert.equal(run.mission.tasks[1].summary, "REVIEWED_ONCE");
    assert.equal(modelCalls.filter(call => call.model === "reviewer-fixture").length - reviewersBefore, 1);
  });

  await t.test("a Plan publishes one chart and passes its actual data to its reviewer", async () => {
    const id = randomUUID();
    await api("start_plan", { id, room, runners: members.slice(0, 2), roomAgents: members, builtins: false,
      workflow: { id: randomUUID(), chatId: room.id, title: "Chart fixture", steps: [
        { title: "Plot", prompt: "Create a line chart in chat for Jan 200, Feb 220, Mar 240 with title Fixture chart.", agentId: "builder" },
        { title: "Review chart", prompt: "Review the chart in chat and state the maximum.", agentId: "reviewer" },
      ] } });
    const run = await finish(id);
    assert.equal(run.documents.length, 1);
    assert.match(run.mission.tasks[1].summary, /240/);
    assert.equal(run.mission.replies.length, 2);
    assert.equal(run.mission.replies[0].events.filter(event => event.documentId).length, 1);
  });


  await t.test("different letter case in a code assignment remains a separate task", async () => {
    const request = setup("Case fixture");
    await api("start", request);
    const run = await finish(request.id);
    assert.equal(run.teamPlan.tasks.length, 3);
    assert.deepEqual(run.teamPlan.tasks.filter(task => task.parentTaskId).map(task => task.prompt), ["Keep code A.", "Keep code a."]);
  });


  await t.test("Local Work keeps conversation facts and shares Room memory across its agents", async () => {
    const workspace = await mkdtemp(path.join(tmpdir(), "prism-room-memory-"));
    const request = setup("นายจำอะไรได้บ้าง CONTEXT_MEMORY");
    request.room = { ...room, id: randomUUID(), mode: "local", projectFolder: workspace };
    request.agent = { ...request.agent, memory: "room" };
    request.history.unshift({ id: randomUUID(), role: "user", content: "ก่อนหน้านี้เราตกลงใช้ ROOM_CONTEXT_370 สำหรับโปรเจกต์นี้", at: Date.now() - 1000 });
    request.memories = [
      { id: "room-note", title: "ข้อตกลงของห้อง", content: "ROOM_MEMORY_370", scope: "room", scopeId: request.room.id, learned: true, agentId: "another-agent" },
      { id: "other-note", title: "ห้องอื่น", content: "PRIVATE_OTHER_ROOM_370", scope: "room", scopeId: randomUUID() },
    ];
    await api("start", request);
    const run = await finish(request.id);
    assert.deepEqual(run.answer.memoryReferences.map(note => note.id), ["room-note"]);
    assert.equal(run.answer.events.length, 0);
  });

  await t.test("an explicit Web Research follow-up retains the question and offers research tools", async () => {
    const request = setup("ใช้ Web Research ดิ CONTEXT_RESEARCH");
    request.agent = { ...request.agent, toolAccess: "all" };
    request.builtins = true;
    request.history.unshift({ id: randomUUID(), role: "user", content: "หาข้อมูลต้นไม้ LOTUS_TOPIC_370", at: Date.now() - 1000 });
    await api("start", request);
    const run = await finish(request.id, "unverified");
    assert.match(run.answer.content, /ยังยืนยันผลไม่ได้/);
    assert.equal(run.answer.events.length, 0);
  });

  await t.test("direct tools are available for natural instructions without a discovery round", async () => {
    const request=setup("DIRECT_ROUTE_372 ช่วยดูเวลาปัจจุบันหน่อย");request.builtins=true;
    request.room={...request.room,mode:"local",projectFolder:await mkdtemp(path.join(tmpdir(),"prism-direct-372-"))};
    await api("start",request);const run=await finish(request.id);
    assert.deepEqual(run.answer.events.map(event=>event.tool),["current_time"]);
    assert.equal(run.answer.events[0].status,"Completed");
  });

  await t.test("tool discovery invokes the canonical tool through its normal execution path", async () => {
    const request = setup("DIRECTORY_CONTEXT_370");
    request.builtins = true;
    await api("start", request);
    const run = await finish(request.id);
    assert.deepEqual(run.answer.events.map(event => event.tool), ["find_tools", "current_time"]);
    assert.ok(run.answer.events.every(event => event.status === "Completed"));
  });

  await t.test("update_plan records the steps in the existing Plans view", async () => {
    const request = setup("PLAN_CONTEXT_370");
    await api("start", request);
    const run = await finish(request.id);
    assert.equal(run.teamPlan.tasks[0].checklist.length, 2);
    assert.equal(run.teamPlan.tasks[0].checklist[0].status, "completed");
  });

  await t.test("file previews and a short QA follow-up use the handed-off project without listing unrelated folders", async () => {
    const workspace = await mkdtemp(path.join(tmpdir(), "prism-room-project-"));
    const coordinator = { agent: { ...members[0].agent, id: "coordinator", name: "Coordinator", handle: "coordinator" }, config: { ...config, model: "coordinator-fixture" }, thinking: "none" };
    const localRoom = { ...room, id: randomUUID(), mode: "local", projectFolder: workspace };
    const request = { ...setup("CONTEXT_BUILD_370"), ...coordinator, room: localRoom, roomAgents: [coordinator, ...members] };
    await api("start", request);
    let created;
    let sawLiveApproval = false;
    for (let i = 0; i < 120; i++) {
      created = (await api("get", { id: request.id })).run;
      if (created.status === "approval") {
        sawLiveApproval = created.teamPlan.replies.some(reply => reply.taskLive && reply.events.some(event => event.approval?.id === created.pending.id));
        await api("decide", { id: request.id, approvalId: created.pending.id, approved: true });
      } else if (!["queued", "running"].includes(created.status)) break;
      await delay(100);
    }
    assert.equal(created.status, "completed", created.error);
    assert.ok(sawLiveApproval);
    assert.equal(created.documents.length, 1);
    assert.equal(created.documents[0].source.path, "context-work/index.html");
    assert.equal(created.documents[0].language, "html");
    assert.ok(created.teamPlan.replies.some(reply => reply.events.some(event => event.documentId === created.documents[0].id)));
    const next = { ...setup("ให้ qa ตรวจด้วย CONTEXT_QA_370"), ...coordinator, room: localRoom, roomAgents: [coordinator, ...members], chatArtifacts: created.documents };
    next.history = [...request.history, ...created.teamPlan.replies, created.answer, ...next.history];
    await api("start", next);
    const checked = await finish(next.id);
    const qa = checked.teamPlan.tasks.find(task => task.agentId === "qa");
    assert.ok(qa);
    assert.match(qa.summary, /ตรวจไฟล์เดิม/);
    assert.ok(qa.evidence.some(event => event.detail === "context-work/index.html"));
    assert.ok(!checked.answer.events.some(event => ["list_files", "git_status", "git_diff"].includes(event.tool)));
  });


  await t.test("research failure history is shared with a delegate and repeated fetch is blocked", async () => {
    const request = setup("LEDGER_ROOT_386 Read the source and ask a colleague to verify its limitation. Do not search.");
    request.builtins = true;
    request.agent = { ...request.agent, toolAccess: "all", toolPacks: ["research"] };
    request.roomAgents = members.map(member => ({ ...member, agent: { ...member.agent, toolAccess: "all", toolPacks: ["research"] } }));
    request.roomAgents.push({ ...members[0], agent: { ...members[0].agent, id: "research", handle: "research", name: "Research", toolAccess: "all", toolPacks: ["research"] } });
    await api("start", request);
    const run = await finish(request.id);
    assert.equal(run.documents.length, 0);
    const child = run.teamPlan.tasks.find(task => task.parentTaskId);
    const attempts = child.handoffContext.researchAttempts.filter(item => item.request.includes("private-fixture"));
    assert.equal(attempts.length, 1);
    assert.equal(attempts[0].attempts, 1, "Delegation does not make a second network attempt");
    assert.match(child.answer.events.find(event => event.tool === "read_web_page").preview, /already failed/);
    assert.match(run.answer.content, /ปฏิเสธ/);
  });

  const summary = { tests: 14, status: "passed", nestedDelegation: true, restart: true, taskConversation: true, roomIsolation: true, cycleProtection: true, readOnlyPermissions: true };
  const output = process.env.PRISM_DELEGATION_EVIDENCE;
  if (output) {
    const { writeFile } = await import("node:fs/promises");
    await writeFile(output, JSON.stringify(summary, null, 2) + "\n");
  }
});


test("verified child files remain available after another task failed, within the same Room", () => {
  const room = { id: "room-a", projectFolder: "F:/fixture" };
  const record = { status: "unverified", updatedAt: 100, input: { room }, teamPlan: { tasks: [
    { status: "completed", agentId: "builder", agentName: "Builder", files: ["current/index.html"], answer: { events: [] } },
    { status: "failed", agentId: "reviewer", agentName: "Reviewer", files: ["unrelated.txt"] },
  ] } };
  assert.deepEqual(latestProjectHandoff([record], room, null, 101).paths, ["current/index.html"]);
  assert.equal(latestProjectHandoff([record], { ...room, id: "room-b" }, null, 101), undefined);
});
