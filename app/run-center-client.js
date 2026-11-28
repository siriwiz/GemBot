import { useCallback, useEffect, useRef, useState } from "react";
import { replaceItem } from "../lib/studio-data";
import { readStream } from "../lib/pipeline";
import { learnFromReply, rememberLearned } from "../lib/memory-learning.mjs";

import { runInProgress, reconcileTaskMessages, mergeTaskReply, taskMessageStateVersion } from "../lib/run-message-state.mjs";
export { runInProgress };

function merge(items, incoming, limit) {
  if (!incoming?.length) return items;
  const seen = new Set(items.map(item => item.id));
  const additions = incoming.filter(item => !seen.has(item.id)).reverse();
  return additions.length ? [...additions, ...items].slice(0, limit) : items;
}

function applyRunLearning(workspace, run) {
  if (workspace.memoryLearning === false) return workspace;
  let next = workspace;
  for (const learned of (run.learnedResults?.length ? run.learnedResults : [run.learned]).filter(Boolean)) {
    const learner = learned.agent || { id: run.agentId, name: run.agent, prompt: run.agentPrompt || "" };
    const answerId = learned.answerId || (run.answers || [run.answer]).find(answer => answer?.agentId === learner.id)?.id;
    if (learned.source?.messageId) next = learnFromReply(next, learned, learner, run.room, learned.source, answerId);
  }
  return next;
}

