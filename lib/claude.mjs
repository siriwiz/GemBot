import { claudeImage } from "./chat-image.mjs";

function messageContent(value) {
  if (typeof value !== "string" || !value.trim()) return [];
  return [{ type: "text", text: value }];
}

export function claudePayload({ model, messages, tools, maxTokens }) {
  const system = [];
  const turns = [];
  for (const message of messages) {
    if (message.role === "system") {
      if (message.content) system.push(message.content);
      continue;
    }
    const role = message.role === "tool" ? "user" : message.role;
    const content = message.role === "tool"
      ? [{ type: "tool_result", tool_use_id: message.tool_call_id, content: message.content || "" }]
      : message.claudeContent || [...messageContent(message.content), ...(message.role === "user" ? (message.images || []).map(claudeImage) : [])];
    if (!content.length) continue;
    const previous = turns.at(-1);
    if (previous?.role === role) previous.content.push(...content);
    else turns.push({ role, content: [...content] });
  }
  return {
    model,
    max_tokens: maxTokens,
    stream: true,
    messages: turns,
    ...(system.length ? { system: system.join("\n\n") } : {}),
    ...(tools.length ? { tools: tools.map(tool => ({
      name: tool.name, description: tool.description, input_schema: tool.parameters,
    })) } : {}),
  };
}

export async function* claudeStream(packets) {
  const blocks = new Map();
  const inputs = new Map();
  const usage = {};
  let stopped = false;
  let stopReason;
  for await (const packet of packets) {
    if (packet.type === "message_start") Object.assign(usage, packet.message.usage);
    if (packet.type === "message_delta") {
      Object.assign(usage, packet.usage);
      stopReason = packet.delta.stop_reason;
    }
    if (packet.type === "message_stop") stopped = true;
    if (packet.type === "content_block_start") {
      const block = { ...packet.content_block };
      blocks.set(packet.index, block);
      if (block.type === "text" && block.text) yield { type: "text", text: block.text };
      if (block.type === "thinking" && block.thinking) yield { type: "thought", text: block.thinking };
    }
    if (packet.type === "content_block_delta") {
      const block = blocks.get(packet.index);
      const delta = packet.delta;
      if (!block) continue;
      if (delta.type === "text_delta") {
        block.text += delta.text;
        yield { type: "text", text: delta.text };
      } else if (delta.type === "thinking_delta") {
        block.thinking += delta.thinking;
        yield { type: "thought", text: delta.thinking };
      } else if (delta.type === "signature_delta") {
        block.signature = (block.signature || "") + delta.signature;
      } else if (delta.type === "input_json_delta") {
        inputs.set(packet.index, (inputs.get(packet.index) || "") + delta.partial_json);
      }
    }
  }
  if (!stopped) throw new Error("The Claude response stopped before it finished.");
  const cachedTokens = usage.cache_read_input_tokens ?? 0;
  const promptTokens = (usage.input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0) + cachedTokens;
  const completionTokens = usage.output_tokens;
  if (Number.isFinite(completionTokens)) {
    yield { type: "metrics", promptTokens, completionTokens, totalTokens: promptTokens + completionTokens, cachedTokens };
  }
  if (stopReason === "max_tokens" && [...inputs.values()].some(value => {
    try { JSON.parse(value); return false; } catch { return true; }
  })) throw new Error("Claude reached the model’s output limit while preparing a tool call.");
  const claudeContent = [...blocks].sort(([left], [right]) => left - right).map(([index, block]) =>
    inputs.has(index) ? { ...block, input: JSON.parse(inputs.get(index)) } : block);
  const calls = claudeContent.filter(block => block.type === "tool_use").map(block => ({
    id: block.id, type: "function", function: { name: block.name, arguments: JSON.stringify(block.input) },
  }));
  if (calls.length && stopReason === "tool_use") yield { type: "calls", calls, claudeContent };
  const hasText = claudeContent.some(block => block.type === "text" && block.text.trim());
  yield { type: "done", ...(!calls.length && !hasText ? { finish: claudeContent.some(block => block.type === "thinking") ? "reasoning_only" : "empty" } : {}) };
}

const claudeQuotaKinds = ["requests", "input-tokens", "output-tokens", "tokens"];

export function claudeRateLimits(headers) {
  const limits = [];
  for (const kind of claudeQuotaKinds) {
    const prefix = "anthropic-ratelimit-" + kind;
    const limit = headers.get(prefix + "-limit");
    const remaining = headers.get(prefix + "-remaining");
    if (!limit?.trim() || !remaining?.trim()) continue;
    const capacity = Number(limit);
    const available = Number(remaining);
    if (!Number.isFinite(capacity) || capacity <= 0 || !Number.isFinite(available) || available < 0) continue;
    const resetsAt = Date.parse(headers.get(prefix + "-reset") || "");
    limits.push({ kind, remainingFraction: Math.min(1, available / capacity), ...(Number.isFinite(resetsAt) ? { resetsAt } : {}) });
  }
  return limits;
}
