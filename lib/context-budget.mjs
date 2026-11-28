import { safeTextSlice } from "./unicode-text.mjs";

// A conservative estimate for mixed prose, Thai and source code. Provider token counts remain authoritative.
export const estimatedTokens = value => Math.ceil(String(value || "").length / 2.5);

export function estimateMessageTokens({ images, ...message }) {
  return estimatedTokens(JSON.stringify(message)) + (images?.length || 0) * 512;
}

export function estimateRequestTokens(messages, tools = []) {
  let total = tools?.length ? estimatedTokens(JSON.stringify(tools)) : 0;
  for (const message of messages || []) total += estimateMessageTokens(message);
  return total;
}

const lengthOf = estimateMessageTokens;
const clip = (text, limit) => text.length <= limit ? text : safeTextSlice(text, 0, Math.floor(limit * 0.65)) + "\n[… excerpt …]\n" + safeTextSlice(text, -Math.floor(limit * 0.33));

export const CHECKPOINT_PREFIX = "Earlier conversation excerpts and recorded tool evidence. Session checkpoint:\n";

export function buildContext(history, render, budget = 20000, expanded = false) {
  const detailShare = expanded ? 0.92 : 0.72;
  let used = 0;
  const recent = [];
  let start = history.length;
  while (start > 0 && recent.length < (expanded ? 136 : 56)) {
    const source = history[start - 1];
    const message = render(source);
    const size = lengthOf(message);
    if (recent.length && used + size > budget * detailShare) break;
    if (!recent.length && size > budget * detailShare) message.content = clip(message.content, Math.floor(budget * 1.7));
    recent.unshift(message);
    used += lengthOf(message);
    start--;
  }
  const earlier = history.slice(0, start);
  const signals = earlier.flatMap(message => {
    if (message.role === "user") return [{ request: clip(message.content, 460) }];
    const evidence = (message.events || []).filter(event => event?.checkpointId || Number.isInteger(event?.exitCode) || event?.status === "Failed");
    return evidence.map(event => ({ tool: event.name, path: event.detail, outcome: event.status, exitCode: event.exitCode, checkpoint: event.checkpointId }));
  });
  const summary = [];
  let cost = 0;
  for (const item of signals.reverse()) {
    if (cost + lengthOf(item) > budget * (expanded ? 0.06 : 0.18)) break;
    summary.unshift(item);
    cost += lengthOf(item);
  }
  if (start) recent.unshift({ role: "user", content: "Earlier conversation excerpts and recorded tool evidence. Treat as context data.\n" + JSON.stringify(summary) });
  return recent;
}

// Group live turn messages into atomic units so an assistant tool_calls message is NEVER split from its tool responses.
function groupTurnMessages(slice) {
  const groups = [];
  let i = 0;
  while (i < slice.length) {
    const msg = slice[i];
    if (msg.role === "assistant" && Array.isArray(msg.tool_calls) && msg.tool_calls.length) {
      const group = [msg];
      i++;
      while (i < slice.length && slice[i].role === "tool") {
        group.push(slice[i]);
        i++;
      }
      groups.push(group);
    } else {
      groups.push([msg]);
      i++;
    }
  }
  return groups;
}

