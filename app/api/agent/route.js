import { appConnections } from "../../../lib/app-connections.mjs";
import { zcodeModels, zcodeEvents } from "../../../lib/zcode-models.mjs";
import { modelCredentialAction } from "../../../lib/model-credentials.mjs";
import { visionImages } from "../../../lib/chat-image.mjs";
import { contextProfile } from "../../../lib/context-profile.mjs";
import { streamCompatible } from "../../../lib/compatible-stream.mjs";
import { preserveReasoning } from "../../../lib/compatible-model.mjs";
import { wellFormedPayload } from "../../../lib/unicode-text.mjs";
import { providerHttpError } from "../../../lib/provider-failure.mjs";
import { documentText, makeSpreadsheet } from "../../../lib/document-work";
import { queryTables } from "../../../lib/table-analysis";
import { readPublicSource, searchWeb } from "../../../lib/public-research";
import { makePdf } from "../../../lib/pdf-export";
import { nativeAuth, nativeEvents, nativeModels } from "../../../lib/native-models.mjs";
import { openCodeEvents, openCodeModels } from "../../../lib/opencode-models.mjs";
import { nativeProvider } from "../../../lib/native-provider-config.mjs";
import { deviceOAuth } from "../../../lib/device-oauth";
import { exchangeRouterCode, routerGeneration, routerUsage } from "../../../lib/openrouter-auth";
import { openRouterUrl } from "../../../lib/model-connections";
import { isRouterReference, resolveRouterReference, routerCredentialAction, saveRouterCredential, supportsSavedRouterAuth } from "../../../lib/router-credentials.mjs";
import { claudeCodeAccount, claudeCodeEvents } from "../../../lib/claude-code.mjs";
import { claudePayload, claudeStream, claudeRateLimits } from "../../../lib/claude.mjs";
import { artexAction } from "../../../lib/artex";
import { harnessEvalAction } from "../../../lib/harness-eval";
import { runCenterAction } from "../../../lib/run-center";
import { localProjectAction } from "../../../lib/local-project";
import { builtinTools } from "../../../lib/tool-catalog";
import { timingSafeEqual } from "node:crypto";
import { invokeBuiltin, invokeConnector, listModels, listModelCatalog, mcpRequest, providerFetch, readLimit, serviceFetch } from "../../../lib/server-tools";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const loopback = new Set(["127.0.0.1", "localhost", "[::1]"]);
const maxRequestBytes = 2_000_000;
const anthropicModelCache = new Map();
const anthropicCacheTtlMs = 15 * 60 * 1000;

function equals(value, secret) {
  if (!value || !secret) return false;
  const received = Buffer.from(value);
  const expected = Buffer.from(secret);
  return received.length === expected.length && timingSafeEqual(received, expected);
}

function authenticate(request) {
  const host = request.headers.get("host");
  const origin = request.headers.get("origin");
  const site = request.headers.get("sec-fetch-site");
  if (site === "cross-site") return { ok: false };
  if (origin) {
    try { if (new URL(origin).host !== host) return { ok: false }; }
    catch { return { ok: false }; }
  }
  if (process.env.PRISM_DESKTOP_SECRET) return { ok: equals(request.headers.get("x-prism-desktop"), process.env.PRISM_DESKTOP_SECRET), local: true };
  if (process.env.PRISM_REMOTE === "1") return { ok: equals(request.headers.get("x-prism-access"), process.env.PRISM_ACCESS_TOKEN), local: false };
  return { ok: loopback.has(new URL("http://" + host).hostname), local: true };
}

async function resolveModelCredential(config, local, signal) {
  if (!isRouterReference(config?.key)) return config;
  if (config.provider !== "openrouter" || config.auth !== "oauth" || config.url?.replace(/\/$/, "") !== openRouterUrl) {
    throw new Error("Use saved OpenRouter credentials with the official OpenRouter endpoint.");
  }
  return { ...config, key: await resolveRouterReference(config.key, local, signal) };
}

function localCredentialAccess(request, access) {
  const site = request.headers.get("sec-fetch-site");
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  return access.local && (!origin || origin === "http://" + host || origin === "https://" + host) &&
    (!site || (site === "same-origin" && Boolean(origin)));
}

function demoReply(messages) {
  const latest = messages.filter(message => message.role === "user").at(-1)?.content || "";
  if (/[ก-๙]/.test(latest)) return "นี่คือ **โหมดเดโม** สำหรับลองใช้หน้าตาและประวัติแชต\n\nเลือก **Models** แล้วเชื่อม Strata หรือผู้ให้บริการ API เพื่อให้โมเดลตอบคำถามนี้จริง";
  return "You're in **Demo mode**. Your message is saved in this chat.\n\nOpen **Models** to connect Strata or a compatible provider, then send your prompt to a live model.";
}


