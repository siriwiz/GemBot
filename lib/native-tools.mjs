// Account runtimes suggest tool calls in a structured reply. Prism owns execution and approvals.
export function nativeToolPrompt(tools) {
  return "Use Prism tools only via the following JSON protocol. Never use your own terminal, filesystem or web-search tools. Use only the Prism tool names listed below, and call them directly without looking up names that are already listed. " +
    "The native runtime may be in plan/read-only mode, but the listed outer Prism tools remain available with their declared host permissions. Never invent restrictions on those tools. Return exactly one JSON object with no introduction, commentary, trailing prose or Markdown fence. Escape all newlines and quotes inside JSON strings. Return one JSON object with either {\"tool_calls\":[{\"name\":\"tool_name\",\"arguments\":{}}]} or {\"answer\":\"final user-facing Markdown\"}. " +
    "Prism executes these JSON action requests outside this model session and supplies their real results on the next turn. You do not need matching native runtime functions. A listed name is available through this protocol. Batch independent read/search calls in parallel in the same tool_calls array (up to twelve calls at a time), or use run_tool_script when available to chain multi-step inspection in one turn. Read past tool results before proceeding. Report success only when a result verifies it.\n" +
    JSON.stringify(tools.map(({ name, description, parameters }) => ({ name, description, parameters })));
}

export function codexToolReply() {
  const items = new Map();
  return {
    delta(id, text) {
      if (typeof text !== "string" || !text) return;
      const key = id || "";
      const item = items.get(key) || { text: "" };
      item.text += text;
      items.set(key, item);
    },
    complete(item) {
      if (item?.type !== "agentMessage") return;
      const previous = items.get(item.id || "");
      items.set(item.id || "", { text: typeof item.text === "string" ? item.text : previous?.text || "", phase: item.phase || previous?.phase });
    },
    text() {
      const messages = [...items.values()];
      return (messages.findLast(item => item.phase === "final_answer" && item.text.trim()) ||
        messages.findLast(item => item.phase !== "commentary" && item.text.trim()))?.text || "";
    },
  };
}

export function parseNativeToolReply(text, tools, createId = () => crypto.randomUUID()) {
  const fence = String.fromCharCode(96).repeat(3);
  let value = text.trim();
  if (value.startsWith(fence) && value.endsWith(fence)) value = value.slice(3, -3).replace(/^json\s*/i, "").trim();
  let reply;
  try { reply = JSON.parse(value); }
  catch {
    const attemptedAction = /(?:^\s*\{\s*["']?(?:tool_calls|answer)\b|["']tool_calls["']\s*:|^\s*tool_calls\s*:)/imu.test(value);
    if (!attemptedAction && value.trim()) return { type: "text", text: text.trim() };
    throw new Error("The account model returned malformed Prism tool JSON. Resume to retry this turn.");
  }
  const envelope = reply && typeof reply === "object" && (Object.hasOwn(reply, "tool_calls") || Object.hasOwn(reply, "answer"));
  if (!envelope) return { type: "text", text: text.trim() };
  if (typeof reply?.answer === "string" && reply.answer.trim() && !Object.hasOwn(reply, "tool_calls")) return { type: "text", text: reply.answer };
  if (!Array.isArray(reply?.tool_calls) || Object.hasOwn(reply, "answer") || !reply.tool_calls.length || reply.tool_calls.length > 12) {
    throw new Error("The account model did not return a valid Prism action.");
  }
  const calls = reply.tool_calls.map(call => {
    if (!tools.some(tool => tool.name === call?.name) || !call.arguments || typeof call.arguments !== "object" || Array.isArray(call.arguments)) {
      throw new Error("The account model requested a tool outside its permissions or supplied invalid arguments.");
    }
    return { id: "call_" + createId(), type: "function", function: { name: call.name, arguments: JSON.stringify(call.arguments) } };
  });
  return { type: "calls", calls };
}


export function nativeActionSchema(tools) {
  // A recovery action only needs required inputs. Omitting optional fields keeps the
  // schema valid for strict structured outputs; ordinary turns retain the full schema.
  const requiredInputs = schema => {
    if (schema?.type === "object") {
      const required = schema.required || [];
      return { type: "object", additionalProperties: false, required,
        properties: Object.fromEntries(required.map(key => [key, requiredInputs(schema.properties?.[key] || {})])) };
    }
    if (schema?.type === "array") return { ...schema, items: requiredInputs(schema.items || {}) };
    return schema;
  };
  return { type: "object", additionalProperties: false, required: ["tool_calls"], properties: {
    tool_calls: { type: "array", minItems: 1, maxItems: 12, items: { anyOf: tools.map(tool => ({
      type: "object", additionalProperties: false, required: ["name", "arguments"],
      properties: { name: { type: "string", enum: [tool.name] }, arguments: requiredInputs(tool.parameters) },
    })) } },
  } };
}

// Repair model output only. Callers keep their journalled effects and transcript.
export async function withNativeReplyRepair(attempt, repair, signal) {
  try { return await attempt(); }
  catch (error) {
    if (signal?.aborted || !/account model returned malformed Prism tool JSON|OpenCode requested native execution instead of an allowed Prism tool/.test(error.message)) throw error;
    return await repair();
  }
}
