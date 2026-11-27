import { openRouterUrl } from "./model-connections";
import { readLimit, serviceFetch } from "./server-tools";

const base = openRouterUrl;

async function routerRequest(endpoint, options) {
  const response = await serviceFetch(new URL(base + endpoint), options);
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    throw new Error("OpenRouter returned HTTP " + response.status + ".");
  }
  return JSON.parse(await readLimit(response));
}

export async function exchangeRouterCode(body, signal) {
  const code = typeof body.code === "string" ? body.code.trim() : "";
  if (!code || code.length > 2048 || !/^[A-Za-z0-9._~-]{43,128}$/.test(body.verifier || "")) throw new Error("Paste the authorization code from OpenRouter.");
  const data = await routerRequest("/auth/keys", {
    method: "POST", signal, headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code, code_verifier: body.verifier, code_challenge_method: "S256" }),
  });
  if (typeof data.key !== "string" || !data.key.startsWith("sk-or-")) throw new Error("OpenRouter did not return an API key.");
  return { key: data.key };
}

export async function routerGeneration(config, id, signal) {
  if (config.url?.replace(/\/$/, "") !== base || typeof config.key !== "string" ||
      !config.key.startsWith("sk-or-") || typeof id !== "string" || !/^gen-[\w-]{1,240}$/.test(id)) return;
  const query = new URLSearchParams({ id });
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(1100)]);
  try {
    const { data } = await routerRequest("/generation?" + query, {
      signal: deadline, headers: { Authorization: "Bearer " + config.key },
    });
    if (data?.id === id && !data.cancelled) return data;
  } catch {
    // Usage can arrive before generation metadata is available.
  }
}

export async function routerUsage(key, signal) {
  if (typeof key !== "string" || key.length > 1024 || !key.startsWith("sk-or-")) throw new Error("Connect an OpenRouter key first.");
  const { data } = await routerRequest("/key", { signal, headers: { Authorization: "Bearer " + key } });
  const fields = ["usage", "usage_daily", "usage_weekly", "usage_monthly", "limit", "limit_remaining"];
  return Object.fromEntries(fields.map(field => [field, Number.isFinite(data?.[field]) ? data[field] : null]));
}
