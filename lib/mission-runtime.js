import { verificationRequest } from "./verification-outcome.mjs";
import { missionHistory, recordMissionReply } from "./mission-dialogue.mjs";
import { localProjectAction } from "./local-project";
import { baselineCsv, buildCsvReport, fingerprint, verifyCsvReport } from "./mission-csv.mjs";

export const hasMissionTokenBudget = mission => Number.isFinite(mission?.tokenBudget);
export const missionTokens = run => run.usage.reduce((sum, row) => sum + (row.totalTokens || (row.promptTokens || 0) + (row.completionTokens || 0)), 0);

export function missionOutcome(status, message) {
  return Object.assign(new Error(message), { missionStatus: status });
}

async function inProject(folder, access, signal, execute) {
  const { grant } = await localProjectAction({ operation: "open", folder, expectedRoot: folder, access }, signal);
  try {
    return await execute((operation, tool, args, extra) =>
      localProjectAction({ operation, grant, tool, args, ...extra }, signal));
  } finally {
    await localProjectAction({ operation: "close", grant }, signal).catch(() => {});
  }
}

export async function readMissionFiles(folder, paths, signal, maxChars = 5000) {
  return inProject(folder, "read", signal, async call => {
    const results = [];
    for (const path of paths) {
      const { content } = await call("read", "publish_artifact", { path });
      results.push({ path, content: content.slice(0, maxChars) });
    }
    return results;
  });
}

async function readProject(folder, file, signal) {
  const artifact = await inProject(folder, "read", signal, call => call("read", "publish_artifact", { path: file }));
  return artifact.content;
}

async function deliverReport(run, evidence, save, signal) {
  const { mission } = run;
  const folder = run.input.room.projectFolder;
  const output = "prism-delivery-" + run.id;
  const files = [
    { path: "report.html", content: mission.report },
    { path: "verification.json", content: JSON.stringify(evidence, null, 2) + "\n" },
  ];
  if (!mission.deliveryStarted) {
    await inProject(folder, "write", signal, async call => {
      const args = { path: output, files: files.map(({ path, content }) => ({ name: path, content })) };
      const prepared = await call("prepare", "create_project_files", args, { checkpoint: true });
      mission.deliveryStarted = true;
      save();
      await call("apply", "create_project_files", args, { ticket: prepared.ticket });
    });
  }
  const artifacts = [];
  for (const file of files) {
    const path = output + "/" + file.path;
    let text;
    try { text = await readProject(folder, path, signal); }
    catch { throw missionOutcome("review", "The delivery was interrupted. Inspect the output folder for partial files: " + output); }
    if (fingerprint(text) !== fingerprint(file.content)) throw missionOutcome("review", "The output changed after verification: " + path);
    artifacts.push({ path, title: file.path, content: text, sha256: fingerprint(text), language: file.path.endsWith(".html") ? "html" : "code" });
  }
  return artifacts;
}

