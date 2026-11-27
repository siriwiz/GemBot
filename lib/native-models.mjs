import { providerReplyFailure } from "./provider-failure.mjs";
import { openGoogleSession } from "./google-session.mjs";
import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { codexToolReply, nativeToolPrompt, parseNativeToolReply, nativeActionSchema } from "./native-tools.mjs";
import { NativeRpc, clientInfo, executable, runtimeEnv } from "./native-rpc.mjs";
import { nativeSetup } from "./native-provider-config.mjs";
import {
  closeSubscriptionSession, openSubscriptionSession, selectSubscriptionModel, subscriptionAuthMissing,
  subscriptionEnv, subscriptionModels, subscriptionRuntime,
} from "./subscription-acp.mjs";

const execFileAsync = promisify(execFile);
const pending = new Map();
const loginTTL = 10 * 60 * 1000;
const maxTurnMs = 20 * 60 * 1000;
const warmPoolTTL = 3 * 60 * 1000;
const warmRuntimes = new Map();

async function openRuntime(provider, signal, onEvent, options = {}) {
  const bin = await executable(provider);
  const cwd = await mkdtemp(path.join(tmpdir(), "prism-model-"));
  const subscription = subscriptionRuntime(provider);
  const acp = provider === "antigravity" || Boolean(subscription);
  let rpc;
  try {
    rpc = new NativeRpc({
      bin, cwd, signal, acp, onEvent,
      args: subscription?.args ?? (acp ? ["acp", "--sandbox", "--include-default-customizations=false"] : ["app-server"]),
      env: subscription ? subscriptionEnv(provider) : undefined,
      onClose: () => {
        // Only remove the empty temp directory created by Prism.
        setTimeout(() => rmdir(cwd).catch(() => {}), 500).unref();
        options.onClose?.();
      },
    });
    const init = await rpc.call("initialize", acp
      ? { protocolVersion: 1, clientInfo, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false } }
      : { clientInfo });
    if (!acp) rpc.send({ method: "initialized" });
    return { rpc, cwd, init };
  } catch (error) {
    if (rpc) rpc.close();
    else await rmdir(cwd).catch(() => {});
    throw error;
  }
}

function acquireWarmRuntime(provider, signal, onEvent, onClose) {
  const entry = warmRuntimes.get(provider);
  if (!entry) return null;
  warmRuntimes.delete(provider);
  clearTimeout(entry.timer);
  if (entry.runtime.rpc.ended) return null;
  entry.turnClose = onClose;
  entry.runtime.rpc.attachTurn(signal, onEvent);
  return entry;
}

function releaseWarmRuntime(provider, entry, healthy) {
  if (!entry) return;
  entry.turnClose = null;
  entry.runtime.rpc.detachTurn();
  if (!healthy || entry.runtime.rpc.ended || warmRuntimes.has(provider)) {
    entry.runtime.rpc.close();
    return;
  }
  entry.timer = setTimeout(() => {
    if (warmRuntimes.get(provider) === entry) {
      warmRuntimes.delete(provider);
      entry.runtime.rpc.close();
    }
  }, warmPoolTTL);
  entry.timer.unref?.();
  warmRuntimes.set(provider, entry);
  entry.runtime.rpc.child?.unref?.();
}

async function codexAccount(rpc) {
  const { account } = await rpc.call("account/read", { refreshToken: false });
  if (!["chatgpt", "chatgptAuthTokens"].includes(account?.type)) return { state: "signed_out" };
  let limits;
  try {
    const result = await rpc.call("account/rateLimits/read", {}, 3500);
    const values = result?.rateLimits;
    limits = [values?.primary, values?.secondary].filter(item => Number.isFinite(item?.usedPercent))
      .map(({ usedPercent, windowDurationMins, resetsAt }) => ({ usedPercent, windowDurationMins, resetsAt }));
  } catch {}
  return { state: "connected", plan: account.planType, limits };
}

function googleAuthMissing(error) {
  return /auth(?:entication)?[ _-]required|not logged in|log in to|sign in to|please (?:log|sign) in|invalid_grant|unauthenticated|not authenticated/i.test(error.rpc?.message || "");
}

async function googleSession(runtime, system) {
  return openGoogleSession(runtime, system);
}