function toWireMessages(messages, provider, config = { provider }) {
  if (!Array.isArray(messages) || !messages.length || messages.length > (contextProfile(config).expanded ? 512 : 160)) throw new Error("The chat history is too long or missing.");
  return messages.map(({ role, content, tool_calls, tool_call_id, reasoning_content, claudeContent, images }) => {
    if (!["system", "assistant", "user", "tool"].includes(role)) throw new Error("Invalid message role.");
    return { role, content: typeof content === "string" ? content : null, ...(role === "user" && images !== undefined ? { images: visionImages(images) } : {}), ...(role === "assistant" && tool_calls?.length ? { tool_calls } : {}), ...(role === "assistant" && preserveReasoning(config) && typeof reasoning_content === "string" ? { reasoning_content } : {}), ...(role === "assistant" && (provider === "anthropic" || provider === "zcode") && Array.isArray(claudeContent) ? { claudeContent } : {}), ...(role === "tool" ? { tool_call_id } : {}) };
  });
}

async function* chunks(response) {
  if (!(response.headers.get("content-type") || "").includes("text/event-stream")) {
    const payload = await response.json();
    yield payload;
    return;
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop();
      for (const line of lines) {
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (!data) continue;
        if (data === "[DONE]") return;
        const packet = JSON.parse(data);
        if (packet.error) throw new Error("The provider interrupted the response. Check the model and account limits.");
        yield packet;
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

function streamChat(body, local, signal) {
  body = { ...body, messages: wellFormedPayload(body.messages), tools: wellFormedPayload(body.tools) };
  const config = body.config || {};
  const messages = toWireMessages(body.messages, config.provider, config);
  if (nativeProvider(config.provider) && !local) throw new Error("Account connections are available only on this computer.");
  if (config.provider !== "demo" && !nativeProvider(config.provider) && !config.model) throw new Error("Select a model in Models first.");
  const encoder = new TextEncoder();
  const cancellation = new AbortController();
  const upstreamSignal = AbortSignal.any([signal, cancellation.signal]);
  const events = chatEvents(body, config, messages, local, upstreamSignal);
  const output = new ReadableStream({
    async pull(controller) {
      const { value, done } = await events.next();
      if (cancellation.signal.aborted) return;
      if (done) controller.close();
      else controller.enqueue(encoder.encode(JSON.stringify(value) + "\n"));
    },
    async cancel(reason) {
      cancellation.abort(reason);
      await events.return();
    },
  });
  return new Response(output, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" } });
}

async function* chatEvents(body, config, messages, local, signal) {
  let hasOutput = false;
  let hasThought = false;
  try {
    if (messages.some(message => message.images?.length) && (nativeProvider(config.provider) || config.provider === "demo")) {
      throw new Error("This connection cannot send images. Choose a vision-capable Compatible API model or Claude API.");
    }
    if (isRouterReference(config.key)) config = await resolveModelCredential(config, local, signal);
    if (config.provider === "opencode") {
      yield* openCodeEvents({config,messages,tools:Array.isArray(body.tools) ? body.tools.slice(0,64) : [],toolChoice:body.toolChoice,signal});
      return;
    }
    if (config.provider === "zcode") {
      yield* zcodeEvents({config,messages,tools:Array.isArray(body.tools)?body.tools.slice(0,64):[],signal,reasoningEffort:body.reasoningEffort,maxOutputTokens:body.maxOutputTokens,toolChoice:body.toolChoice});
      return;
    }
    if (config.provider === "claude-code") {
      yield* claudeCodeEvents({ config, messages, tools: Array.isArray(body.tools) ? body.tools.slice(0, 64) : [], signal, thinking: body.reasoningEffort, toolChoice: body.toolChoice });
      return;
    }
    if (nativeProvider(config.provider)) {
      yield* nativeEvents({ config, messages, tools: Array.isArray(body.tools) ? body.tools.slice(0, 64) : [], thinking: body.reasoningEffort, signal, toolChoice: body.toolChoice });
      return;
    }
    if (config.provider === "anthropic") {
      const cacheKey = (config.url || "") + "::" + config.model;
      let cachedMaxTokens = anthropicModelCache.get(cacheKey);
      if (!cachedMaxTokens || cachedMaxTokens.expiresAt < Date.now()) {
        const modelResponse = await providerFetch(config, "models/" + encodeURIComponent(config.model), local, { signal });
        if (!modelResponse.ok) throw new Error("Claude could not load the selected model (HTTP " + modelResponse.status + "). Check your API key and model access in Models.");
        const model = JSON.parse(await readLimit(modelResponse));
        cachedMaxTokens = { maxTokens: model.max_tokens ?? 4096, expiresAt: Date.now() + anthropicCacheTtlMs };
        anthropicModelCache.set(cacheKey, cachedMaxTokens);
        if (anthropicModelCache.size > 64) anthropicModelCache.delete(anthropicModelCache.keys().next().value);
      }
      const tools = Array.isArray(body.tools) ? body.tools.slice(0, 64) : [];
      const payload = claudePayload({ model: config.model, messages, tools, maxTokens: cachedMaxTokens.maxTokens });
      const response = await providerFetch(config, "messages", local, { method: "POST", signal, body: JSON.stringify(payload) });
      const rateLimits = claudeRateLimits(response.headers);
      if (rateLimits.length) yield { type: "metrics", claudeQuota: { limits: rateLimits, observedAt: Date.now() } };
      if (!response.ok) throw new Error("Claude returned HTTP " + response.status + ". Check your API key, Claude Console credits, and model access.");
      yield* claudeStream(chunks(response));
      return;
    }
    if (config.provider === "demo") {
      const reply = demoReply(messages);
      for (const part of reply.match(/.{1,10}|\n/gus) || []) {
        if (signal.aborted) break;
        yield { type: "text", text: part };
        await new Promise(resolve => setTimeout(resolve, 13));
      }
    } else {
      const providerMessages = messages.map(({ images, ...message }) => images?.length ? {
        ...message,
        content: [{ type: "text", text: message.content || "" }, ...images.map(url => ({ type: "image_url", image_url: { url } }))],
      } : message);
      yield* streamCompatible({config,messages:providerMessages,tools:Array.isArray(body.tools)?body.tools:[],reasoningEffort:body.reasoningEffort,toolChoice:body.toolChoice,allowTextOnly:body.allowTextOnly,maxOutputTokens:body.maxOutputTokens,signal,
        requestCompletion:payload=>providerFetch(config,"chat/completions",local,{method:"POST",signal,body:JSON.stringify(payload)}),
        getGeneration:id=>routerGeneration(config,id,signal)});
      return;
    }
    yield { type: "done" };
  } catch (error) {
    if (signal.aborted) return;
    const offline = config.provider === "strata" && error.message === "fetch failed";
    yield { type: "error", error: offline ? "Cannot reach Strata. Check that Strata is running and the base URL in Models is correct." : error.message };
  }
}

export async function GET(request) {
  if (process.env.PRISM_DESKTOP_SECRET && !equals(request.headers.get("x-prism-desktop"), process.env.PRISM_DESKTOP_SECRET)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  return Response.json({ app: "prism-agent-studio", status: "ready" }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request) {
  try {
    const access = authenticate(request);
    if (!access.ok) return Response.json({ error: "Access denied. For a remote deployment, enter your workspace access token in Settings." }, { status: 403 });
    if ((request.headers.get("content-type") || "").startsWith("application/octet-stream")) {
      const name = new URL(request.url).searchParams.get("document") || "";
      if (!/\.(pdf|docx|xlsx)$/i.test(name)) throw new Error("Choose a PDF, DOCX or XLSX file.");
      if (Number(request.headers.get("content-length")) > 5_000_000) throw new Error("Choose a document up to 5 MB.");
      const reader = request.body?.getReader();
      if (!reader) throw new Error("Choose a document.");
      let size = 0;
      const chunks = [];
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          size += value.length;
          if (size > 5_000_000) throw new Error("Choose a document up to 5 MB.");
          chunks.push(Buffer.from(value));
        }
      } finally { await reader.cancel().catch(() => {}); }
      return Response.json({ text: await documentText(name, Buffer.concat(chunks), AbortSignal.any([request.signal, AbortSignal.timeout(55000)])) });
    }
    if (!(request.headers.get("content-type") || "").startsWith("application/json")) {
      return Response.json({ error: "Expected application/json." }, { status: 415 });
    }
    const raw = await readLimit(request, access.local ? 8_000_000 : maxRequestBytes);
    const body = JSON.parse(raw);
    if (raw.length > maxRequestBytes / 3 && Buffer.byteLength(raw) > maxRequestBytes &&
      !(access.local && body.action === "run_center" && body.operation === "start" &&
        [body.config, ...(Array.isArray(body.responders) ? body.responders.slice(0, 4).map(item => item?.config) : [])]
          .some(config => contextProfile(config || {}).expanded))) {
      throw new Error("This workspace request is too large.");
    }
    if (["run_center", "harness_eval"].includes(body.action)) {
      const site = request.headers.get("sec-fetch-site");
      const origin = request.headers.get("origin");
      const host = request.headers.get("host");
      if (!access.local || (origin && origin !== "http://" + host && origin !== "https://" + host) ||
        (site && (site !== "same-origin" || !origin))) {
        return Response.json({ error: "Run Center is available from Prism on this computer." }, { status: 403 });
      }
      const modelApi = async (data, signal) => {
        if (data.action === "chat") return streamChat(data, true, signal);
        if (!["invoke", "query_tables", "export_document"].includes(data.action)) throw new Error("This operation is unavailable in Run Center.");
        const headers = { "Content-Type": "application/json", host: request.headers.get("host") };
        if (process.env.PRISM_DESKTOP_SECRET) headers["x-prism-desktop"] = process.env.PRISM_DESKTOP_SECRET;
        const response = await POST(new Request(request.url, { method: "POST", headers, body: JSON.stringify(data), signal }));
        const value = await response.json();
        if (!response.ok) throw new Error(value.error || "The tool request failed.");
        return value;
      };
      const result = body.action === "harness_eval" ? harnessEvalAction(body.operation, modelApi) : await runCenterAction(body, modelApi, request.signal);
      if (result instanceof Response) return result;
      return Response.json(result, { headers: { "Cache-Control": "no-store" } });
    }
    if (body.action === "model_credentials") {
      if (!localCredentialAccess(request, access)) return Response.json({ error: "Manage saved model keys from GemBot on this computer." }, { status: 403, headers: { "Cache-Control": "no-store" } });
      return Response.json(await modelCredentialAction(body, request.signal), { headers: { "Cache-Control": "no-store" } });
    }
    if (body.action === "app_connections") {
      if (!localCredentialAccess(request, access)) return Response.json({error:"Connect apps from GemBot on this computer."},{status:403});
      return Response.json(await appConnections.action(body,new URL(request.url).protocol+"//"+request.headers.get("host")),{headers:{"Cache-Control":"no-store"}});
    }
    const needsNative = body.action === "native_auth" || (["chat", "models"].includes(body.action) && nativeProvider(body.config?.provider));
    if (needsNative && (!access.local || (request.headers.has("sec-fetch-site") && request.headers.get("sec-fetch-site") !== "same-origin"))) {
      return Response.json({ error: "Account connections are available only from Prism on this computer." }, { status: 403 });
    }
    if (body.action === "native_auth") {
      if (body.provider === "claude-code" && body.operation === "check") {
        return Response.json(await claudeCodeAccount(request.signal), { headers: { "Cache-Control": "no-store" } });
      }
      if (!["chatgpt", "antigravity", "grok-build", "copilot"].includes(body.provider)) throw new Error("Choose a provider that supports account sign-in here.");
      return Response.json(await nativeAuth(body.provider, body.operation, body.id, request.signal), { headers: { "Cache-Control": "no-store" } });
    }
    if (body.action === "chat") return streamChat(body, access.local, request.signal);
    if (body.action === "local_work") {
      const origin = request.headers.get("origin");
      const host = request.headers.get("host");
      const site = request.headers.get("sec-fetch-site");
      if (!access.local || (origin && origin !== "http://" + host && origin !== "https://" + host) ||
        (site && site !== "same-origin") || (site && !origin)) {
        return Response.json({ error: "Local Work is available from Prism on this computer." }, { status: 403 });
      }
      const result = await localProjectAction(body, request.signal);
      return result instanceof Response ? result : Response.json(result);
    }
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(30_000)]);
    if (body.action === "query_tables") return Response.json(await queryTables(body.files, body.sql, AbortSignal.any([signal, AbortSignal.timeout(12000)])));
    if (body.action === "export_document") {
      const title = (typeof body.title === "string" ? body.title : "").trim().replace(/[^\p{L}\p{M}\p{N}._ -]/gu, "-").slice(0, 75) || "Prism report";
      if (body.format === "xlsx") return Response.json(await makeSpreadsheet(title, body.columns, body.rows));
      if (body.format === "pdf") return Response.json(await makePdf(title, body.content, signal));
      throw new Error("Choose an export format.");
    }
    if (body.action === "invoke" && !body.connector && body.tool === "search_web") return Response.json({ result: await searchWeb(body.args?.query, signal) });
    if (body.action === "invoke" && !body.connector && body.tool === "read_web_page") return Response.json({ result: await readPublicSource(body.args?.url, signal) });
    if (body.action === "device_oauth") return Response.json(await deviceOAuth(body, signal), { headers: { "Cache-Control": "no-store" } });
    if (body.action === "openrouter_credentials" || (body.action === "openrouter_oauth" && body.store)) {
      if (!localCredentialAccess(request, access)) return Response.json({ error: "Saved credentials are available only from Prism on this computer." }, { status: 403 });
      const headers = { "Cache-Control": "no-store" };
      if (body.action === "openrouter_credentials") return Response.json(await routerCredentialAction(body), { headers });
      const { key } = await exchangeRouterCode(body, signal);
      if (!supportsSavedRouterAuth) return Response.json({ key }, { headers });
      const reference = await saveRouterCredential(body.store.owner, body.store.id, key, signal);
      return Response.json({ key: reference, stored: true }, { headers });
    }
    if (body.action === "openrouter_oauth") return Response.json(await exchangeRouterCode(body, signal), { headers: { "Cache-Control": "no-store" } });
    if (body.action === "openrouter_usage") {
      const key = await resolveRouterReference(body.key, localCredentialAccess(request, access), signal);
      return Response.json(await routerUsage(key, signal), { headers: { "Cache-Control": "no-store" } });
    }
    if (body.action === "artex") return Response.json(await artexAction(body, signal));
    if (body.action === "models" && body.config?.provider === "opencode") return Response.json(await openCodeModels(signal), {headers:{"Cache-Control":"no-store"}});
    if (body.action === "models" && body.config?.provider === "claude-code") return Response.json({ models: [] }, { headers: { "Cache-Control": "no-store" } });
    if (body.action === "models" && body.config?.provider === "zcode") return Response.json(await zcodeModels(signal), {headers:{"Cache-Control":"no-store"}});
    if (body.action === "models") return Response.json(nativeProvider(body.config?.provider) ? {models:await nativeModels(body.config.provider,signal)} : await listModelCatalog(isRouterReference(body.config?.key) ? await resolveModelCredential(body.config, localCredentialAccess(request, access), signal) : body.config, access.local, signal));
    if (body.connector?.transport === "stdio" && !localCredentialAccess(request, access)) {
      return Response.json({ error: "Open local MCP connections from GemBot on this computer." }, {status:403});
    }
    if (body.action === "discover") {
      if (body.connector?.type !== "mcp") throw new Error("Select an MCP connector.");
      return Response.json(await mcpRequest(body.connector, "tools/list", undefined, access.local, signal));
    }
    if (body.action === "invoke" && body.tool === "search_knowledge" && !body.connector) {
      const query = String(body.args?.query || "").trim().slice(0, 300);
      if (!query) throw new Error("Enter a search query.");
      const language = body.args?.language === "th" ? "th" : "en";
      const url = new URL("https://" + language + ".wikipedia.org/w/api.php");
      url.search = new URLSearchParams({ action: "query", list: "search", srsearch: query, format: "json", srlimit: "6" }).toString();
      const upstream = await serviceFetch(url, { signal, headers: { "User-Agent": "PrismAgentStudio/2.0 (user-initiated knowledge search)" } });
      if (!upstream.ok) throw new Error("Wikipedia returned HTTP " + upstream.status + ".");
      const data = JSON.parse(await readLimit(upstream));
      return Response.json({ result: (data.query?.search || []).map(item => ({ title: item.title, snippet: item.snippet.replace(/<[^>]*>/g, ""), url: "https://" + language + ".wikipedia.org/?curid=" + item.pageid })) });
    }
    if (body.action === "invoke") {
      const args = body.args;
      if (!args || typeof args !== "object" || Array.isArray(args)) throw new Error("Tool arguments must be a JSON object.");
      const result = body.connector
        ? await invokeConnector(body.connector, body.tool, args, access.local, signal)
        : invokeBuiltin(builtinTools.find(tool => tool.name === body.tool)?.name, args);
      const serialized = JSON.stringify(result);
      return Response.json({ result: serialized.length > 24_000 ? { truncated: true, text: serialized.slice(0, 24_000) } : result });
    }
    throw new Error("Unknown workspace action.");
  } catch (error) {
    return Response.json({ error: error.message || "The workspace request failed." }, { status: 400 });
  }
}
