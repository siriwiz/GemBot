import { randomUUID } from "node:crypto";
import { runOpenCodeCLI } from "./opencode-runtime.mjs";
export { openCodeExecutable, runOpenCodeCLI } from "./opencode-runtime.mjs";
import { openCodeACPEvents } from "./opencode-acp.mjs";

const maxBodyBytes = 4_000_000;
export function localOpenCodeOrigin(value) {
  let url;
  try { url = new URL(value); } catch { throw new Error("OpenCode did not return a valid local server address."); }
  if (url.protocol !== "http:" || !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) || url.username || url.password || url.search || url.hash || url.pathname !== "/") {
    throw new Error("OpenCode Desktop must use its local HTTP server on this computer.");
  }
  return url.origin;
}

async function readJSON(response) {
  if (!(response.headers.get("content-type") || "").includes("application/json")) {
    await response.body?.cancel();
    throw new Error("OpenCode returned a web page instead of model data. Reconnect OpenCode Desktop in Models.");
  }
  const reader = response.body?.getReader();
  if (!reader) throw new Error("OpenCode returned an empty API response.");
  const decoder = new TextDecoder();let text = "", size = 0;
  try {
    for (;;) {
      const {done,value} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBodyBytes) throw new Error("OpenCode returned too much response data.");
      text += decoder.decode(value, {stream:true});
    }
  } finally { await reader.cancel().catch(() => {}); }
  try { return JSON.parse(text + decoder.decode()); }
  catch { throw new Error("OpenCode returned invalid model data."); }
}

export function openCodeModelRef(model) {
  if (!model) return undefined;
  if (typeof model !== "string" || model.length > 240 || /[\r\n\u0000]/.test(model)) throw new Error("Choose an OpenCode model from Discover models.");
  const slash = model.indexOf("/");
  if (slash < 1 || slash === model.length-1) throw new Error("OpenCode models use provider/model, for example opencode/model-name.");
  return { providerID:model.slice(0,slash), id:model.slice(slash+1) };
}

