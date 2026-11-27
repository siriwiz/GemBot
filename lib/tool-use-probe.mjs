import { readStream } from "./pipeline.js";
import { builtinTools } from "./tool-catalog.js";
import { assertToolArguments, parseToolArguments } from "./tool-arguments.mjs";
import { withToolGuide, toolFailureFeedback } from "./tool-guidance.mjs";

// Explicit, synthetic compatibility check. It runs only when the user clicks the check button.
export async function checkModelToolUse({ config, send, signal, onProgress, onUsage }) {
  const calculator = builtinTools.find(tool => tool.name === "calculate");
  const messages = [
    { role: "system", content: "This is a tool compatibility check. Use calculate to multiply 17 by 13. After its real result, answer with only that number. Call only the listed tool. Follow its current schema." },
    { role: "user", content: "Use the calculate tool for 17 × 13, then tell me its verified result." },
  ];
  const started = performance.now();
  let verified = false, finalAnswer = false, requests = 0, failures = 0;
  let problem = "The model did not call the requested tool.";
  for (let turn = 0; turn < 3; turn++) {
    signal?.throwIfAborted();
    const offered = verified ? [] : [calculator];
    onProgress?.(verified ? "Checking the answer against the tool result…" : "Checking tool selection and arguments…");
    const calls = [];
    let text = "", metrics = {};
    const requestStarted = performance.now();
    const response = await send({ action: "chat", config, reasoningEffort: "none", maxOutputTokens: 512,
      messages: withToolGuide(messages, offered, {}), tools: offered }, signal);
    requests++;
    await readStream(response, packet => {
      if (packet.type === "calls") calls.push(...packet.calls);
      if (packet.type === "text") text += packet.text || "";
      if (packet.type === "metrics") metrics = { ...metrics, ...packet };
    });
    const { type, ...usage } = metrics;
    onUsage?.({ ...usage, elapsedMs: performance.now() - requestStarted });
    if (verified) { finalAnswer = !calls.length && text.trim().replace(/^[`*]+|[`*]+$/gu, "").trim() === "221";break; }
    if (!calls.length) {
      messages.push({ role: "assistant", content: text }, { role: "user", content: "The check needs a calculate tool call before a final answer. Use the function channel or the account bridge protocol, with operation multiply and numeric inputs 17 and 13." });
      continue;
    }
    if (calls.length !== 1 || calls[0].function?.name !== "calculate") {
      problem = "The model requested an unexpected tool or duplicate calls.";
      break;
    }
    const call = calls[0];
    messages.push({ role: "assistant", content: text || null, tool_calls: calls });
    let result;
    try {
      const args = parseToolArguments(call.function.arguments || "{}");
      assertToolArguments(calculator, args);
      if (args.operation !== "multiply" || !((args.a === 17 && args.b === 13) || (args.a === 13 && args.b === 17))) {
        problem = "The model used valid arguments for the wrong calculation.";
        break;
      }
      result = (await send({ action: "invoke", tool: "calculate", args }, signal)).result;
      verified = result?.result === 221;
      if (!verified) { problem = "The calculator did not return the expected result.";break; }
    } catch (error) {
      signal?.throwIfAborted();
      const guidance = toolFailureFeedback(calculator, error);
      if (!guidance) throw error;
      failures++;
      problem = error.message;
      result = { error: error.message, guidance };
    }
    messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result) });
  }
  const passed = verified && finalAnswer;
  return {
    provider: config.provider, model: config.model, url: String(config.url || "").trim().replace(/\/+$/, ""),
    checkedAt: Date.now(), passed, callVerified: verified, answerVerified: finalAnswer,
    recoveredInputErrors: failures, requests, elapsedMs: Math.round(performance.now() - started),
    detail: passed ? "Tool selection, arguments, execution and final answer verified." : verified ? "Tool call verified; the final answer was not verified within three requests." : problem,
  };
}
