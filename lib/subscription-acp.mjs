import { runtimeEnv } from "./native-rpc.mjs";

const runtimes = {
  "grok-build": {
    args: ["--no-auto-update", "--no-memory", "--no-subagents", "--no-plan", "--disable-web-search", "--tools=", "--deny", "*", "agent", "stdio"],
    loginArgs: ["login", "--oauth"],
    overrides: /^(?:XAI_API_KEY|GROK_API_KEY|GROK_DEPLOYMENT_KEY|GROK_PROXY_URL)$/i,
  },
  copilot: {
    args: ["--acp", "--stdio", "--no-auto-update", "--no-custom-instructions", "--available-tools=", "--deny-tool", "shell", "--deny-tool", "write", "--disable-builtin-mcps", "--disable-mcp-server", "computer-use"],
    loginArgs: ["login", "--web-flow"],
    overrides: /^(?:COPILOT_GITHUB_TOKEN|GH_TOKEN|GITHUB_TOKEN|COPILOT_PROVIDER.*|COPILOT_ENTRA_MODE)$/i,
  },
};

export function subscriptionRuntime(provider) {
  return Object.hasOwn(runtimes, provider) ? runtimes[provider] : undefined;
}

export function subscriptionEnv(provider) {
  const { overrides } = subscriptionRuntime(provider);
  return Object.fromEntries(Object.entries(runtimeEnv()).filter(([key]) => !overrides.test(key)));
}

export function subscriptionAuthMissing(error) {
  return /auth(?:entication)?[ _-]required|no (?:cached )?(?:auth|credentials|token)|not (?:logged in|signed in|authenticated)|unauthenticated|please (?:log|sign) in/i.test(error.rpc?.message || "");
}

export async function openSubscriptionSession(runtime, provider) {
  const { rpc, cwd, init } = runtime;
  if (provider === "grok-build" && init.authMethods?.some(method => method.id === "cached_token")) {
    await rpc.call("authenticate", { methodId: "cached_token", _meta: { headless: true } });
  }
  return rpc.call("session/new", { cwd, mcpServers: [] });
}

export function subscriptionModels(runtime, session) {
  const config = session.configOptions?.find(option => option.category === "model");
  const options = config?.options?.flatMap(option => option.options || [option]) || [];
  const announced = session.models?.availableModels || runtime.init._meta?.modelState?.availableModels || [];
  return [...new Set([...options.map(option => option.value), ...announced.map(item => item.modelId)]
    .filter(id => typeof id === "string" && id))];
}

export async function selectSubscriptionModel(runtime, session, model) {
  const config = session.configOptions?.find(option => option.category === "model");
  const models = subscriptionModels(runtime, session);
  if (models.length && !models.includes(model)) throw new Error("This model is unavailable for the signed-in account. Discover models again or choose Provider default.");
  if (config?.currentValue === model || session.models?.currentModelId === model) return;
  if (config?.id) {
    await runtime.rpc.call("session/set_config_option", { sessionId: session.sessionId, configId: config.id, value: model });
  } else {
    await runtime.rpc.call("session/set_model", { sessionId: session.sessionId, modelId: model });
  }
}

export async function closeSubscriptionSession(runtime, sessionId) {
  if (sessionId && runtime?.init.agentCapabilities?.sessionCapabilities?.close) {
    await runtime.rpc.call("session/close", { sessionId }, 2000).catch(() => {});
  }
}