// Standard OpenCode pairing issues a new local client session. No password files,
// provider API keys, cookies or account credentials are read or exported by Prism.
export function createOpenCodeClient({ cli = runOpenCodeCLI, request = fetch, clock = Date.now } = {}) {
  let session, pairing;
  async function connect(signal) {
    if (session && session.expires > clock()) return session;
    if (pairing) return await pairing;
    pairing = (async () => {
      const info = await cli(["get", "/api/info"], signal);
      if (!/^2\./.test(info?.version || "")) throw new Error("This connector requires OpenCode Desktop 2.x.");
      const origin = (info.urls || []).map(url => { try { return localOpenCodeOrigin(url); } catch { return null; } }).find(Boolean);
      if (!origin) throw new Error("OpenCode Desktop has no local HTTP server address.");
      const pair = await cli(["post", "/api/pair"], signal);
      if (typeof pair.code !== "string" || !pair.code || pair.code.length > 2048) throw new Error("OpenCode could not create a local pairing link.");
      const response = await request(origin + "/auth/connect/" + encodeURIComponent(pair.code), { signal, redirect:"error", headers:{Accept:"application/json"} });
      if (!response.ok) { await response.body?.cancel();throw new Error("OpenCode pairing expired. Connect again in Models."); }
      const value = await readJSON(response);
      if (typeof value.token !== "string" || value.token.length < 8 || value.token.length > 16000 || /[\r\n]/.test(value.token)) throw new Error("OpenCode did not issue a valid client session.");
      session = { origin, token:value.token, version:info.version, expires:clock()+12*60*60*1000 };
      return session;
    })();
    try { return await pairing; } finally { pairing = undefined; }
  }
  async function api(route, body, signal, method) {
    for (let attempt=0;attempt<2;attempt++) {
      signal?.throwIfAborted();
      const active = await connect(signal);
      let response;
      try {
        response = await request(active.origin + route, { method:method || (body === undefined ? "GET" : "POST"), redirect:"error", signal,
          headers:{Accept:"application/json",Authorization:"Basic "+Buffer.from("opencode:"+active.token).toString("base64"),...(body === undefined ? {} : {"Content-Type":"application/json"})},
          ...(body === undefined ? {} : {body:JSON.stringify(body)}),
        });
      } catch (error) {
        // A failed POST might already be generating. Never replay it automatically.
        if (body === undefined) session = undefined;
        signal?.throwIfAborted();
        throw new Error("OpenCode Desktop is unavailable. Open the app and reconnect in Models.");
      }
      if (response.status === 401 && attempt === 0) { await response.body?.cancel();if (session === active) session = undefined;continue; }
      if (!response.ok) {
        const errorData = await readJSON(response).catch(() => ({}));
        const message = typeof errorData.message === "string" ? errorData.message : "";
        const safe = message && !/api.?key|authorization|access.?token|bearer|password|cookie|secret|sk-[\w-]+/i.test(message) ? message.slice(0,450).replace(/[\r\n]+/g," ") : "";
        throw new Error(response.status === 401 ? "OpenCode rejected this client session. Reconnect in Models." : "OpenCode returned HTTP "+response.status+". " + (safe || "Check that the selected model is enabled and signed in inside OpenCode Desktop."));
      }
      return { data:response.status === 204 ? null : await readJSON(response), server:{version:active.version,url:active.origin} };
    }
  }
  return {
    async models(signal) {
      const {data,server} = await api("/api/model",undefined,signal);
      if (!Array.isArray(data.data)) throw new Error("OpenCode returned an unsupported model list.");
      const details = data.data.filter(model => model.enabled === true && (!model.type || model.type === "chat") && typeof model.id === "string" && typeof model.providerID === "string")
        .map(model => ({id:model.providerID+"/"+model.id,name:String(model.name||model.id).slice(0,200),provider:model.providerID,context:model.limit?.context,tools:Boolean(model.capabilities?.tools),variants:(model.variants || []).filter(item=>typeof item.id === "string").map(item=>item.id).slice(0,30)}))
        .filter(model => model.id.length <= 240).slice(0,1000);
      return { models:[...new Set(details.map(model=>model.id))], modelDetails:details, server,
        capabilities:{generation:"session-generate",streaming:false,usage:true,tools:"prism-json"} };
    },
    async generate(prompt,model,signal) {
      const ref = openCodeModelRef(model);
      const {data} = await api("/api/experimental/generate/text",{prompt,...(ref ? {model:ref} : {})},signal);
      if (typeof data.data?.text !== "string") throw new Error("OpenCode did not return assistant text.");
      return data.data.text;
    },
    async sessionGenerate(prompt,model,signal,options={}) {
      const ref = openCodeModelRef(model);
      if (ref && options.variant) {
        if (typeof options.variant !== "string" || !/^[\w.-]{1,120}$/.test(options.variant)) throw new Error("Choose an OpenCode variant from Models.");
        ref.variant = options.variant;
      }
      // Session.generate is inference only: no prompt admission or agent-loop execution.
      // All native tool permissions are denied; every action is executed by Prism.
      const created = await api("/api/session",{title:"Prism model request · "+randomUUID(),...(ref ? {model:ref} : {}),permissions:[{action:"*",resource:"*",effect:"deny"}]},signal);
      const id = created.data?.data?.id;
      if (typeof id !== "string" || !/^ses_[A-Za-z0-9_-]+$/.test(id)) throw new Error("OpenCode did not create an isolated model session.");
      try {
        const result = await api("/api/session/"+encodeURIComponent(id)+"/generate",{prompt},signal);
        if (typeof result.data?.data?.text !== "string") throw new Error("OpenCode did not return assistant text.");
        return result.data.data;
      } finally {
        // Only delete the session just created by this call. Never touch user sessions.
        await api("/api/session/"+encodeURIComponent(id),undefined,AbortSignal.timeout(5000),"DELETE").catch(()=>{});
      }
    },
    disconnect() { session = undefined; },
  };
}

const desktop = createOpenCodeClient();
export const openCodeModels = async signal => {
  const result = await desktop.models(signal);
  return {...result,server:{...result.server,transport:"acp"},capabilities:{generation:"acp",streaming:true,usage:true,tools:"prism-json"}};
};
export const openCodeEvents = options => openCodeACPEvents(options);