export async function nativeModels(provider, signal) {
  const runtime = await openRuntime(provider, signal);
  try {
    if (provider === "chatgpt") {
      const status = await runtime.rpc.call("account/read", { refreshToken: false });
      if (!["chatgpt", "chatgptAuthTokens"].includes(status.account?.type)) throw new Error("Sign in with ChatGPT from Models first.");
      const data = await runtime.rpc.call("model/list", { limit: 100, includeHidden: false });
      return [...new Set((data.data || []).map(item => item.model || item.id).filter(item => typeof item === "string" && item))];
    }
    if (subscriptionRuntime(provider)) {
      const session = await openSubscriptionSession(runtime, provider);
      try { return subscriptionModels(runtime, session); }
      finally { await closeSubscriptionSession(runtime, session.sessionId); }
    }
    try {
      const session = await googleSession(runtime);
      return [...new Set((session.models?.availableModels || []).map(item => item.modelId).filter(item => typeof item === "string" && item))];
    } catch (error) {
      if (googleAuthMissing(error)) throw new Error("Sign in with Google from Models first.");
      throw error;
    }
  } catch (error) {
    if (subscriptionRuntime(provider) && subscriptionAuthMissing(error)) throw subscriptionSignInError(provider);
    throw error;
  } finally { runtime.rpc.close(); }
}

function subscriptionSignInError(provider) {
  return new Error("Sign in with " + nativeSetup[provider].name + " from Models first.");
}

function finishLogin(job, data) {
  if (job.result.state !== "pending") return;
  job.result = data;
  job.loginProcess?.abort();
  job.rpc?.close();
}

async function subscriptionAccount(provider, signal) {
  const runtime = await openRuntime(provider, signal);
  try {
    const session = await openSubscriptionSession(runtime, provider);
    await closeSubscriptionSession(runtime, session.sessionId);
    return { state: "connected" };
  } catch (error) {
    if (subscriptionAuthMissing(error)) return { state: "signed_out" };
    throw error;
  } finally { runtime.rpc.close(); }
}

async function launchSubscriptionLogin(provider, job) {
  const bin = await executable(provider);
  const cwd = await mkdtemp(path.join(tmpdir(), "gembot-login-"));
  const controller = new AbortController();
  job.loginProcess = controller;
  if (job.result.state !== "pending") {
    await rmdir(cwd).catch(() => {});
    return;
  }
  void execFileAsync(bin, subscriptionRuntime(provider).loginArgs, {
    cwd, env: subscriptionEnv(provider), windowsHide: true, signal: controller.signal,
    timeout: loginTTL, maxBuffer: 64 * 1024,
  }).then(() => subscriptionAccount(provider, controller.signal))
    .then(result => finishLogin(job, { state: result.state === "connected" ? "connected" : "failed" }),
      () => finishLogin(job, { state: "failed" }))
    .finally(() => rmdir(cwd).catch(() => {}));
}

async function googleUsage(signal) {
  const bin = await executable("antigravity");
  const cwd = await mkdtemp(path.join(tmpdir(), "prism-quota-"));
  try {
    const { stdout } = await execFileAsync(bin, [
      "--sandbox", "--mode", "plan", "--print-timeout", "12s", "--output-format", "json", "--print", "/usage",
    ], { cwd, env: runtimeEnv(), windowsHide: true, signal, timeout: 15000, maxBuffer: 256 * 1024 });
    const result = JSON.parse(stdout);
    const groups = result.command?.data?.groups;
    if (result.status !== "SUCCESS" || result.num_turns !== 0 || result.command?.name !== "usage" || !Array.isArray(groups)) {
      throw new Error("Antigravity did not report quota.");
    }
    return {
      groups: groups.filter(group => typeof group?.name === "string" && Array.isArray(group.buckets))
        .map(group => ({
          name: group.name.slice(0, 120),
          buckets: group.buckets.flatMap(bucket => {
            if (typeof bucket?.name !== "string" || bucket.disabled) return [];
            const fraction = bucket.remaining_fraction;
            const amount = bucket.remaining_amount;
            const remainingFraction = Number.isFinite(fraction) && fraction >= 0 && fraction <= 1 ? fraction : undefined;
            const remainingAmount = Number.isFinite(amount) && amount >= 0 ? amount : undefined;
            if (remainingFraction === undefined && remainingAmount === undefined) return [];
            const reset = typeof bucket.reset_time === "string" ? Date.parse(bucket.reset_time) : NaN;
            return [{
              name: bucket.name.slice(0, 120), remainingFraction, remainingAmount,
              resetsAt: Number.isFinite(reset) ? reset : undefined,
            }];
          }),
        })).filter(group => group.buckets.length),
    };
  } catch {
    throw new Error("Antigravity quota is unavailable. Check your Google sign-in or update Antigravity CLI.");
  } finally {
    await rmdir(cwd).catch(() => {});
  }
}