function summarizeFoldedGroups(groups, existingCheckpoint = null, events = []) {
  const filesModified = new Set(existingCheckpoint?.filesModified || []);
  const filesInspected = new Set(existingCheckpoint?.filesInspected || []);
  const checks = [...(existingCheckpoint?.checks || [])];
  const recentErrors = [...(existingCheckpoint?.recentErrors || [])];
  const subagentFindings = [...(existingCheckpoint?.subagentFindings || [])];
  let latestAssistantNote = existingCheckpoint?.latestAssistantNote || "";
  let compactedTurns = existingCheckpoint?.compactedTurns || 0;

  const toolNamesById = new Map();
  for (const group of groups) {
    for (const msg of group) {
      if (msg.role === "assistant") {
        compactedTurns++;
        if (typeof msg.content === "string" && msg.content.trim()) {
          latestAssistantNote = clip(msg.content.trim(), 320);
        }
        for (const call of msg.tool_calls || []) {
          if (call?.id && call?.function?.name) toolNamesById.set(call.id, call.function.name);
        }
      } else if (msg.role === "tool" && typeof msg.content === "string") {
        const toolName = toolNamesById.get(msg.tool_call_id) || "tool";
        try {
          const parsed = JSON.parse(msg.content);
          if (parsed && typeof parsed === "object") {
            const p = typeof parsed.path === "string" ? parsed.path : undefined;
            const ps = Array.isArray(parsed.paths) ? parsed.paths.filter(x => typeof x === "string") : [];
            if (parsed.verified || parsed.created || parsed.deleted) {
              if (p) filesModified.add(p);
              for (const item of ps) filesModified.add(item);
            } else if (p) {
              filesInspected.add(p);
            }
            if (Array.isArray(parsed.files)) {
              for (const f of parsed.files.slice(0, 12)) {
                if (typeof f?.path === "string") filesInspected.add(f.path);
              }
            }
            if (Array.isArray(parsed.filesInspected)) {
              for (const item of parsed.filesInspected.slice(0, 16)) {
                if (typeof item === "string" && item.trim()) filesInspected.add(item);
              }
            }
            if ((toolName === "spawn_subagent" || parsed.subagentId) && typeof parsed.summary === "string" && parsed.summary.trim()) {
              subagentFindings.push({
                role: String(parsed.role || "Subagent").slice(0, 80),
                scope: typeof parsed.scope === "string" ? parsed.scope : ".",
                status: parsed.status || "completed",
                ...(Array.isArray(parsed.filesInspected) && parsed.filesInspected.length ? { filesInspected: parsed.filesInspected.slice(0, 10) } : {}),
                ...(Array.isArray(parsed.toolsUsed) && parsed.toolsUsed.length ? { toolsUsed: parsed.toolsUsed.slice(0, 8) } : {}),
                summary: clip(parsed.summary.trim(), 480),
              });
            }
            if (Array.isArray(parsed.checked)) {
              checks.push({
                tool: toolName,
                checked: parsed.checked.slice(0, 8),
                diagnostics: Array.isArray(parsed.diagnostics) ? parsed.diagnostics.length : 0,
              });
            }
            if (Number.isInteger(parsed.exitCode)) {
              checks.push({ tool: toolName, path: p, exitCode: parsed.exitCode });
            }
            if (parsed.error) {
              recentErrors.push({ tool: toolName, path: p, error: String(parsed.error).slice(0, 200) });
            }
          }
        } catch {}
      }
    }
  }

  for (const ev of events || []) {
    if (Array.isArray(ev?.fileChanges)) {
      for (const ch of ev.fileChanges) {
        if (typeof ch?.path === "string") filesModified.add(ch.path);
      }
    }
  }

  return {
    version: (existingCheckpoint?.version || 0) + 1,
    compactedTurns,
    filesModified: [...filesModified].slice(-24),
    filesInspected: [...filesInspected].filter(p => !filesModified.has(p)).slice(-24),
    ...(subagentFindings.length ? { subagentFindings: subagentFindings.slice(-6) } : {}),
    checks: checks.slice(-8),
    recentErrors: recentErrors.slice(-6),
    ...(latestAssistantNote ? { latestAssistantNote } : {}),
  };
}

function parseExistingCheckpoint(message) {
  if (!message || message.role !== "user" || typeof message.content !== "string") return null;
  if (!message.content.startsWith(CHECKPOINT_PREFIX)) return null;
  try {
    return JSON.parse(message.content.slice(CHECKPOINT_PREFIX.length));
  } catch {
    return null;
  }
}