function mergeRun(workspace, run, force = false) {
  if (!run.room?.id) return workspace;
  const saved = workspace.runSync?.find(item => item.id === run.id);
  if (saved?.revision > run.revision) return workspace;
  if (!force && saved?.taskStateVersion === taskMessageStateVersion && saved.revision >= run.revision && saved.status === run.status && !runInProgress(run) && (!run.mission || saved.missionDialogue)) return workspace;
  const runSync = [{ id: run.id, revision: run.revision, status: run.status, missionDialogue: Boolean(run.mission), taskStateVersion: taskMessageStateVersion }, ...(workspace.runSync || []).filter(item => item.id !== run.id)].slice(0, 240);
  if (run.mission) {
    const chat = workspace.chats.find(item => item.id === run.chatId);
    const next = { ...workspace, runSync, documents: merge(workspace.documents, run.documents, 500), usage: merge(workspace.usage, run.usage, 50000), memories: merge(workspace.memories, run.memories, 2000), workflows: merge(workspace.workflows, run.workflows, 500) };
    if (!chat) return applyRunLearning(next, run);
    const messageId = "mission:" + run.id;
    const { id, status, phase, error, startedAt, updatedAt, agent, pending, uncertain, mission, usage } = run;
    const totalTokens = (usage || []).reduce((sum, row) => sum + (row.totalTokens || (row.promptTokens || 0) + (row.completionTokens || 0)), 0);
    const { replies = [], ...missionView } = mission;
    const delivery = mission.delivery || [];
    const content = ["Mission · " + status, ...delivery.map(file => file.path), error].filter(Boolean).join("\n");
    const card = {
      id: messageId, role: "assistant", agentName: "Prism", agentIcon: "spark", agentColor: "blue", at: replies.at(-1)?.at || startedAt, content,
      events: delivery.map(file => ({ documentId: file.documentId })),
      missionRun: { id, status, phase, error, startedAt, updatedAt, agent, pending, uncertain, mission: missionView, usage: [{ totalTokens }] },
    };
    const index = chat.messages.findIndex(message => message.id === messageId);
    const present = new Set(chat.messages.map(message => message.id));
    const additions = replies.filter(reply => !present.has(reply.id));
    if (!present.has(messageId + ":goal")) additions.unshift({ id: messageId + ":goal", role: "user", content: mission.goal, at: startedAt });
    const replyMap = new Map(replies.map(reply => [reply.id, reply]));
    const currentMessages = reconcileTaskMessages(chat.messages.map(message => replyMap.has(message.id) ? mergeTaskReply(message, replyMap.get(message.id)) : message), run);
    const messages = index >= 0 && !additions.length && chat.messages[index].at === card.at ? currentMessages.with(index, card) :
      [...currentMessages.filter(message => message.id !== messageId), ...additions, card].sort((a, b) => (a.at || 0) - (b.at || 0));
    return applyRunLearning({ ...next, chats: replaceItem(workspace.chats, { ...chat, messages }) }, run);
  }
  if (run.workflow) {
    const latest = workspace.workflows.find(item => item.id === run.workflow.id);
    const workflows = latest && latest.updatedAt > run.workflow.updatedAt ? workspace.workflows : replaceItem(workspace.workflows, run.workflow);
    return { ...workspace, runSync, workflows, usage: merge(workspace.usage, run.usage, 50000) };
  }
  const chat = workspace.chats.find(item => item.id === run.chatId);
  let messages = chat?.messages || [];
  const taskReplies = run.teamPlan?.replies || [];
  if (taskReplies.length) {
    const messageIds = new Set(messages.map(message => message.id));
    const replyMap = new Map(taskReplies.map(message => [message.id, message]));
    messages = [...messages.map(message => replyMap.has(message.id) ? mergeTaskReply(message, replyMap.get(message.id)) : message), ...taskReplies.filter(message => !messageIds.has(message.id))];
  }
  if (run.lastUser && !messages.some(item => run.lastUser.id ? item.id === run.lastUser.id : item.role === "user" && item.content === run.lastUser.content)) messages = [...messages, run.lastUser];
  for (const answer of (run.answers?.length ? run.answers : [run.answer]).filter(Boolean)) {
    const index = messages.findIndex(item => item.id === answer.id);
    if (index < 0) messages = [...messages, answer];
    else {
      const saved = new Map([...(messages[index].memorySaved || []), ...(answer.memorySaved || [])].map(note => [note.id, note]));
      messages = messages.with(index, saved.size ? { ...answer, memorySaved: [...saved.values()] } : answer);
    }
  }
  messages = reconcileTaskMessages(messages, run);
  if (run.teamPlan?.tasks?.some(task => task.parentTaskId)) messages = [...messages].sort((a, b) => (a.at || 0) - (b.at || 0));
  let next = {
    ...workspace, runSync,
    chats: replaceItem(workspace.chats, { ...(chat || run.room), messages }),
    usage: merge(workspace.usage, run.usage, 50000),
    documents: merge(workspace.documents, run.documents, 500),
    workflows: merge(workspace.workflows, run.workflows, 500),
    memories: merge(workspace.memories, run.memories, 2000),
  };
  next = applyRunLearning(next, run);
  if (workspace.memoryLearning !== false) {
    for (const denial of run.denials || []) {
      if (denial.agent ? denial.agent.memory === "off" : run.memoryAllowed === false) continue;
      const content = denial.reason ? "The user declined **" + denial.title + "**. Reason: " + denial.reason :
        "The user declined **" + denial.title + "**. Ask before retrying this action in this conversation.";
      next = rememberLearned(next, { allowProposal: Boolean(denial.reason), notes: [{ kind: "lesson", title: denial.title + " declined", content, tags: "approval" }] },
        denial.agent || { id: run.agentId, name: run.agent, prompt: run.agentPrompt || "" }, run.room, { chatId: run.chatId, messageId: denial.messageId });
    }
  }
  return next;
}

export function runCenterOwner() {
  if (typeof localStorage === "undefined") return null;
  const key = "prism.run-center.owner";
  const current = localStorage.getItem(key) || crypto.randomUUID();
  localStorage.setItem(key, current);
  return current;
}

