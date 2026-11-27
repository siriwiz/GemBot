import { verificationRequest } from "./verification-outcome.mjs";

export function workflowTasks(workflow, runners, mode) {
  return workflow.steps.map((step, index) => {
    const { agent, config } = runners[index];
    const check = mode === "local" && verificationRequest(step.prompt);
    const handle = (agent.handle || agent.id).toLowerCase();
    const role = check && handle === "qa" ? "qa" : ["reviewer", "qa"].includes(handle) ? "reviewer" : "builder";
    return { id: "step-" + (index + 1), title: step.title, prompt: step.prompt, agentId: agent.id, agentName: agent.name,
      model: config.model || config.provider, role, dependsOn: index ? ["step-" + index] : [], status: "pending", attempts: 0 };
  });
}

const idPattern = /^([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}):([a-z][a-z0-9_-]{0,31})$/i;

export function taskReference(runId, taskId) {
  return runId + ":" + taskId;
}

export function parseTaskReference(input) {
  const match = typeof input === "string" && idPattern.exec(input.trim());
  return match ? { runId: match[1].toLowerCase(), taskId: match[2] } : null;
}

export function taskRecord(run, task, tasks = run.mission?.tasks || []) {
  return {
    id: taskReference(run.id, task.id), key: task.id, runId: run.id, title: task.title, agent: task.agentName, model: task.model,
    status: task.status, attempts: task.attempts, startedAt: task.startedAt, finishedAt: task.finishedAt,
    dependencies: (task.dependsOn || []).map(key => {
      const parent = tasks.find(item => item.id === key);
      return { id: taskReference(run.id, key), title: parent?.title || key, status: parent?.status };
    }),
    summary: task.summary, files: task.files || [], evidence: task.evidence || [], prompt: task.prompt,
    agentId: task.agentId, parentTaskId: task.parentTaskId ? taskReference(run.id, task.parentTaskId) : undefined,
    threadId: task.threadId || taskReference(run.id, task.id),
    conversation: (run.mission || run.teamPlan)?.replies?.filter(reply => reply.missionReply.taskId === task.id) || [],
  };
}

