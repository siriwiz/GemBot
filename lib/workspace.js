import { migrateAgentInstructionBrand } from "./instruction-brand.mjs";
import { defaultAgentName, migrateDefaultAgentAppearance } from "./agent-appearance-defaults.mjs";
import { normalizePrismAvatar } from "./prism-avatar.mjs";
import { conversationWorkspace } from "./conversation-workspace.mjs";
import { hydrateAdditions, workspaceAdditions } from "./studio-data";
import { upgradeAgentProfiles, agentProfilePackVersion } from "./agent-profile-presets.mjs";
import { agents, strata, legacyAgentInstructions } from "./catalog";
import { normalizeAvatar } from "./avatar";
import { connectionFrom, modelConfig } from "./model-connections";

export const storageKey = "prism.workspace.v1";
export const defaults = { provider: strata.id, url: strata.url, model: strata.model };
export const thinkingLevels = [
  { id: "minimal", label: "Minimal" },
  { id: "xhigh", label: "XHigh" },
  { id: "max", label: "Max" },
  { id: "none", label: "Off" },
  { id: "low", label: "Low" },
  { id: "medium", label: "Medium" },
  { id: "high", label: "High" },
];

export function normalizeProfile(profile) {
  const field = (key, length) => typeof profile?.[key] === "string" ? profile[key].trim().slice(0, length) : "";
  return { name: field("name", 60) || "You", handle: field("handle", 32).replace(/^@/, ""), bio: field("bio", 240), avatar: normalizeAvatar(profile?.avatar) };
}

export const emptyWorkspace = { version: 2, agentProfilePackVersion, agentProfileArchive: [], approvalMode: "auto", profile: normalizeProfile(), modelConnections: [], defaultModelId: null, ...workspaceAdditions, config: defaults, chats: [], agents: [], connectors: [], active: null, theme: "black", memoryLearning: true, builtins: true, thinking: "low" };

export function hydrate(data) {
  if (!data || ![1, 2].includes(data.version) || !Array.isArray(data.chats) || !Array.isArray(data.agents) || !Array.isArray(data.connectors)) throw new Error("Choose a valid Prism workspace backup.");
  const validChats = data.chats.filter(chat => chat && typeof chat.id === "string" && typeof chat.title === "string" && Array.isArray(chat.messages))
    .map(chat => conversationWorkspace({ ...chat, messages: chat.messages.filter(message => message && typeof message.content === "string" && ["user", "assistant"].includes(message.role)) }));
  const savedAgents = data.agents.filter(agent => agent && typeof agent.id === "string" && typeof agent.name === "string" && typeof agent.prompt === "string")
    .slice(0, 100 + agents.length).map(migrateDefaultAgentAppearance).map(migrateAgentInstructionBrand).map(agent => ({
      ...agent, name:defaultAgentName(agent), custom: !agents.some(item => item.id === agent.id), avatar: normalizeAvatar(agent.avatar), prismAvatar: normalizePrismAvatar(agent.prismAvatar), avatarMode: ["prism","image","icon"].includes(agent.avatarMode) ? agent.avatarMode : undefined,
    }));
  const connectors = data.connectors.filter(item => item && typeof item.id === "string" && typeof item.name === "string" && typeof item.url === "string" && ["mcp", "webhook"].includes(item.type))
    .slice(0, 30).map(item => ({ id: item.id, name: item.name, url: item.url, type: item.type, protocol: item.protocol, ...(item.type === "mcp" && item.transport === "stdio" ? { transport: "stdio", serverId: item.serverId } : {}), enabled: Boolean(item.enabled), tools: Array.isArray(item.tools) ? item.tools.filter(tool => tool && typeof tool.name === "string").slice(0, 64) : [] }));
  const config = modelConfig(data.config) || defaults;
  const modelConnections = Array.isArray(data.modelConnections) ? data.modelConnections.map(connectionFrom).filter(Boolean).slice(0, 100) : [];
  const defaultModelId = modelConnections.some(item => item.id === data.defaultModelId) ? data.defaultModelId : null;
  return upgradeAgentProfiles({ ...emptyWorkspace, ...hydrateAdditions(data), agentProfilePackVersion: Number.isInteger(data.agentProfilePackVersion) ? data.agentProfilePackVersion : 0, agentProfileArchive: Array.isArray(data.agentProfileArchive) ? data.agentProfileArchive : [], profile: normalizeProfile(data.profile), approvalMode: data.approvalMode === "ask" ? "ask" : "auto", config, modelConnections, defaultModelId, chats: validChats, agents: savedAgents, connectors, active: validChats.some(chat => chat.id === data.active) ? data.active : null, theme: ["light", "dark", "white", "black"].includes(data.theme) ? data.theme : emptyWorkspace.theme, memoryLearning: data.memoryLearning !== false, builtins: data.builtins !== false, thinking: thinkingLevels.some(level => level.id === data.thinking) ? data.thinking : emptyWorkspace.thinking }, agents, legacyAgentInstructions);
}

export function download(name, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function wireUser(message, fileLimit = 14000) {
  const files = (message.files || []).map(file => file.image ? "\n\n[Image attachment: " + file.name + "]" : "\n\n[Attached file: " + file.name + "]\n" + (file.document ? "[Processed document. Use inspect_document or query_tables for this file. Preview:]\n" + (file.text || "").slice(0, Math.min(fileLimit, 1800)) : (file.text || "").slice(0, fileLimit)) + "\n[End of attached file]");
  return { role: "user", content: message.content + files.join("") };
}

export function toMarkdown(chat, userName = "You") {
  return "# " + chat.title + "\n\n" + chat.messages.map(message => "## " + (message.role === "user" ? userName : "Assistant") + "\n\n" + message.content + (message.files?.length ? "\n\nAttachments: " + message.files.map(file => file.name).join(", ") : "")).join("\n\n");
}
