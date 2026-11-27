import { reasoningProtocol } from "./compatible-model.mjs";
import { wellFormedPayload } from "./unicode-text.mjs";
import { providerReplyFailure } from "./provider-failure.mjs";
export async function readStream(response, event, completionType = "done") {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let completion;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop();
      for (const line of lines) {
        if (!line) continue;
        const packet = JSON.parse(line);
        if (packet.type === "error") throw new Error(packet.error);
        if (packet.type === completionType) completion = packet;
        else event(packet);
      }
    }
    if (!completion) throw new Error("The response stopped before it finished.");
    return completion;
  } finally { await reader.cancel().catch(() => {}); }
}

export async function streamCompletion({ api, body, signal, onPacket, onAttempt, onRecovery, onMetrics, recoverReasoning = true }) {
  async function attempt(request) {
    const started = performance.now();
    let usage;
    let thoughtStarted;
    let thoughtMs = 0;
    let finalStarted = false;
    const finishThought = () => {
      if (thoughtStarted !== undefined) {
        thoughtMs += performance.now() - thoughtStarted;
        thoughtStarted = undefined;
      }
    };
    try {
      const response = await api({ ...request, messages: wellFormedPayload(request.messages), tools: wellFormedPayload(request.tools) }, signal);
      let responseText = "", hasCalls = false;
      const completion = await readStream(response, packet => {
        if (packet.type === "metrics") {
          usage = { ...usage, ...packet };
          onMetrics?.(usage, performance.now() - started);
          return;
        }
        if (packet.type === "thought" && !finalStarted && thoughtStarted === undefined && packet.text.trim()) {
          thoughtStarted = performance.now();
        }
        if (packet.type === "text" && responseText !== null) {
          responseText += packet.text || "";
          if (responseText.length > 1024) responseText = null;
        }
        if (packet.type === "calls") hasCalls = true;
        if (packet.type === "text" && packet.text.trim()) {
          finalStarted = true;
          finishThought();
        }
        if (packet.type === "calls") finishThought();
        const elapsedThought = thoughtMs + (thoughtStarted === undefined ? 0 : performance.now() - thoughtStarted);
        onPacket(packet, elapsedThought);
      });
      const failure = !hasCalls && providerReplyFailure(responseText, request.config?.provider);
      if (failure) throw Object.assign(new Error(failure.message), { code: failure.code });
      return completion;
    } finally {
      finishThought();
      onAttempt(usage, performance.now() - started, thoughtMs);
    }
  }

  const result = await attempt(body);
  if (!result.finish) return;
  if (result.finish === "reasoning_only" && recoverReasoning && reasoningProtocol(body.config)) {
    signal?.throwIfAborted();
    onRecovery?.();
    const [system, ...rest] = body.messages;
    const finalInstruction = "Answer the user's request in your normal visible response. Return the final output directly and follow the requested output format.";
    const messages = system?.role === "system"
      ? [{ ...system, content: system.content + "\n\n" + finalInstruction }, ...rest]
      : [{ role: "system", content: finalInstruction }, ...body.messages];
    const retry = await attempt({ ...body, reasoningEffort: "none", messages, tools: [] });
    if (!retry.finish) return;
    throw new Error("The model generated a Thought, but did not return a final answer after retrying with Thinking off.");
  }
  throw Object.assign(new Error(result.finish === "reasoning_only"
    ? "The model generated a Thought without a final answer."
    : "The model finished without a response."), {code:result.finish});
}

export function responseMetrics(elapsedMs, rounds) {
  const metrics = { elapsedMs };
  if (!rounds.length) return metrics;
  if (rounds.every(round => Number.isFinite(round?.completionTokens))) {
    metrics.completionTokens = rounds.reduce((total, round) => total + round.completionTokens, 0);
  }
  if (rounds.length === 1 && Number.isFinite(rounds[0]?.tokensPerSecond)) {
    metrics.tokensPerSecond = rounds[0].tokensPerSecond;
    if (rounds[0].rateSource) metrics.rateSource = rounds[0].rateSource;
  } else if (rounds.every(round => Number.isFinite(round?.tokensPerSecond) && (round.rateMs ?? round.decodeMs) > 0)) {
    const duration = rounds.reduce((total, round) => total + (round.rateMs ?? round.decodeMs), 0);
    metrics.tokensPerSecond = rounds.reduce((total, round) => total + round.tokensPerSecond * (round.rateMs ?? round.decodeMs), 0) / duration;
    const sources = new Set(rounds.map(round => round.rateSource));
    if (sources.size > 1) metrics.rateSource = "mixed";
    else if (rounds[0].rateSource) metrics.rateSource = rounds[0].rateSource;
  }
  return metrics;
}