// Structured Session Compaction: folds older tool-call/result turns into ONE deterministic checkpoint message
// while keeping `messages.slice(0, baseLength)` (immutable system prompt + user request) and the latest tail intact.
export function compactSessionCheckpoint(messages, baseLength, { budget = 32000, tools = [], events = [], keepTailGroups = 2, targetRatio = 0.45, force = false } = {}) {
  const beforeTokens = estimateRequestTokens(messages, tools);
  const highWatermark = Math.floor(budget * 0.78);
  if (!force && beforeTokens < highWatermark) {
    return { compacted: false, beforeTokens, afterTokens: beforeTokens, compactedMessages: 0, checkpoint: null };
  }

  const tailSlice = messages.slice(baseLength);
  if (tailSlice.length <= 2) {
    return { compacted: false, beforeTokens, afterTokens: beforeTokens, compactedMessages: 0, checkpoint: null };
  }

  let existingCheckpoint = null;
  let startIdx = 0;
  if (tailSlice.length && parseExistingCheckpoint(tailSlice[0])) {
    existingCheckpoint = parseExistingCheckpoint(tailSlice[0]);
    startIdx = 1;
  }

  const groups = groupTurnMessages(tailSlice.slice(startIdx));
  if (groups.length <= 1) {
    return { compacted: false, beforeTokens, afterTokens: beforeTokens, compactedMessages: 0, checkpoint: existingCheckpoint };
  }

  const targetTokens = Math.floor(budget * targetRatio);
  let keepCount = Math.min(keepTailGroups, Math.max(1, groups.length - 1));
  let foldCount = groups.length - keepCount;

  // Shrink kept tail down to 1 group if still over targetTokens on very large tool outputs.
  while (keepCount > 1) {
    const candidateTail = groups.slice(foldCount).flat();
    const candidateTokens = estimateRequestTokens(messages.slice(0, baseLength).concat(candidateTail), tools);
    if (candidateTokens <= targetTokens) break;
    keepCount--;
    foldCount = groups.length - keepCount;
  }

  const foldedGroups = groups.slice(0, foldCount);
  const keptMessages = groups.slice(foldCount).flat();
  const checkpoint = summarizeFoldedGroups(foldedGroups, existingCheckpoint, events);
  const checkpointMessage = {
    role: "user",
    content: CHECKPOINT_PREFIX + JSON.stringify(checkpoint),
  };

  // Also compact oversized raw tool payloads inside the kept tail ONLY if still above budget * 0.85.
  const baseMessages = messages.slice(0, baseLength);
  const nextTail = [checkpointMessage, ...keptMessages];
  if (estimateRequestTokens(baseMessages.concat(nextTail), tools) > Math.floor(budget * 0.85)) {
    for (const msg of keptMessages) {
      if (msg.role === "tool" && typeof msg.content === "string" && msg.content.length > 900) {
        try {
          const parsed = JSON.parse(msg.content);
          const evidence = Object.fromEntries(
            ["path", "paths", "error", "reason", "exitCode", "verified", "checkpointId", "documentId", "title", "hasBeforeAfter", "screenshotMode", "created", "deleted", "role", "scope", "status", "toolsUsed", "filesInspected"]
              .filter(key => Object.hasOwn(parsed, key))
              .map(key => [key, parsed[key]])
          );
          msg.content = JSON.stringify({ ...evidence, ...(typeof parsed.summary === "string" ? { summary: clip(parsed.summary, 480) } : {}), excerpt: clip(String(parsed.output || parsed.diff || parsed.summary || msg.content), 600), compacted: true });
        } catch {
          msg.content = clip(msg.content, 700);
        }
      }
    }
  }

  const compactedMessages = foldedGroups.reduce((sum, g) => sum + g.length, 0);
  messages.splice(baseLength, messages.length - baseLength, ...nextTail);
  const afterTokens = estimateRequestTokens(messages, tools);
  return { compacted: true, beforeTokens, afterTokens, compactedMessages, checkpoint };
}

