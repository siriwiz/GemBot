import { randomUUID } from "node:crypto";
import { executeProjectCommand } from "./local-terminal.js";

const jobs = new Map();

function getJob(root, id) {
  const job = jobs.get(id);
  if (!job || job.root !== root) throw new Error("That job is unavailable in this project.");
  return job;
}

export function startProjectJob(root, command) {
  for (const [id, job] of jobs) if (job.finishedAt && Date.now() - job.finishedAt > 3600000) jobs.delete(id);
  if (jobs.size >= 64) {
    const oldest = [...jobs.values()].find(job => job.finishedAt);
    if (oldest) jobs.delete(oldest.id);
  }
  if (jobs.size >= 64 || [...jobs.values()].filter(job => !job.finishedAt && job.root === root).length >= 4) throw new Error("Stop or finish an existing project job.");
  const job = { id: randomUUID(), root, command, startedAt: Date.now(), status: "Running", output: "", controller: new AbortController() };
  const response = executeProjectCommand(root, command, job.controller.signal, () => {});
  jobs.set(job.id, job);
  void (async () => {
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = "";
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += value;
        const lines = buffer.split("\n");
        buffer = lines.pop();
        for (const line of lines) {
          const event = JSON.parse(line);
          if (event.type === "stdout" || event.type === "stderr" || event.type === "error") job.output = (job.output + (event.text || event.error || "")).slice(-24000);
          if (event.type === "exit") job.exitCode = event.code;
        }
      }
      job.status = job.controller.signal.aborted ? "Stopped" : job.exitCode === 0 ? "Completed" : "Failed";
    } catch (error) { job.status = "Failed"; job.output += "\n" + error.message; }
    finally { job.finishedAt = Date.now(); reader.releaseLock(); }
  })();
  return { id: job.id, status: job.status };
}

function summary(job) {
  return { id: job.id, command: job.command, status: job.status, startedAt: job.startedAt, finishedAt: job.finishedAt, exitCode: job.exitCode };
}

export function projectJobs(root, id, stop = false) {
  if (!id) return { jobs: [...jobs.values()].filter(job => job.root === root).reverse().map(summary) };
  const job = getJob(root, id);
  if (stop && !job.finishedAt) { job.status = "Stopping"; job.controller.abort(); }
  return { ...summary(job), output: job.output };
}