export async function executeMission(run, { save, signal, executeAgent, addDocument }) {
  const { mission } = run;
  mission.replies ??= missionHistory(run);
  const source = () => readProject(run.input.room.projectFolder, mission.csvPath, signal).catch(error => {
    signal.throwIfAborted();
    throw missionOutcome("needs_input", "Cannot read " + mission.csvPath + ". " + error.message);
  });
  const assertBudget = () => {
    signal.throwIfAborted();
    if (hasMissionTokenBudget(mission) && missionTokens(run) >= mission.tokenBudget) {
      throw missionOutcome("unverified", "The token budget was reached. Completed work and test results are saved.");
    }
  };

  for (const task of mission.tasks) {
    if (["running", "waiting"].includes(task.status)) { task.status = "pending"; task.resumeAttempt = true; }
  }
  save();

  async function csvTask(task) {
    if (task.id === "build") {
      mission.report = buildCsvReport(await source(), mission.column, mission.csvPath);
      return { summary: "Prepared an HTML report and chart from " + mission.csvPath + "." };
    }
    if (task.id === "baseline") {
      mission.baseline = baselineCsv(await source(), mission.column);
      return { summary: mission.baseline.rows + " source rows. Expected total: " + mission.baseline.total + "." };
    }
    if (task.id === "verify") {
      const verification = verifyCsvReport(await source(), mission.column, mission.report, mission.baseline);
      mission.verification = verification;
      return { passed: verification.passed, summary: verification.passed ? "Source, total, and all report rows match." : verification.mismatches.join(" ") };
    }
    if (fingerprint(await source()) !== mission.verification.sourceSha256) throw missionOutcome("needs_input", "The CSV changed after QA. Run the verification again from the new source.");
    const artifacts = await deliverReport(run, mission.verification, save, signal);
    mission.delivery = artifacts.map(({ content, ...artifact }) => ({ ...artifact, documentId: addDocument(artifact, content) }));
    return { summary: "Published " + mission.delivery.length + " verified files." };
  }

  function ancestorsOf(task) {
    const ancestors = new Set(task.dependsOn);
    for (let previous = -1; previous !== ancestors.size;) {
      previous = ancestors.size;
      for (const node of mission.tasks) if (ancestors.has(node.id)) for (const id of node.dependsOn) ancestors.add(id);
    }
    return ancestors;
  }

  function repairTargets(task) {
    if (!["qa", "reviewer"].includes(task.role) || mission.repairs >= mission.maxRepairs) return [];
    if (mission.kind === "csv") return ["build", "baseline"];
    const dependencies = ancestorsOf(task);
    return mission.tasks.filter(node => node.role === "builder" && dependencies.has(node.id)).map(node => node.id);
  }

  function retryFor(task) {
    const targets = repairTargets(task);
    if (!targets.length) return false;
    const affected = new Set([...targets, task.id]);
    const reply = mission.replies.findLast(item => item.missionReply.taskId === task.id);
    const requests = mission.repairRequests ??= {};
    for (const id of targets) requests[id] = { replyId: reply?.id, from: task.agentName || task.role, content: task.summary };
    for (let size = -1; size !== affected.size;) {
      size = affected.size;
      for (const node of mission.tasks) if (node.dependsOn.some(id => affected.has(id))) affected.add(node.id);
    }
    mission.repairs++;
    mission.lastCorrection = task.summary;
    for (const node of mission.tasks) if (affected.has(node.id)) {
      node.status = "pending";
      delete node.summary;
      delete node.answer;
      delete node.verified;
      delete node.evidence;
      delete node.finishedAt;
    }
    save();
    return true;
  }

  while (mission.tasks.some(task => !task.parentTaskId && task.status === "pending")) {
    assertBudget();
    const ready = mission.tasks.filter(task => !task.parentTaskId && task.status === "pending" && task.dependsOn.every(id => mission.tasks.find(node => node.id === id).status === "completed"));
    if (!ready.length) throw missionOutcome("unverified", "A required task did not pass. Inspect the mission graph.");
    const writers = ready.filter(task => task.role === "builder");
    const inspectors = ready.filter(task => task.role === "reviewer");
    const batch = mission.kind === "csv" ? ready : writers.length ? writers.slice(0, 1) : inspectors.length ? inspectors.slice(0, 2) : ready.slice(0, 1);
    const outcomes = await Promise.allSettled(batch.map(async task => {
      task.status = "running";
      if (!task.resumeAttempt) task.attempts++;
      delete task.resumeAttempt;
      task.startedAt = Date.now();
      run.phase = task.title;
      save();
      let replyStatus;
      try {
        const ancestors = ancestorsOf(task);
        const dependencies = mission.tasks.filter(node => ancestors.has(node.id));
        const recentWorkflowSteps = ["plan", "workflow"].includes(mission.kind) ? dependencies.slice(-3) : [];
        const inputs = dependencies.map(node => ({ id: node.id, title: node.title, role: node.role, files: node.files, attempts: node.attempts,
          ...(task.dependsOn.includes(node.id) || recentWorkflowSteps.includes(node)
            ? { response: (node.summary || (node.answer?.events || []).flatMap(event => run.documents.filter(doc => doc.id === event.documentId).map(doc => doc.content)).join("\n\n"))?.slice(0, ["plan", "workflow"].includes(mission.kind) ? 8000 : 4000), handoff: node.summary?.slice(-1500) }
            : {}) }));
        const result = mission.kind === "csv" ? await csvTask(task) : await executeAgent(task, inputs);
        task.summary = result.summary;
        if (result.files) task.files = [...new Set([...(task.files || []), ...result.files])];
        task.status = result.passed === false ? "failed" : "completed";
        replyStatus = result.passed === false ? "changes_requested" : "completed";
      } catch (error) {
        task.status = signal.aborted ? "pending" : "failed";
        if (signal.aborted) task.resumeAttempt = true;
        task.summary = error.message;
        if (!signal.aborted) replyStatus = "blocked";
        throw error;
      } finally {
        task.finishedAt = Date.now();
        if (replyStatus) recordMissionReply(run, task, replyStatus, replyStatus === "changes_requested" ? repairTargets(task) : undefined);
        save();
      }
    }));
    signal.throwIfAborted();
    const failure = outcomes.find(result => result.status === "rejected");
    if (failure) throw failure.reason;
    for (const failed of batch) if (failed.status === "failed" && !retryFor(failed)) throw missionOutcome("unverified", failed.summary);
  }

  if (mission.kind !== "csv") {
    const qa = mission.tasks.filter(task => task.role === "qa");
    const verificationRequired = mission.kind === "general" || (run.input.room.mode === "local" && qa.some(task => verificationRequest(task.prompt)));
    if (verificationRequired) {
      if (!qa.some(task => task.verified)) throw missionOutcome("unverified", "A passing executable project check is required to verify delivery.");
      const latestWrite = Math.max(0, ...mission.tasks.filter(task => task.role === "builder" && (mission.kind === "general" || task.files?.length)).map(task => task.finishedAt || 0));
      if (!qa.some(task => task.verified && task.startedAt >= latestWrite)) throw missionOutcome("unverified", "QA must run after the last build step.");
    }
    const files = [...new Set(mission.tasks.flatMap(task => task.files || []))].slice(0, 15);
    mission.delivery = [];
    for (const path of files) {
      const content = await readProject(run.input.room.projectFolder, path, signal).catch(() => null);
      if (content === null) throw missionOutcome("unverified", "A changed file could not be read for delivery: " + path);
      const artifact = { path, title: path, language: /\.html?$/i.test(path) ? "html" : "code", sha256: fingerprint(content) };
      mission.delivery.push({ ...artifact, documentId: addDocument(artifact, content) });
    }
  }
  mission.completedAt = Date.now();
  save();
}