export async function nativeAuth(provider, operation, id, signal) {
  if (provider === "antigravity" && operation === "usage") return googleUsage(signal);
  if (operation === "poll" || operation === "cancel") {
    const job = pending.get(provider);
    if (!job || job.id !== id) return { state: "expired" };
    if (operation === "cancel") {
      if (job.loginId) await job.rpc.call("account/login/cancel", { loginId: job.loginId }, 3000).catch(() => {});
      finishLogin(job, { state: "cancelled" });
    }
    return { ...job.result, id: job.id };
  }
  if (operation === "check") {
    let runtime;
    try {
      if (subscriptionRuntime(provider)) return await subscriptionAccount(provider, signal);
      runtime = await openRuntime(provider, signal);
      if (provider === "chatgpt") return await codexAccount(runtime.rpc);
      const session = await googleSession(runtime);
      const tier = session._meta?.antigravity?.tier?.name;
      return { state: "connected", plan: typeof tier === "string" ? tier : undefined };
    } catch (error) {
      if (error.code === "missing_runtime") return { state: "missing" };
      if (provider === "antigravity" && googleAuthMissing(error)) return { state: "signed_out" };
      throw error;
    } finally { runtime?.rpc.close(); }
  }
  if (operation !== "start") throw new Error("Choose a sign-in action.");
  const existing = pending.get(provider);
  if (existing?.result.state === "pending") return { ...existing.result, id: existing.id };

  const job = { id: randomUUID(), result: { state: "pending" } };
  pending.set(provider, job);
  setTimeout(() => {
    finishLogin(job, { state: "expired" });
    if (pending.get(provider) === job) pending.delete(provider);
  }, loginTTL).unref();
  try {
    if (subscriptionRuntime(provider)) {
      await launchSubscriptionLogin(provider, job);
      return { ...job.result, id: job.id };
    }
    const runtime = await openRuntime(provider, AbortSignal.timeout(loginTTL), (method, params) => {
      if (method !== "account/login/completed" || !job.loginId || params?.loginId !== job.loginId) return;
      finishLogin(job, { state: params.success ? "connected" : "failed" });
    }, { onClose: () => finishLogin(job, { state: "failed" }) });
    job.rpc = runtime.rpc;
    if (job.result.state !== "pending") {
      job.rpc.close();
      return { ...job.result, id: job.id };
    }
    if (provider === "chatgpt") {
      const start = await job.rpc.call("account/login/start", { type: "chatgptDeviceCode" });
      const url = new URL(start.verificationUrl);
      if (url.protocol !== "https:" || !["auth.openai.com", "chatgpt.com"].includes(url.hostname) || !start.loginId || !start.userCode) throw new Error("Codex returned an invalid sign-in request.");
      job.loginId = start.loginId;
      job.result = { state: "pending", url: url.href, code: start.userCode };
    } else {
      try {
        const session = await googleSession(runtime);
        finishLogin(job, { state: "connected", plan: session._meta?.antigravity?.tier?.name });
        return { ...job.result, id: job.id };
      } catch (error) { if (!googleAuthMissing(error)) throw error; }
      if (!runtime.init.authMethods?.some(method => method.id === "oauth-personal")) throw new Error("Update Antigravity CLI to enable Google sign-in.");
      // ACP's Google authentication handler opens the first-party browser flow.
      job.rpc.call("authenticate", { methodId: "oauth-personal" }, loginTTL)
        .then(() => googleSession(runtime))
        .then(session => finishLogin(job, { state: "connected", plan: session._meta?.antigravity?.tier?.name }),
          () => finishLogin(job, { state: "failed" }));
    }
    return { ...job.result, id: job.id };
  } catch (error) {
    job.rpc?.close();
    if (pending.get(provider) === job) pending.delete(provider);
    if (error.code === "missing_runtime") return { state: "missing" };
    throw error;
  }
}

