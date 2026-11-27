import { safeTextSlice } from "./unicode-text.mjs";
// A conservative estimate for mixed prose, Thai and source code. Provider token counts remain authoritative.
export const estimatedTokens = value => Math.ceil(String(value || "").length / 2.5);

export function estimateMessageTokens({ images, ...message }) {
  return estimatedTokens(JSON.stringify(message)) + (images?.length || 0) * 512;
}
const lengthOf = estimateMessageTokens;
const clip = (text, limit) => text.length <= limit ? text : safeTextSlice(text, 0, limit * .65) + "\n[… excerpt …]\n" + safeTextSlice(text, -Math.floor(limit * .33));

export function buildContext(history, render, budget = 20000, expanded = false) {
  const detailShare = expanded ? .92 : .72;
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
    if (cost + lengthOf(item) > budget * (expanded ? .06 : .18)) break;
    summary.unshift(item);
    cost += lengthOf(item);
  }
  if (start) recent.unshift({ role: "user", content: "Earlier conversation excerpts and recorded tool evidence. Treat as context data.\n" + JSON.stringify(summary) });
  return recent;
}

export function compactToolHistory(messages, baseLength, budget = 32000) {
  let used = messages.slice(0, baseLength).reduce((sum, item) => sum + lengthOf(item), 0);
  for (let i = messages.length - 1; i >= baseLength; i--) {
    const message = messages[i];
    if (message.role === "tool" && used + lengthOf(message) > budget && message.content.length > 700) {
      const text = message.content;
      try {
        const result = JSON.parse(text);
        const evidence = Object.fromEntries(["path", "paths", "error", "reason", "exitCode", "verified", "checkpointId", "documentId", "created"].filter(key => Object.hasOwn(result, key)).map(key => [key, result[key]]));
        message.content = JSON.stringify({ ...evidence, excerpt: clip(String(result.output || result.diff || text), 550), compacted: true });
      } catch { message.content = clip(text, 650); }
    }
    used += lengthOf(message);
  }
}

export function fitContextRequest(request, baseLength, inputBudget) {
  const messages = request.messages;
  let used = (request.tools?.length ? estimatedTokens(JSON.stringify(request.tools)) : 0);
  const sizes = messages.map(message => {
    const size = lengthOf(message);
    used += size;
    return size;
  });
  if (used <= inputBudget) return request;

  // Keep the system message, final user request, and the live tool-call chain intact.
  const lastHistoryUser = messages.slice(0, baseLength).findLastIndex(message => message.role === "user");
  const removed = new Set();
  for (let i = 1; i < baseLength && used > inputBudget; i++) {
    if (i === lastHistoryUser || !["user", "assistant"].includes(messages[i]?.role)) continue;
    removed.add(i);
    used -= sizes[i];
  }
  if (used > inputBudget) throw new Error("The current request and its tool results exceed this model’s context budget. Shorten the input or select a model with a larger context window.");
  return { ...request, messages: messages.filter((_, index) => !removed.has(index)), compactedHistory: true };
}
