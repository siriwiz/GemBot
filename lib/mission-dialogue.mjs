import { activityLabels } from "./activity-labels.mjs";
import { runInProgress, settleTaskMessage, taskStopState } from "./run-message-state.mjs";
import { agentHandle } from "./agent-identity.mjs";
const defaultActors = {
  builder: { id: "builder", name: "Code Studio", icon: "code", color: "blue" },
  reviewer: { id: "reviewer", name: "Reviewer", icon: "check", color: "mint" },
  qa: { id: "qa", name: "QA", icon: "check", color: "blue" },
};

const clean = value => typeof value === "string" ? value.trim().slice(0, 4000) : "";
const planOf = run => run.mission || run.teamPlan;
const replyId = (run, task) => "mission:" + run.id + ":reply:" + task.id + ":" + task.attempts;
export function missionMember(run, task) {
  if (task.agentId) return [...(run.input.roomAgents || []), ...(run.input.collaborators || run.input.runners || []), ...Object.values(run.input.team || {}), ...(run.input.responders || []), run.input].find(member => member?.agent?.id === task.agentId);
  return run.input.team?.[task.role];
}
const actor = (run, task) => missionMember(run, task)?.agent || defaultActors[task.role];

export function missionReply(run, task, { at, result = "completed", replyTo, feedback } = {}) {
  const member = actor(run, task);
  const plan = planOf(run);
  const assigned = task.parentTaskId ? plan.tasks.filter(next => next.id === task.parentTaskId) : plan.tasks.filter(next => next.dependsOn.includes(task.id));
  const recipients = (feedback ? plan.tasks.filter(next => feedback.includes(next.id)) : assigned)
    .map(next => actor(run, next)).filter((member, index, members) => members.findIndex(item => item.id === member.id) === index);
  const authored = typeof task.summary === "string" ? task.summary.trim() : "";
  if (!authored && !task.answer?.events?.some(event => event.documentId || event.fileChanges?.length)) return null;
  const files = Array.isArray(task.files) ? task.files.slice(0, 10) : [];
  const checks = (task.evidence || []).filter(event => Number.isInteger(event.exitCode)).slice(-3)
    .map(({ name, tool, detail, exitCode, status, agent }) => ({ name, tool, detail, exitCode, status, agent }));
  return {
    id: replyId(run, task), at: at || task.finishedAt || run.startedAt, role: "assistant", content: authored,
    agentId: member.id, agentName: member.name, agentIcon: member.icon, agentColor: member.color,
    thought: task.answer?.thought, thoughtMs: task.answer?.thoughtMs, thoughtSegments: task.answer?.thoughtSegments,
    events: task.answer?.events || [], memoryReferences: task.answer?.memoryReferences || [], memorySaved: task.answer?.memorySaved || [], metrics: task.answer?.metrics, contextSnapshot:task.answer?.contextSnapshot, contextTokens:task.answer?.contextTokens, contextEstimate:task.answer?.contextEstimate,
    taskThreadId: task.threadId || run.id + ":" + task.id,
    missionReply: {
      runId: run.id, taskId: task.id, title: task.title, attempt: task.attempts, result, files, checks,
      recipients: recipients.map(member => ({ id: member.id, name: member.name, handle: agentHandle(member) })),
      replyTo: replyTo ? { id: replyTo.id, agent: replyTo.agentName, agentId: replyTo.agentId, handle: agentHandle(actor(run, plan.tasks.find(task => task.id === replyTo.missionReply.taskId) || {}) || { name: replyTo.agentName || "agent" }), title: replyTo.missionReply.title } : undefined,
    },
  };
}

export function missionHistory(run) {
  if (Array.isArray(planOf(run).replies)) return planOf(run).replies;
  const replies = [];
  for (const task of planOf(run).tasks.filter(task => task.status === "completed").sort((a, b) => (a.finishedAt || 0) - (b.finishedAt || 0))) {
    const replyTo = replies.findLast(reply => task.dependsOn.includes(reply.missionReply.taskId));
    const reply = missionReply(run, task, { replyTo });
    if (reply) replies.push(reply);
  }
  return replies;
}

export function recordMissionReply(run, task, result, feedback) {
  const replies = planOf(run).replies ??= missionHistory(run);
  const requests = planOf(run).repairRequests || {};
  const source = Object.hasOwn(requests, task.id) ? requests[task.id].replyId : undefined;
  const replyTo = replies.find(reply => reply.id === source) || replies.findLast(reply => task.dependsOn.includes(reply.missionReply.taskId) || reply.missionReply.taskId === task.parentTaskId);
  const reply = missionReply(run, task, { result, replyTo, feedback });
  if (reply && !replies.some(item => item.id === reply.id)) replies.push(reply);
  return reply?.id;
}

export function reviewReply(content) {
  const text = typeof content === "string" ? content.trim() : "";
  try {
    const result = JSON.parse(text.replace(/^\x60{3}(?:json)?\s*|\s*\x60{3}$/gi, ""));
    const summary = typeof result.summary === "string" ? result.summary.trim() : "";
    if (summary && ["accepted", "changes_requested"].includes(result.decision)) {
      return { summary, passed: result.decision === "accepted" };
    }
  } catch { /* A plain review is displayed in the Room. */ }
  return { summary: text, passed: true };
}


export function missionDisplayHistory(run) {
  const plan = planOf(run);
  const saved = missionHistory(run);
  const activeRun = run.status === undefined || runInProgress(run);
  const present = new Set(saved.map(reply=>reply.id));
  const live = plan.tasks.filter(task => (run.mission || task.parentTaskId) && !present.has(replyId(run,task)) &&
    (["running", "waiting"].includes(task.status) || !activeRun && task.startedAt && !["completed", "skipped"].includes(task.status))).map(task => {
    const member = actor(run, task);
    const message = {
      id: replyId(run, task), at: task.startedAt || run.startedAt, role: "assistant",
      agentId: member.id, agentName: member.name, agentIcon: member.icon, agentColor: member.color,
      content: task.answer?.content || "", thought: task.answer?.thought, thoughtMs: task.answer?.thoughtMs, thoughtSegments: task.answer?.thoughtSegments,
      events: task.answer?.events?.length ? task.answer.events : [{ name: task.status === "waiting" ? activityLabels.task_waiting : activityLabels.task_working, status: "Running", detail: task.title, preview: task.prompt }],
      memoryReferences: task.answer?.memoryReferences || [], contextSnapshot:task.answer?.contextSnapshot, contextTokens:task.answer?.contextTokens, contextEstimate:task.answer?.contextEstimate, taskLive: true,
      missionReply: { runId: run.id, taskId: task.id, title: task.title, attempt: task.attempts, result: "running", recipients: [], files: task.files || [] },
    };
    return activeRun && ["running", "waiting"].includes(task.status) ? message : settleTaskMessage(message,taskStopState(run,task));
  });
  return [...new Map([...saved, ...live].map(reply => [reply.id, reply])).values()];
}