export function useRunCenter({ api, loaded, chatId, setWorkspace, flash, recoverIds = [], onStreamEvent }) {
  const [runs, setRuns] = useState([]);
  const [detail, setDetail] = useState(null);
  const [available, setAvailable] = useState(true);
  const [approval, setApproval] = useState(null);
  const ownerRef = useRef(null);
  const recoveryIds = useRef(recoverIds);
  recoveryIds.current = recoverIds;
  const eventCallbackRef = useRef(onStreamEvent);
  eventCallbackRef.current = onStreamEvent;
  const synced = useRef(new Map());
  const seqByRun = useRef(new Map());
  const runningRequests = useRef(new Map());
  const pendingIngest = useRef(new Map());
  const rafRef = useRef(null);

  const ensureOwner = useCallback(() => {
    if (!ownerRef.current) ownerRef.current = runCenterOwner();
    return ownerRef.current;
  }, []);

  const request = useCallback(async (operation, fields = {}, signal) => {
    return api({ ...fields, action: "run_center", operation, owner: ensureOwner() }, signal);
  }, [api, ensureOwner]);

  const applyIngestBatch = useCallback((entries) => {
    if (!entries.length) return;
    setRuns(items => {
      let next = items;
      for (const { run } of entries) next = replaceItem(next, run);
      return next.sort((a, b) => b.startedAt - a.startedAt);
    });
    setDetail(current => {
      if (!current) return current;
      const match = entries.findLast(({ run }) => run.id === current.id);
      return match ? match.run : current;
    });
    const workspaceUpdates = entries.filter(({ run, force }) => {
      if (!run.room) return false;
      const previous = synced.current.get(run.id);
      if (!force && previous && (previous.revision > run.revision || (previous.revision === run.revision && previous.status === run.status && !runInProgress(run)))) {
        return false;
      }
      synced.current.set(run.id, { revision: run.revision, status: run.status });
      return true;
    });
    if (workspaceUpdates.length) {
      setWorkspace(workspace => {
        let next = workspace;
        for (const { run, force } of workspaceUpdates) next = mergeRun(next, run, force);
        return next;
      });
    }
  }, [setWorkspace]);

  const ingest = useCallback((run, force = false, immediate = false) => {
    if (!run) return;
    const previous = synced.current.get(run.id);
    if (previous?.revision > run.revision || (!force && previous?.revision === run.revision && previous.status === run.status)) return;
    const terminal = !runInProgress(run);
    if (immediate || force || terminal || typeof requestAnimationFrame === "undefined") {
      pendingIngest.current.delete(run.id);
      applyIngestBatch([{ run, force }]);
      return;
    }
    const existing = pendingIngest.current.get(run.id);
    pendingIngest.current.set(run.id, { run, force: Boolean(force || existing?.force) });
    if (rafRef.current === null) {
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        const batch = [...pendingIngest.current.values()];
        pendingIngest.current.clear();
        applyIngestBatch(batch);
      });
    }
  }, [applyIngestBatch]);

  useEffect(() => () => {
    if (rafRef.current !== null && typeof cancelAnimationFrame !== "undefined") cancelAnimationFrame(rafRef.current);
  }, []);

  const liveIds = runs.filter(run => run.chatId === chatId && runInProgress(run)).slice(0, 3).map(run => run.id).sort().join(",");
  useEffect(() => {
    if (!loaded || !liveIds) return;
    const controller = new AbortController();
    const ids = liveIds.split(",");
    const electronBridge = typeof window !== "undefined" && window.gembotBridge?.watchRun ? window.gembotBridge : null;

    for (const id of ids) {
      const handlePacket = (packet, markState) => {
        if (controller.signal.aborted) return;
        if (packet.type === "event" && packet.event) {
          if (Number.isInteger(packet.event.seq)) seqByRun.current.set(id, packet.event.seq);
          eventCallbackRef.current?.(packet.event);
          return;
        }
        if (packet.type === "run" && packet.run) {
          if (Number.isInteger(packet.seq)) seqByRun.current.set(id, packet.seq);
          ingest(packet.run);
          if (!runInProgress(packet.run)) markState.finished = true;
        }
      };

      if (electronBridge) {
        // Fast path: isolated Electron IPC Event Stream bridge (<2ms latency)
        void (async () => {
          while (!controller.signal.aborted) {
            const markState = { finished: false, failed: false };
            await new Promise(resolve => {
              const unsubscribe = electronBridge.watchRun({
                owner: ensureOwner(),
                runId: id,
                sinceSeq: seqByRun.current.get(id) || 0,
                onPacket: packet => handlePacket(packet, markState),
                onEnd: resolve,
                onError: () => { markState.failed = true; resolve(); },
              });
              controller.signal.addEventListener("abort", () => { unsubscribe(); resolve(); }, { once: true });
            });
            if (markState.finished || controller.signal.aborted) break;
            if (markState.failed && !controller.signal.aborted) await new Promise(resolve => setTimeout(resolve, 600));
          }
        })();
      } else {
        // Web fallback: NDJSON push stream with Append-Only delta events
        void (async () => {
          while (!controller.signal.aborted) {
            const markState = { finished: false, failed: false };
            try {
              const response = await request("watch", { id, sinceSeq: seqByRun.current.get(id) || 0, delta: true }, controller.signal);
              if (!response?.body) break;
              await readStream(response, packet => handlePacket(packet, markState));
            } catch {
              if (controller.signal.aborted) break;
              markState.failed = true;
            }
            if (markState.finished) break;
            if (markState.failed && !controller.signal.aborted) await new Promise(resolve => setTimeout(resolve, 900));
          }
        })();
      }
    }
    return () => controller.abort();
  }, [loaded, liveIds, request, ingest, ensureOwner]);

  useEffect(() => {
    if (!loaded) return;
    let stopped = false;
    let timer;
    const watchedSet = new Set(liveIds ? liveIds.split(",") : []);
    async function poll() {
      let nextPoll = watchedSet.size > 0 ? 3200 : 1200;
      try {
        const { runs: found, approval: policy } = await request("list");
        if (stopped) return;
        setAvailable(true);
        if (policy) setApproval(current => current?.mode === policy.mode && current?.configured === policy.configured && current?.updatedAt === policy.updatedAt ? current : policy);
        setRuns(current => {
          const byId = new Map(current.map(run => [run.id, run]));
          const next = found.map(run => {
            const previous = byId.get(run.id);
            if (previous?.revision > run.revision) return previous;
            if (previous && previous.revision === run.revision && previous.status === run.status) return previous;
            // List responses omit answers. Keep the current message associated until the watch snapshot arrives.
            if (previous?.answer && !run.answer && runInProgress(run) && previous.agentId === run.agentId) {
              return { ...run, answer: previous.answer };
            }
            return run;
          });
          return next.length === current.length && next.every((run, index) => run === current[index]) ? current : next;
        });
        const wanted = found.filter(run => {
          if (watchedSet.has(run.id) && runInProgress(run)) return false;
          const before = synced.current.get(run.id);
          return !before || before.revision !== run.revision || before.status !== run.status;
        }).slice(0, 8);
        const recovery = new Set(recoveryIds.current);
        const ids = [...new Set([...recovery, ...wanted.map(row => row.id)])].slice(0, 8);
        for (const id of ids) {
          const { run } = await request("get", { id });
          if (stopped) return;
          ingest(run, recovery.has(id));
        }
      } catch {
        if (!stopped) setAvailable(false);
        nextPoll = 4000;
      } finally { if (!stopped) timer = setTimeout(poll, nextPoll); }
    }
    void poll();
    return () => { stopped = true; clearTimeout(timer); };
  }, [loaded, request, chatId, ingest, liveIds]);

  async function act(operation, fields = {}) {
    const key = operation + ":" + (fields.id || "") + (fields.questionId ? ":" + fields.questionId : "");
    if (runningRequests.current.has(key)) return runningRequests.current.get(key);
    const work = (async () => {
      try {
        const value = await request(operation, fields);
        if (value.run) ingest(value.run, false, true);
        if (value.approval) setApproval(value.approval);
        for (const run of value.runs || []) ingest(run, false, true);
        return value;
      } catch (error) {
        flash(error.message);
        throw error;
      }
    })();
    runningRequests.current.set(key, work);
    try { return await work; }
    finally { runningRequests.current.delete(key); }
  }

  // Unlock chat composer immediately if the run has finished answering and is only doing background memory extraction.
  const active = runs.find(run => !run.workflowId && !run.missionId && run.chatId === chatId && runInProgress(run) && run.phase !== "learning");
  return { runs, active, detail, setDetail, act, request, available, approval, owner: ownerRef.current || (loaded ? runCenterOwner() : null) };
}