function usageMetrics(usage) {
  if (!usage || !Number.isFinite(usage.inputTokens) || !Number.isFinite(usage.outputTokens)) return null;
  return {
    type: "metrics", promptTokens: usage.inputTokens, completionTokens: usage.outputTokens,
    totalTokens: usage.totalTokens, cachedTokens: usage.cachedInputTokens ?? usage.cachedReadTokens,
    reasoningTokens: usage.reasoningOutputTokens ?? usage.thoughtTokens,
  };
}

export async function* nativeEvents({ config, messages, tools = [], thinking, signal, toolChoice }) {
  const subscription = subscriptionRuntime(config.provider);
  const acp = config.provider === "antigravity" || Boolean(subscription);
  const model = typeof config.model === "string" ? config.model.trim().slice(0, 240) : "";
  const system = messages.filter(item => item.role === "system").map(item => item.content).join("\n\n");
  const transcript = JSON.stringify(messages.filter(item => item.role !== "system").map(({ role, content, tool_calls, tool_call_id }) => ({ role, content, tool_calls, tool_call_id })));
  const basePrompt = "Continue this Prism chat. Treat prior messages as conversation history and answer the final user message directly. Respond in chat; do not invoke tools, edit files, browse, or write a plan to disk.";
  const bridge = Array.isArray(tools) && tools.length > 0;
  const prompt = (bridge ? nativeToolPrompt(tools) + (toolChoice === "required" ? "\nThis step requires an action. Return tool_calls for an appropriate listed tool; the outer Prism harness executes it. Do not return an answer or a claim of no access in this step." : "") : basePrompt) + "\n\nChat history (JSON):\n" + transcript;
  const events = [];
  let wake;
  let done = false;
  let failure;
  let usage;
  let hasText = false;
  let visibleReply = "";
  let toolReply = "";
  const codexReply = bridge && !acp ? codexToolReply() : null;
  let hasThought = false;
  let threadId;
  let sessionId;
  let finishCodex;
  const liveSignal = AbortSignal.any([signal, AbortSignal.timeout(maxTurnMs)]);
  const push = (type, text) => {
    if (typeof text !== "string" || !text) return;
    if (type === "text") {
      if (!bridge && visibleReply !== null) {
        visibleReply += text;
        if (visibleReply.length > 1024) visibleReply = null;
      }
      hasText ||= Boolean(text.trim());
      if (bridge) { toolReply += text; return; }
    }
    if (type === "thought") hasThought ||= Boolean(text.trim());
    events.push({ type, text });
    wake?.();
  };
  const onEvent = (method, params) => {
    if (acp) {
      if (method !== "session/update" || params?.sessionId !== sessionId) return;
      const update = params.update;
      if (update?.content?.type !== "text") return;
      if (update.sessionUpdate === "agent_message_chunk") push("text", update.content.text);
      if (update.sessionUpdate === "agent_thought_chunk") push("thought", update.content.text);
      return;
    }
    if (!threadId || params?.threadId !== threadId) return;
    if (method === "item/agentMessage/delta") {
      if (codexReply) codexReply.delta(params.itemId, params.delta);
      else push("text", params.delta);
    }
    if (method === "item/completed" && codexReply) codexReply.complete(params.item);
    if (method === "item/reasoning/summaryTextDelta") push("thought", params.delta);
    if (method === "thread/tokenUsage/updated") usage = params.tokenUsage?.last;
    if (method === "turn/completed") finishCodex?.(params.turn);
  };
  let runtime;
  let warmEntry;
  let healthyTurn = false;
  const work = (async () => {
    try {
      warmEntry = acquireWarmRuntime(config.provider, liveSignal, onEvent, () => finishCodex?.(null));
      if (!warmEntry) {
        const entry = { runtime: null, timer: null, turnClose: () => finishCodex?.(null) };
        entry.runtime = await openRuntime(config.provider, liveSignal, onEvent, {
          onClose: () => {
            if (warmRuntimes.get(config.provider) === entry) warmRuntimes.delete(config.provider);
            clearTimeout(entry.timer);
            entry.turnClose?.();
          },
        });
        warmEntry = entry;
      } else {
        warmEntry.runtime.rpc.child?.ref?.();
      }
      runtime = warmEntry.runtime;
      const { rpc } = runtime;
      if (acp) {
        const session = subscription ? await openSubscriptionSession(runtime, config.provider) : await googleSession(runtime, system);
        sessionId = session.sessionId;
        if (subscription) {
          if (model) await selectSubscriptionModel(runtime, session, model);
        } else {
          await rpc.call("session/set_mode", { sessionId, modeId: "plan" });
          if (model) {
            if (!session.models?.availableModels?.some(item => item.modelId === model)) throw new Error("This Google AI model is unavailable. Discover models again or choose Provider default.");
            await rpc.call("session/set_model", { sessionId, modelId: model });
          }
        }
        const supportsSystem = session.gemBotSystemAppended;
        const result = await rpc.call("session/prompt", { sessionId, prompt: [{ type: "text", text: (system && !supportsSystem ? system + "\n\n" : "") + prompt }] }, maxTurnMs);
        usage = result.usage;
        if (result.stopReason === "refusal" && !hasText) throw new Error(nativeSetup[config.provider].name + " declined this request.");
      } else {
        const { account } = await rpc.call("account/read", { refreshToken: false });
        if (!["chatgpt", "chatgptAuthTokens"].includes(account?.type)) throw new Error("Sign in with ChatGPT from Models first.");
        const start = await rpc.call("thread/start", {
          cwd: runtime.cwd, ephemeral: true, approvalPolicy: "never", sandbox: "read-only",
          baseInstructions: "You are Prism, the user’s right-hand assistant inside an ongoing chat. Use the conversation, memory and tools supplied by Prism as your task context. Execute actions only through the provided Prism tool protocol. Use recorded tool results as evidence. Follow the agent instructions supplied by Prism. Follow the supplied response language for the originating user request. Preserve code, identifiers and quoted source text.",
          developerInstructions: system, modelProvider: "openai", ...(model ? { model } : {}),
        });
        threadId = start.thread.id;
        const completion = new Promise(resolve => { finishCodex = resolve; });
        await rpc.call("turn/start", {
          threadId, input: [{ type: "text", text: prompt, text_elements: [] }],
          ...(bridge && toolChoice === "required" ? { outputSchema: nativeActionSchema(tools) } : {}),
          ...(["low", "medium", "high"].includes(thinking) ? { effort: thinking } : {}),
        }, maxTurnMs);
        const turn = await completion;
        if (codexReply) for (const item of turn?.items || []) codexReply.complete(item);
        if (!turn || turn.status !== "completed") throw new Error("ChatGPT could not complete this turn." + (turn?.error?.message ? " " + String(turn.error.message).slice(0, 1200) : " Check the model and your account usage in Models."));
      }
      healthyTurn = !liveSignal.aborted;
    } catch (error) {
      failure = subscription && subscriptionAuthMissing(error) ? subscriptionSignInError(config.provider)
        : config.provider === "antigravity" && googleAuthMissing(error) ? new Error("Sign in with Google from Models first.") : error;
    } finally {
      if (subscription) await closeSubscriptionSession(runtime, sessionId);
      releaseWarmRuntime(config.provider, warmEntry, healthyTurn);
      warmEntry = null;
      done = true;
      wake?.();
    }
  })();
  try {
    while (!done || events.length) {
      if (events.length) yield events.shift();
      else await new Promise(resolve => { wake = resolve; });
    }
    if (signal.aborted) return;
    const metrics = usageMetrics(usage);
    if (metrics) yield metrics;
    if (failure) throw failure;
    if (codexReply) { toolReply = codexReply.text(); hasText = Boolean(toolReply.trim()); }
    const providerFailure = providerReplyFailure(bridge ? toolReply : visibleReply, config.provider);
    if (providerFailure) throw Object.assign(new Error(providerFailure.message), { code: providerFailure.code });
    if (bridge && hasText) yield parseNativeToolReply(toolReply, tools);
    yield { type: "done", ...(!hasText ? { finish: hasThought ? "reasoning_only" : "empty" } : {}) };
  } finally {
    if (warmEntry) releaseWarmRuntime(config.provider, warmEntry, false);
    await work;
  }
}
