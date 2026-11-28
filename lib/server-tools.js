import { claudeUrl } from "./catalog";
import { huggingFaceUrl, openRouterUrl } from "./model-connections";
import { fetch } from "undici";
import { appConnections } from "./app-connections.mjs";

export function invokeBuiltin(name, args) {
  if (name === "current_time") {
    return { now: new Intl.DateTimeFormat("en", { dateStyle: "full", timeStyle: "long", timeZone: args.timezone || "UTC" }).format(new Date()) };
  }
  if (name !== "calculate") throw new Error("Unknown tool.");
  const { a, b, operation } = args;
  if (!Number.isFinite(a) || !Number.isFinite(b)) throw new Error("The calculator needs two finite numbers.");
  const operations = { add: () => a + b, subtract: () => a - b, multiply: () => a * b, divide: () => a / b, power: () => a ** b, modulo: () => a % b };
  if (!Object.hasOwn(operations, operation)) throw new Error("Unknown arithmetic operation.");
  const result = operations[operation]();
  if (!Number.isFinite(result)) throw new Error("The result is undefined or outside the calculator range.");
  return { result };
}

export async function readLimit(response, limit = 2_000_000) {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let content = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) return content + decoder.decode();
      size += value.byteLength;
      if (size > limit) throw new Error("The connected service returned too much data.");
      content += decoder.decode(value, { stream: true });
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

export function validateUrl(value, local) {
  let url;
  try { url = new URL(value); } catch { throw new Error("Enter a valid service URL."); }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.hash) {
    throw new Error("Use an HTTP or HTTPS URL without credentials or a fragment.");
  }
  if (!local) {
    const defaults = ["https://api.openai.com", "https://api.anthropic.com", "https://openrouter.ai", "https://generativelanguage.googleapis.com", "https://api.groq.com", "https://router.huggingface.co"];
    const origins = (process.env.PRISM_ALLOWED_ORIGINS || "").split(",").map(value => value.trim());
    if (!defaults.concat(origins).includes(url.origin)) throw new Error("The server operator must allow this service origin.");
  }
  return url;
}

export function serviceFetch(url, options = {}) {
  return fetch(url, { ...options, redirect: "error" });
}

function messageForStatus(label, response) {
  return label + " returned HTTP " + response.status + ". Check the URL, credentials and model permissions.";
}

export function providerFetch(config, endpoint, local, options) {
  const claude = config.provider === "anthropic";
  const url = validateUrl(claude ? claudeUrl : config.url, local);
  if (claude && !config.key?.trim()) throw new Error("Enter your Claude Console API key in Models.");
  if (config.auth === "oauth") {
    const base = url.href.replace(/\/$/, "");
    const valid = config.provider === "openrouter" ? base === openRouterUrl : config.provider === "huggingface" ? base === huggingFaceUrl :
      config.provider === "azure" && /^https:\/\/[a-z\d-]+\.(?:openai\.azure\.com|services\.ai\.azure\.com)\/openai\/v1$/i.test(base);
    if (!valid) throw new Error("Use the official inference endpoint for this OAuth connection.");
    if (!config.key) throw new Error("Reconnect this OAuth account from Models.");
  }
  if (url.search) throw new Error("The model base URL cannot include query parameters.");
  url.pathname = url.pathname.replace(/\/$/, "") + "/" + endpoint;
  const headers = { "Content-Type": "application/json" };
  if (config.key) headers.Authorization = "Bearer " + (claude ? config.key.trim() : config.key);
  if (claude) headers["anthropic-version"] = "2023-06-01";
  return serviceFetch(url, { ...options, headers });
}

export async function listModels(config, local, signal) {
  return (await listModelCatalog(config, local, signal)).models;
}
export async function listModelCatalog(config, local, signal) {
  const response = await providerFetch(config, "models", local, { signal });
  if (!response.ok) throw new Error(messageForStatus("Model provider", response));
  const payload = JSON.parse(await readLimit(response));
  if (!Array.isArray(payload.data)) throw new Error("The provider did not return a compatible model list.");
  const items=payload.data.filter(item=>typeof item?.id==='string').slice(0,2000);
  return {models:items.map(item=>item.id).sort(),modelDetails:items.map(item=>{
    const reasoning=item.reasoning;
    const context = [item.context_window, item.context_length, item.top_provider?.context_length, item.inputTokenLimit, item.max_context_length]
      .filter(value => Number.isSafeInteger(value) && value >= 1024 && value <= 16_777_216);
    const efforts=Array.isArray(reasoning?.openai_efforts)?reasoning.openai_efforts:Array.isArray(reasoning?.efforts)?reasoning.efforts.map(row=>row?.id):[];
    return {id:item.id,name:typeof item.name==='string'?item.name.slice(0,200):item.id,provider:config.provider,context:context.length ? Math.min(...context) : undefined,reasoning:reasoning&&typeof reasoning==='object'?{protocol:Array.isArray(reasoning.openai_efforts)?'effort':undefined,efforts:[...new Set(efforts.filter(value=>['none','disabled','minimal','low','medium','high','xhigh','max'].includes(value)))],default:typeof reasoning.default==='string'?reasoning.default:undefined}:undefined};
  })};
}

