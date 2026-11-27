export function taskCategory(status) {
  return status === "running" ? "running" : status === "completed" ? "completed" : "waiting";
}

export function conversationRuns(chat, runs = []) {
  const recorded = (chat.messages || []).flatMap(message => message.missionRun ? [{ ...message.missionRun, chatId: chat.id }] : []);
  const byId = new Map();
  for (const run of [...recorded, ...runs.filter(run => run.chatId === chat.id)]) {
    const previous = byId.get(run.id);
    if (!previous || (run.revision || 0) > (previous.revision || 0) ||
      (run.revision || 0) === (previous.revision || 0) && (run.updatedAt || 0) >= (previous.updatedAt || 0)) byId.set(run.id, run);
  }
  return [...byId.values()].sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0));
}

export function conversationTaskRows(runs) {
  return runs.flatMap(run => {
    const plan = run.teamPlan?.tasks?.length ? run.teamPlan : run.mission;
    const tasks = plan?.tasks || plan?.steps;
    const common = { runId: run.id, phase: run.phase, runStatus: run.status };
    return tasks?.length ? tasks.map(task => ({ ...common, id: run.id + ":" + task.id, taskId: task.id,
      title: task.title || task.name || "Task", agentId: task.agentId || run.agentId, agentName: task.agentName || run.agent,
      status: task.status || "pending", startedAt: task.startedAt || task.at || run.startedAt,
      finishedAt: task.finishedAt || (!["queued", "running", "approval"].includes(run.status) ? run.updatedAt : undefined),
    })) : [{ ...common, id: run.id, title: run.missionTitle || run.lastUser?.content?.split("\n")[0] || run.roomTitle || "Conversation work",
      agentId: run.agentId, agentName: run.agent, status: run.status || "pending", startedAt: run.startedAt,
      finishedAt: !["queued", "running", "approval"].includes(run.status) ? run.updatedAt : undefined }];
  });
}

export function taskElapsed(row, now) {
  if (!Number.isFinite(row.startedAt)) return "";
  const end = row.finishedAt || (["running", "pending", "queued", "waiting", "approval"].includes(row.status) ? now : undefined);
  if (!Number.isFinite(end)) return "";
  const seconds = Math.max(0, Math.floor((end - row.startedAt) / 1000));
  if (seconds < 60) return seconds + "s";
  if (seconds < 3600) return Math.floor(seconds / 60) + "m " + seconds % 60 + "s";
  return Math.floor(seconds / 3600) + "h " + Math.floor(seconds % 3600 / 60) + "m";
}
