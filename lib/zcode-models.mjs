import { readFile } from "node:fs/promises";
import { createHash, createDecipheriv } from "node:crypto";
import { homedir } from "node:os";
import path from "node:path";
import { AsyncEntry } from "@napi-rs/keyring";
import { claudePayload, claudeStream } from "./claude.mjs";

const codingOrigin = "https://api.z.ai";
let cached;
export function decryptZCodeValue(value, key) {
  const parts = String(value).split(":");
  if (parts.length !== 5 || parts[0] !== "enc" || parts[1] !== "v2" || parts[2] !== "os" || parts[3] !== createHash("sha256").update(key).digest("hex").slice(0, 24)) throw new Error("ZCode credential format is unsupported. Sign in again in ZCode.");
  const bytes = parts[4].split(".").map(part => Buffer.from(part, "base64url"));
  if (bytes.length !== 3 || bytes[0].length !== 12 || bytes[1].length !== 16) throw new Error("Invalid ZCode credential.");
  const cipher = createDecipheriv("aes-256-gcm", key, bytes[0]); cipher.setAuthTag(bytes[1]);
  return Buffer.concat([cipher.update(bytes[2]), cipher.final()]).toString("utf8");
}
async function account() {
  const file = path.resolve(homedir(), ".zcode/v2/credentials.json");
  try {
    const values = JSON.parse(await readFile(file, "utf8"));
    const encoded = await new AsyncEntry("ZCode Credential Encryption", createHash("sha256").update(file).digest("hex")).getPassword();
    if (!encoded || !/^[A-Za-z0-9_-]{43}$/.test(encoded)) throw new Error();
    const key = Buffer.from(encoded, "base64url");
    const read = name => decryptZCodeValue(values[name], key);
    if (read("oauth:active_provider") !== "zai") throw new Error();
    const token = read("oauth:zai:access_token"), fingerprint = createHash("sha256").update(token).digest("hex");
    const locations = Object.keys(values).filter(name => name.startsWith("project-key-location:v1:"));
    const name = locations.find(name => { try { const identity=JSON.parse(decodeURIComponent(name.slice("project-key-location:v1:".length)));return identity[0]===codingOrigin&&identity[1]==="zai"&&identity[5]==="non-team";}catch{return false;} });
    if (!name) throw new Error("Open a GLM Coding Plan chat once in ZCode first.");
    const location = JSON.parse(read(name));
    if (![location.organizationId,location.projectId,location.apiKeyId].every(value=>typeof value==="string"&&value.length>0&&value.length<200)) throw new Error();
    return { token, fingerprint, location, jwt: read("zcodejwttoken") };
  } catch { throw new Error("Could not read the signed-in ZCode Coding Plan account. Open ZCode, sign in and start a Coding Plan chat first."); }
}
async function credential(signal, mode = "coding") {
  const current = await account(); if(mode === "start") return current.jwt;
  if (cached?.fingerprint===current.fingerprint && cached.expiresAt>Date.now()+30000) return cached.token;
  const loc=current.location;
  const url=codingOrigin+"/api/biz/v1/organization/"+encodeURIComponent(loc.organizationId)+"/projects/"+encodeURIComponent(loc.projectId)+"/api_keys/"+encodeURIComponent(loc.apiKeyId)+"/access_tokens";
  const response=await fetch(url,{method:"POST",redirect:"error",signal,headers:{Authorization:"Bearer "+current.token,"Content-Type":"application/json"},body:JSON.stringify({clientType:"gembot",clientVersion:"3.9.23"})});
  if(!response.ok)throw new Error("ZCode account authorization failed (HTTP "+response.status+"). Reconnect in ZCode.");
  const result=await response.json(),data=result.data;
  if(![0,200,"0","200"].includes(result.code)||!(data?.enabled===true||data?.enable===true)||typeof data.accessToken!=="string")throw new Error("The ZCode account did not grant model access for this Coding Plan.");
  cached={fingerprint:current.fingerprint,token:data.accessToken,expiresAt:Math.min(Number(data.expiresAt)*1000,Date.now()+Number(data.expiresIn)*1000)};
  return cached.token;
}
export async function zcodeModels(signal) {
  await account();
  return {models:["GLM-5.3-Flash","GLM-5.3"],modelDetails:[{id:"GLM-5.3-Flash",name:"GLM-5.3-Flash",provider:"ZCode · Coding Plan"},{id:"GLM-5.3",name:"GLM-5.3",provider:"ZCode · Coding Plan"}]};
}
async function* packets(response) {
  const reader=response.body.getReader(),decoder=new TextDecoder();let buffer="";
  try{for(;;){const {value,done}=await reader.read();if(done)break;buffer+=decoder.decode(value,{stream:true});const lines=buffer.split(/\r?\n/);buffer=lines.pop();for(const line of lines){if(!line.startsWith("data:"))continue;const text=line.slice(5).trim();if(!text||text==="[DONE]")continue;const data=JSON.parse(text);if(data.type==="error")throw new Error("ZCode model returned a provider error.");yield data;}}}finally{await reader.cancel().catch(()=>{});}
}
export async function* zcodeEvents({config,messages,tools,signal,reasoningEffort,maxOutputTokens,toolChoice,authorize=credential,request=fetch}) {
  const model=config.model||"GLM-5.3-Flash";
  if(!/^GLM-[A-Za-z0-9.-]{1,80}$/i.test(model))throw new Error("Choose a GLM model for the ZCode connection.");
  const key=await authorize(signal, config.variant === "start" ? "start" : "coding");
  const payload=claudePayload({model,messages,tools,maxTokens:maxOutputTokens || 32768});
  payload.thinking={type:"enabled"};payload.reasoning_effort="low";
  if(toolChoice==="required"&&tools.length)payload.tool_choice={type:"any"};
  const endpoint = config.variant === "start" ? "https://zcode.z.ai/api/v1/zcode-plan/anthropic/v1/messages" : "https://api.z.ai/api/anthropic/v1/messages";
  const response=await request(endpoint,{method:"POST",redirect:"error",signal,headers:{Authorization:"Bearer "+key,"x-api-key":key,"anthropic-version":"2023-06-01","Content-Type":"application/json"},body:JSON.stringify(payload)});
  if(!response.ok){const failure=await response.json().catch(()=>({}));const code=String(failure.error?.code||failure.code||"").replace(/[^a-zA-Z0-9_-]/g,"").slice(0,30);if(response.status===401)cached=undefined;throw new Error("ZCode GLM returned HTTP "+response.status+" ("+code+"). Check account model access and quota in ZCode.");}
  const started=performance.now();let first;
  for await(const event of claudeStream(packets(response))){if(["text","thought"].includes(event.type)&&!first)first=performance.now();if(event.type==="metrics"&&event.completionTokens&&first){const rateMs=performance.now()-first;yield{...event,transport:"sse",rateMs,tokensPerSecond:event.completionTokens/(Math.max(1,rateMs)/1000),rateSource:"stream"};}else yield event;}
}