function decodeRpc(value, id) {
  const response = Array.isArray(value) ? value.find(item => item.id === id) : value;
  if (!response || response.id !== id) return null;
  if (response.error) throw new Error("MCP request failed (code " + response.error.code + ").");
  return response.result ?? {};
}

async function readRpc(response, id) {
  if (!(response.headers.get("content-type") || "").includes("text/event-stream")) {
    return decodeRpc(JSON.parse(await readLimit(response)), id);
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 2_000_000) throw new Error("The MCP response exceeded the size limit.");
      buffer += decoder.decode(value, { stream: true });
      const events = buffer.split(/\r?\n\r?\n/);
      buffer = events.pop();
      for (const event of events) {
        const data = event.split(/\r?\n/).filter(line => line.startsWith("data:")).map(line => line.slice(5).trim()).join("\n");
        if (!data) continue;
        const result = decodeRpc(JSON.parse(data), id);
        if (result !== null) return result;
      }
    }
    return null;
  } finally {
    await reader.cancel().catch(() => {});
  }
}

export async function mcpRequest(connector, method, params, local, signal) {
  if (connector.transport === "stdio") {
    if (!local) throw new Error("Local MCP servers require GemBot Desktop.");
    const { stdioRequest } = await import("./stdio-mcp.mjs");
    return stdioRequest(connector.serverId, method, params, signal);
  }
  const url = validateUrl(connector.url, local);
  let version = connector.protocol === "2026-07-28" ? "2026-07-28" : "2025-11-25";
  let session;
  async function send(method, params, notify = false) {
    const id = notify ? undefined : crypto.randomUUID();
    const headers = { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "MCP-Protocol-Version": version };
    if (version === "2026-07-28") {
      headers["Mcp-Method"] = method;
      if (params?.name) headers["Mcp-Name"] = params.name;
    }
    if (connector.key) headers.Authorization = "Bearer " + connector.key;
    if (session) headers["Mcp-Session-Id"] = session;
    const response = await serviceFetch(url, { method: "POST", headers, body: JSON.stringify({ jsonrpc: "2.0", id, method, params }), signal });
    if (!response.ok) throw new Error(messageForStatus("MCP server", response));
    session ||= response.headers.get("Mcp-Session-Id");
    if (notify) return;
    const result = await readRpc(response, id);
    if (!result) throw new Error("The MCP server did not return a matching response.");
    return result;
  }
  try {
    if (version !== "2026-07-28") {
      const result = await send("initialize", { protocolVersion: version, capabilities: {}, clientInfo: { name: "Prism Agent Studio", version: "1.0.0" } });
      version = result.protocolVersion || version;
      await send("notifications/initialized", undefined, true);
    }
    if (method !== "tools/list") return await send(method, params);
    const tools = [];
    let cursor;
    do {
      const page = await send("tools/list", cursor ? { cursor } : {});
      tools.push(...(page.tools || []));
      if (page.nextCursor === cursor) break;
      cursor = page.nextCursor;
    } while (cursor && tools.length < 64);
    return { tools: tools.slice(0, 64) };
  } finally {
    if (session && !signal.aborted) {
      const headers = { "MCP-Protocol-Version": version, "Mcp-Session-Id": session };
      if (connector.key) headers.Authorization = "Bearer " + connector.key;
      await serviceFetch(url, { method: "DELETE", headers, signal: AbortSignal.timeout(1500) }).then(response => response.body?.cancel()).catch(() => {});
    }
  }
}

export async function invokeConnector(connector, tool, args, local, signal) {
  if (connector.type === "app") {
    if (!local) throw new Error("App connections are available only on this computer.");
    return appConnections.invoke(connector, tool, args, signal);
  }
  if (connector.type === "mcp") return mcpRequest(connector, "tools/call", { name: tool, arguments: args }, local, signal);
  if (connector.type !== "webhook") throw new Error("Unknown connector.");
  const url = validateUrl(connector.url, local);
  const headers = { "Content-Type": "application/json" };
  if (connector.key) headers.Authorization = "Bearer " + connector.key;
  const response = await serviceFetch(url, { method: "POST", headers, body: JSON.stringify(args), signal });
  if (!response.ok) throw new Error(messageForStatus("Webhook", response));
  return { status: response.status, body: (await readLimit(response, 120_000)).slice(0, 16_000) };
}
