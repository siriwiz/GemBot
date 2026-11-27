import { randomUUID } from "node:crypto";
import { readLimit, serviceFetch } from "./server-tools";

const pending = new Map();
const azureTenant = /^(?:[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}|[a-z\d][a-z\d.-]*\.onmicrosoft\.com)$/i;
const clientIdPattern = /^[a-z\d_-]{8,128}$/i;

function settings(body) {
  const clientId = typeof body.clientId === "string" ? body.clientId.trim() : "";
  if (!clientIdPattern.test(clientId)) throw new Error("Enter the registered OAuth Client ID.");
  if (body.provider === "huggingface") return { clientId, device: "https://huggingface.co/oauth/device", token: "https://huggingface.co/oauth/token", scope: "inference-api", hosts: ["huggingface.co"] };
  const tenant = typeof body.tenant === "string" ? body.tenant.trim() : "";
  if (body.provider !== "azure" || !azureTenant.test(tenant)) throw new Error("Enter your Microsoft Entra tenant ID or onmicrosoft.com domain.");
  const base = "https://login.microsoftonline.com/" + tenant + "/oauth2/v2.0/";
  return { clientId, device: base + "devicecode", token: base + "token", scope: "https://ai.azure.com/.default", hosts: ["microsoft.com", "microsoftonline.com", "microsoftonline.us", "microsoftonline.de"] };
}

async function post(url, fields, signal) {
  const response = await serviceFetch(new URL(url), {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams(fields), signal,
  });
  const value = JSON.parse(await readLimit(response, 32_000));
  if (!response.ok && !value.error) throw new Error("OAuth service returned HTTP " + response.status + ".");
  return value;
}

export async function deviceOAuth(body, signal) {
  const now = Date.now();
  for (const [id, flow] of pending) if (flow.expiresAt <= now) pending.delete(id);
  if (body.operation === "start") {
    const config = settings(body);
    const result = await post(config.device, { client_id: config.clientId, scope: config.scope }, signal);
    if (!result.device_code || !result.user_code || !result.verification_uri || !Number.isFinite(result.expires_in)) {
      throw new Error("The provider did not start sign-in. Check the Client ID, allowed scope and public client settings.");
    }
    const url = new URL(result.verification_uri);
    if (url.protocol !== "https:" || !config.hosts.some(host => url.hostname === host || url.hostname.endsWith("." + host)) || url.username || url.password) throw new Error("Unexpected OAuth verification URL.");
    if (pending.size >= 50) throw new Error("Too many sign-in requests are pending.");
    const id = randomUUID();
    const interval = Math.max(5, Math.min(60, Number(result.interval) || 5));
    const expiresAt = Date.now() + Math.min(result.expires_in, 1800) * 1000;
    pending.set(id, { ...config, code: result.device_code, expiresAt, interval, next: Date.now() + interval * 1000 });
    return { id, code: result.user_code, url: url.href, interval, expiresAt };
  }
  const flow = pending.get(body.id);
  if (body.operation === "cancel") { pending.delete(body.id); return { status: "cancelled" }; }
  if (!flow || body.operation !== "poll") return { status: "expired" };
  if (flow.inFlight || flow.next > now) return { status: "pending", interval: Math.max(1, Math.ceil((flow.next - now) / 1000)) };
  flow.inFlight = true;
  try {
    const result = await post(flow.token, { client_id: flow.clientId, device_code: flow.code, grant_type: "urn:ietf:params:oauth:grant-type:device_code" }, signal);
    if (result.error === "slow_down") flow.interval += 5;
    if (["authorization_pending", "slow_down"].includes(result.error)) return { status: "pending", interval: flow.interval };
    pending.delete(body.id);
    if (!result.access_token) return { status: result.error === "access_denied" || result.error === "authorization_declined" ? "declined" : "expired" };
    return { status: "connected", key: result.access_token, expiresAt: Date.now() + (Number(result.expires_in) || 3600) * 1000 };
  } finally {
    flow.next = Date.now() + flow.interval * 1000;
    flow.inFlight = false;
  }
}

