import { contextModelMetadata, contextWindowValue } from "./context-profile.mjs";
import { compatibleSettings, thinkingChoices } from "./compatible-model.mjs";
import { claudeUrl, providers } from "./catalog";
import { nativeProvider } from "./native-provider-config.mjs";

export const openRouterUrl = "https://openrouter.ai/api/v1";
export const huggingFaceUrl = "https://router.huggingface.co/v1";
export const deviceProviders = ["huggingface", "azure"];
export const defaultConnection = "workspace-default";

export function modelConfig(value) {
  if (!providers.some(item => item.id === value?.provider)) return null;
  const str = (value, limit) => typeof value === "string" ? value.trim().slice(0, limit) : "";
  const config = { provider: value.provider, url: str(value.url, 1024), model: str(value.model, 240), ...compatibleSettings(value) };
  const metadata = value.contextMetadata;
  if (metadata?.model === config.model && metadata.provider === config.provider && metadata.url === config.url.replace(/\/+$/, "") && contextWindowValue(metadata.window)) {
    config.contextMetadata = { model: metadata.model, provider: metadata.provider, url: metadata.url, window: metadata.window };
  }
  if (contextWindowValue(value.contextWindowOverride)) config.contextWindowOverride = value.contextWindowOverride;
  const check = value.toolCheck;
  const checkUrl = nativeProvider(value.provider) ? "" : config.url.replace(/\/+$/, "");
  if (check && check.provider === config.provider && check.model === config.model && check.url === checkUrl &&
      typeof check.passed === "boolean" && Number.isFinite(check.checkedAt) && check.checkedAt > 0 &&
      Number.isInteger(check.requests) && check.requests >= 1 && check.requests <= 3 &&
      Number.isFinite(check.elapsedMs) && check.elapsedMs >= 0) {
    config.toolCheck = { provider: config.provider, model: config.model, url: checkUrl, checkedAt: check.checkedAt,
      passed: check.passed, callVerified: check.callVerified === true, answerVerified: check.answerVerified === true,
      recoveredInputErrors: Math.max(0, Math.min(3, Number(check.recoveredInputErrors) || 0)),
      requests: check.requests, elapsedMs: check.elapsedMs, detail: str(check.detail, 300) };
  }
  if (value.provider === "anthropic") return { ...config, url: claudeUrl };
  if (nativeProvider(value.provider)) return { ...config, url: "", ...(["opencode","zcode"].includes(value.provider) && str(value.variant,120) ? {variant:str(value.variant,120)} : {}) };
  if (value.auth === "oauth" && value.provider === "openrouter") return { ...config, auth: "oauth", url: openRouterUrl };
  if (value.auth === "oauth" && value.provider === "huggingface") return { ...config, auth: "oauth", url: huggingFaceUrl };
  if (value.auth === "oauth" && value.provider === "azure") return { ...config, auth: "oauth" };
  return config;
}

export function connectionFrom(value) {
  const config = modelConfig(value);
  if (!config || typeof value.id !== "string" || !value.id || value.id.length > 100 || value.id === defaultConnection) return null;
  const title = typeof value.title === "string" ? value.title.trim().slice(0, 60) : "";
  return { ...config, id: value.id, title: title || config.model || config.provider };
}

export function modelCapabilityId(config) {
  return JSON.stringify([config.id || defaultConnection, config.provider, config.url, config.model, config.reasoningMode || "auto"]);
}

export function modelFor(workspace, chat, agent, keys) {
  const requested = chat?.modelConnectionId ?? agent?.modelConnectionId;
  const id = requested === defaultConnection || workspace.modelConnections.some(item => item.id === requested) ? requested : workspace.defaultModelId;
  const connection = workspace.modelConnections.find(item => item.id === id);
  const config = connection || workspace.config;
  const credentialId = connection?.id || defaultConnection;
  const model = connection || chat?.modelConnectionId || nativeProvider(config.provider) ? config.model : agent?.model || config.model;
  const resolved = { ...config, model, key: keys[credentialId] };
  const useCapability = value => {
    const capability = workspace.modelCapabilities?.find(item => item.id === modelCapabilityId(value)) || chat?.modelCapability;
    if (capability?.connectionId !== credentialId || capability.provider !== value.provider || capability.url !== value.url) return value;
    const detected = compatibleSettings({ ...value, capabilities: capability.result }).capabilities;
    if (!detected || (value.capabilities?.checkedAt || 0) > detected.checkedAt) return value;
    return { ...value, capabilities: detected };
  };
  const override = chat?.modelOverride;
  if (requested === credentialId && chat?.modelConnectionId === credentialId &&
      override?.provider === config.provider && override.url === config.url &&
      typeof override.model === "string" && override.model && override.model.length <= 240 && override.model !== model) {
    const { capabilities, contextMetadata, contextWindowOverride, toolCheck, ...shared } = resolved;
    return useCapability({
      ...shared, model: override.model,
      ...(config.provider === "opencode" ? { variant: undefined } : {}),
      contextMetadata: contextModelMetadata({ ...shared, model: override.model }, override.context),
    });
  }
  return useCapability(resolved);
}

const codexEffort = ["low", "medium", "high"].map(id => ({ id, label: id[0].toUpperCase() + id.slice(1) }));

export function modelEffortChoices(config) {
  return config.provider === "chatgpt" ? codexEffort : thinkingChoices(config);
}

export function conversationEffort(workspace, room, agent, config) {
  const effort = room?.modelEffort;
  if (effort && modelEffortChoices(config).some(option => option.id === effort)) return effort;
  return agent.thinking || workspace.thinking;
}
