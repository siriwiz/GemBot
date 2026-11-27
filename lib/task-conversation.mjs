import { taskReference } from "./task-run.mjs";

export function taskConversation(run, task, records) {
  const threadId = task.threadId || taskReference(run.id, task.id);
  const messages = [];
  const related = records.filter(record => record.input.room.id === run.input.room.id);
  for (const record of related) {
    const plan = record.mission || record.teamPlan;
    if (!plan) continue;
    for (const item of plan.tasks) {
      if ((item.threadId || taskReference(record.id, item.id)) !== threadId) continue;
      const sender = item.parentTaskId && plan.tasks.find(parent => parent.id === item.parentTaskId);
      messages.push({ id: record.id + ":" + item.id + ":request", role: sender ? "assistant" : "user", agentId: sender?.agentId, agentName: sender?.agentName,
        content: item.prompt, at: item.at || record.startedAt });
      const replies = (plan.replies || []).filter(reply => reply.missionReply.taskId === item.id);
      messages.push(...replies);
      if (!replies.length && item.answer?.content) messages.push({ ...item.answer, id: record.id + ":" + item.id + ":answer", at: item.finishedAt || record.updatedAt });
    }
  }
  return { threadId, messages: [...new Map(messages.map(message => [message.id, message])).values()].sort((a, b) => a.at - b.at) };
}
