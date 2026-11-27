import { execFile, spawn } from "node:child_process";
import { mkdtemp, rmdir, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { promisify } from "node:util";
import { executable, runtimeEnv } from "./native-rpc.mjs";
import { nativeToolPrompt, parseNativeToolReply } from "./native-tools.mjs";

const exec = promisify(execFile);

export function claudeCodeStatus(result) {
  if (result?.loggedIn !== true) return { state: "signed_out" };
  const billing = result.authMethod === "claude.ai" ? "subscription"
    : ["api_key", "api_key_helper", "third_party"].includes(result.authMethod) ? "api" : "unknown";
  const plan = typeof result.subscriptionType === "string" && /^[a-z][a-z0-9 _-]{0,27}$/i.test(result.subscriptionType)
    ? result.subscriptionType : undefined;
  return { state: "connected", billing, ...(billing === "subscription" && plan ? { plan } : {}) };
}

export async function claudeCodeAccount(signal) {
  try {
    const bin = await executable("claude-code");
    const output = await exec(bin, ["auth", "status"], {
      cwd: tmpdir(), env: runtimeEnv(), windowsHide: true, signal, timeout: 5000, maxBuffer: 64 * 1024,
    }).catch(error => {
      if (error.code === 1 && error.stdout) return { stdout: error.stdout };
      throw error;
    });
    return claudeCodeStatus(JSON.parse(output.stdout));
  } catch (error) {
    if (signal?.aborted) throw signal.reason;
    if (error.code === "missing_runtime") return { state: "missing" };
    return { state: "unavailable" };
  }
}

const windows = { five_hour: "5h", seven_day: "7d", seven_day_opus: "7d Opus", seven_day_sonnet: "7d Sonnet" };

export function claudeCodeRateLimits(info) {
  if (!info || typeof info !== "object") return [];
  const reported = info.unifiedWindows && typeof info.unifiedWindows === "object" ? info.unifiedWindows : {};
  return Object.entries(windows).flatMap(([kind, label]) => {
    const window = reported[kind] || (info.rateLimitType === kind ? info : null);
    if (!window) return [];
    const utilization = window.utilization;
    const seconds = window.resetsAt;
    const remainingFraction = Number.isFinite(utilization) && utilization >= 0 && utilization <= 1 ? 1 - utilization : undefined;
    const resetsAt = Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : undefined;
    return remainingFraction !== undefined || resetsAt !== undefined ? [{ kind, label, ...(remainingFraction !== undefined ? { remainingFraction } : {}), ...(resetsAt !== undefined ? { resetsAt } : {}) }] : [];
  });
}

export async function* claudeCodeEvents({ config, messages, tools = [], signal, thinking, toolChoice }) {
  const bin = await executable("claude-code");
  const account = await claudeCodeAccount(signal);
  if (account.state !== "connected") throw new Error("Sign in directly in Claude Code and check the connection in Models.");
  const model = config.model?.trim() || "";
  if (model && !/^[a-z0-9][a-z0-9._:-]{0,239}$/i.test(model)) throw new Error("Choose a valid Claude Code model ID in Models.");
  const cwd = await mkdtemp(path.join(tmpdir(), "gembot-claude-code-"));
  const instructionsFile = path.join(cwd, "instructions.txt");
  const toolGuide = tools.length ? nativeToolPrompt(tools) + (toolChoice === "required" ? "\nThis step requires one of the listed Prism tool calls." : "") : "";
  const system = messages.filter(message => message.role === "system").map(message => message.content).join("\n\n");
  const transcript = messages.filter(message => message.role !== "system");
  const prompt = "Continue this GemBot conversation and respond to the final user request.\n\nConversation (JSON):\n" + JSON.stringify(transcript);
  const limits = new Map();
  let child;
  let lines;
  let result;
  let streamedText = false;
  try {
    await writeFile(instructionsFile, [system, toolGuide].filter(Boolean).join("\n\n") || "Respond to the current user request.", { flag: "wx" });
    const args = [
      "--print", "--verbose", "--output-format", "stream-json", "--include-partial-messages",
      "--no-session-persistence", "--append-system-prompt-file", instructionsFile, "--max-turns", "1",
      "--permission-mode", "plan", "--tools", "", "--strict-mcp-config", "--mcp-config", '{"mcpServers":{}}',
      "--no-chrome", "--disable-slash-commands", "--settings", '{"disableAllHooks":true}',
    ];
    if (model) args.push("--model", model);
    if (["low", "medium", "high"].includes(thinking)) args.push("--effort", thinking);
    const liveSignal = AbortSignal.any([signal, AbortSignal.timeout(12 * 60_000)]);
    child = spawn(bin, args, { cwd, env: runtimeEnv(), windowsHide: true, stdio: ["pipe", "pipe", "ignore"], signal: liveSignal });
    const exit = new Promise(resolve => {
      child.once("error", () => resolve(null));
      child.once("close", code => resolve(code));
    });
    child.stdin.on("error", () => {});
    child.stdin.end(prompt);
    lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
    for await (const line of lines) {
      let packet;
      try { packet = JSON.parse(line); } catch { continue; }
      if (packet.type === "rate_limit_event" && account.billing === "subscription") {
        for (const item of claudeCodeRateLimits(packet.rate_limit_info)) limits.set(item.kind, { ...limits.get(item.kind), ...item });
      } else if (packet.type === "stream_event" && packet.event?.type === "content_block_delta") {
        const { delta } = packet.event;
        if (delta?.type === "thinking_delta" && delta.thinking) yield { type: "thought", text: delta.thinking };
        else if (!tools.length && delta?.type === "text_delta" && delta.text) {
          streamedText = true;
          yield { type: "text", text: delta.text };
        }
      } else if (packet.type === "result") result = packet;
    }
    const code = await exit;
    if (signal.aborted) return;
    const usage = result?.usage;
    const promptTokens = Number.isFinite(usage?.input_tokens)
      ? usage.input_tokens + (usage.cache_read_input_tokens || 0) + (usage.cache_creation_input_tokens || 0) : undefined;
    if (limits.size || Number.isFinite(usage?.output_tokens)) yield {
      type: "metrics", promptTokens, completionTokens: usage?.output_tokens, cachedTokens: usage?.cache_read_input_tokens,
      totalTokens: Number.isFinite(promptTokens) && Number.isFinite(usage?.output_tokens) ? promptTokens + usage.output_tokens : undefined,
      ...(limits.size ? { claudeCodeQuota: { observedAt: Date.now(), plan: account.plan, limits: [...limits.values()] } } : {}),
    };
    if (code !== 0 || result?.is_error || result?.subtype !== "success") {
      throw new Error("Claude Code did not complete this turn. Check the CLI sign-in, model access and usage.");
    }
    const text = typeof result.result === "string" ? result.result : "";
    if (tools.length && text.trim()) yield parseNativeToolReply(text, tools);
    else if (!streamedText && text.trim()) yield { type: "text", text };
    yield { type: "done", ...(!streamedText && !text.trim() ? { finish: "empty" } : {}) };
  } finally {
    lines?.close();
    if (child?.exitCode === null) child.kill();
    await unlink(instructionsFile).catch(() => {});
    await rmdir(cwd).catch(() => {});
  }
}