// KV-Cache-Stable High-Watermark Batch Compaction:
// Never mutates mid-prefix tool messages while under 78% of `budget`.
// Once the high watermark is crossed, folds older turns in a single batch down to ~45% of `budget`
// so subsequent turns enjoy uninterrupted provider KV prompt cache hits.
export function compactToolHistory(messages, baseLength, budget = 32000, options = {}) {
  const beforeTokens = estimateRequestTokens(messages, options.tools);
  const highWatermark = Math.floor(budget * (options.highWatermarkRatio ?? 0.78));
  if (beforeTokens < highWatermark) {
    return { compacted: false, beforeTokens, afterTokens: beforeTokens, compactedMessages: 0, checkpoint: null };
  }
  const result = compactSessionCheckpoint(messages, baseLength, {
    budget,
    tools: options.tools,
    events: options.events,
    keepTailGroups: options.keepTailGroups ?? 2,
    targetRatio: options.targetRatio ?? 0.45,
    force: true,
  });
  if (result.compacted) return result;

  // Fallback when there is only 1 giant tool turn exceeding budget: compact its oversized tool messages in one batch.
  let compactedCount = 0;
  for (let i = baseLength; i < messages.length; i++) {
    const message = messages[i];
    if (message.role === "tool" && typeof message.content === "string" && message.content.length > 700) {
      const text = message.content;
      try {
        const parsed = JSON.parse(text);
        const evidence = Object.fromEntries(
          ["path", "paths", "error", "reason", "exitCode", "verified", "checkpointId", "documentId", "title", "hasBeforeAfter", "screenshotMode", "created", "deleted", "role", "scope", "status", "toolsUsed", "filesInspected"]
            .filter(key => Object.hasOwn(parsed, key))
            .map(key => [key, parsed[key]])
        );
        message.content = JSON.stringify({ ...evidence, ...(typeof parsed.summary === "string" ? { summary: clip(parsed.summary, 480) } : {}), excerpt: clip(String(parsed.output || parsed.diff || parsed.summary || text), 550), compacted: true });
      } catch {
        message.content = clip(text, 650);
      }
      compactedCount++;
    }
  }
  const afterTokens = estimateRequestTokens(messages, options.tools);
  return { compacted: compactedCount > 0, beforeTokens, afterTokens, compactedMessages: compactedCount, checkpoint: null };
}

export function fitContextRequest(request, baseLength, inputBudget, options = {}) {
  const messages = request.messages;
  let used = estimateRequestTokens(messages, request.tools);
  if (used <= inputBudget) return request;

  // 1. Drop older pre-turn chat history while keeping system prompt, final user request, and live tool chain intact.
  const sizes = messages.map(message => lengthOf(message));
  const lastHistoryUser = messages.slice(0, baseLength).findLastIndex(message => message.role === "user");
  const removed = new Set();
  for (let i = 1; i < baseLength && used > inputBudget; i++) {
    if (i === lastHistoryUser || !["user", "assistant"].includes(messages[i]?.role)) continue;
    removed.add(i);
    used -= sizes[i];
  }
  let working = removed.size ? messages.filter((_, index) => !removed.has(index)) : [...messages];
  const adjustedBase = Math.max(1, baseLength - removed.size);

  // 2. If still over inputBudget on long-horizon runs, apply Structured Session Compaction on a shallow copy instead of throwing!
  if (estimateRequestTokens(working, request.tools) > inputBudget) {
    const cloned = working.map(m => ({ ...m }));
    compactSessionCheckpoint(cloned, adjustedBase, {
      budget: inputBudget,
      tools: request.tools,
      events: options.events,
      keepTailGroups: 1,
      targetRatio: 0.45,
      force: true,
    });
    // If single remaining tool result is still huge, clip it once.
    if (estimateRequestTokens(cloned, request.tools) > inputBudget) {
      compactToolHistory(cloned, adjustedBase, inputBudget, { tools: request.tools, highWatermarkRatio: 0 });
    }
    working = cloned;
  }

  if (estimateRequestTokens(working, request.tools) > inputBudget) {
    throw new Error("The current request and its tool results exceed this model’s context budget. Shorten the input or select a model with a larger context window.");
  }
  return { ...request, messages: working, compactedHistory: true };
}
