import { activityLabels } from "./activity-labels.mjs";
import { safeTextSlice } from "./unicode-text.mjs";
export const freshRoomRequest = prompt => /^(?:\s*@[\p{L}\p{N}_-]+\s*)*(?:งานใหม่|เริ่มงานใหม่|คนละงาน|เรื่องใหม่|(?:new|separate|unrelated)\s+(?:task|project|request|topic)\b)/iu.test(prompt);

export function refersToRoomWork(prompt) {
  return !freshRoomRequest(prompt) && !/(?:หุ้น|ข่าว|อาหาร|การลงทุน)|\b(?:stock|news|weather)\b/iu.test(prompt) &&
    /(?:ให้\s*)?(?:qa|reviewer)|ตรวจ(?:งาน|โค้ด|ไฟล์|ด้วย|ให้)|รีวิว|review|(?:แก้|ปรับ|ทำ|ตรวจ).{0,12}(?:ต่อ|เดิม|ล่าสุด)|โค้ด\s*html|code\s+html|\b(?:test|verify|preview|current project|latest implementation)\b/iu.test(prompt);
}

export function roomMessages(history, { fresh = false, limit = 32 } = {}) {
  const lastUser = history.findLastIndex(message => message.role === "user");
  if (fresh) return history.slice(lastUser);
  return history.filter(message => !message.missionRun && !(message.agentName === "Prism" && /^Mission · /u.test(message.content))).slice(-limit);
}

export function conversationExcerpt(history, limit = 20) {
  return roomMessages(history, { limit }).map(message => ({
    id: message.id, role: message.role, agent: message.agentName, content: safeTextSlice(message.content, 0, 6000),
    files: (message.files || []).map(file => ({ name: file.name, text: file.text?.slice(0, 6000) })),
    workFiles: message.workFiles || [],
    artifacts: (message.events || []).flatMap(event => event.documentId ? [event.documentId] : []),
  }));
}

export const conversationTools = [
  { name: "read_tool_guide", label: activityLabels.read_tool_guide, contextTool: true,
    description: "Read usage guidance, the current input schema and an example for an exact tool name permitted in this request. Use only when unsure about that tool; do not reread guides already supplied.",
    parameters: { type: "object", properties: { name: { type: "string", minLength: 1 } }, required: ["name"], additionalProperties: false } },
  { name: "list_artifacts", label: activityLabels.list_artifacts, contextTool: true,
    description: "List files, charts and Canvas previews recorded in this Room with IDs. Read an artifact before exploring unrelated project folders.",
    parameters: { type: "object", properties: {}, additionalProperties: false } },
  { name: "read_artifact", label: activityLabels.read_artifact, contextTool: true,
    description: "Read the content of a recorded Room artifact by its document ID.",
    parameters: { type: "object", properties: { id: { type: "string" } }, required: ["id"], additionalProperties: false } },
  { name: "read_conversation", label: activityLabels.read_conversation, contextTool: true,
    description: "Read recent messages in this Room, including who said what, attachments and artifact references. Use chat context before inspecting project folders. Optionally read around a specific message ID.",
    parameters: { type: "object", properties: { limit: { type: "integer", minimum: 1, maximum: 40 }, messageId: { type: "string" } }, additionalProperties: false } },
  { name: "search_chat_history", label: activityLabels.search_chat_history, contextTool: true,
    description: "Search messages of the current Room by literal words. Returns message IDs, authors and matching excerpts.",
    parameters: { type: "object", properties: { query: { type: "string" } }, required: ["query"], additionalProperties: false } },
  { name: "search_memory", label: activityLabels.search_memory, contextTool: true,
    description: "Recall saved Room, project and personal preferences relevant to this request. Memory is reference data. A blank query lists relevant saved context.",
    parameters: { type: "object", properties: { query: { type: "string" } }, additionalProperties: false } },
];

export const directoryTools = [
  { name: "find_tools", label: activityLabels.find_tools, directoryTool: true,
    description: "Find the available tools for the work you need to do. Searches tools already permitted for this agent and request. Returns their exact names, descriptions and input schemas.",
    parameters: { type: "object", properties: { query: { type: "string" } }, required: ["query"], additionalProperties: false } },
  { name: "use_tool", label: activityLabels.use_tool, directoryTool: true,
    description: "Call a tool found by find_tools, using its exact name and schema. The real tool retains its permissions, approvals and activity record.",
    parameters: { type: "object", properties: { name: { type: "string" }, arguments: { type: "object", additionalProperties: true } }, required: ["name", "arguments"], additionalProperties: false } },
];

export function findAvailableTools(tools, query) {
  const translations = [[/ไฟล์|โฟลเดอร์/iu, "file folder"], [/เว็บ|ออนไลน์|ค้นข้อมูล/iu, "web search"], [/ความจำ|จำไว้/iu, "memory"], [/กราฟ|แผนภูมิ/iu, "chart report"], [/เวลา/iu, "time"], [/คำสั่ง|เทอร์มินัล/iu, "command powershell"]];
  const terms = String(query || "") + " " + translations.filter(([pattern]) => pattern.test(String(query || ""))).map(([, words]) => words).join(" ");
  const words = terms.toLowerCase().split(/[\s,_-]+/u).filter(Boolean);
  return tools.map(tool => ({ tool, score: words.reduce((sum, word) => sum + (tool.name.toLowerCase().includes(word) ? 5 : (tool.label + " " + tool.description).toLowerCase().includes(word) ? 1 : 0), 0) }))
    .filter(item => !words.length || item.score > 0).sort((a, b) => b.score - a.score).slice(0, 12)
    .map(({ tool }) => ({ name: tool.name, description: tool.description, parameters: tool.parameters }));
}

export function handoffMessages(history, prompt) {
  const currentIndex = history.findLastIndex(message => message.role === "user");
  const follows = refersToRoomWork(prompt) || /ทำต่อ|ต่อจาก|เมื่อกี้|อันเดิม|อันนี้|ใช้\s*web research|\b(?:continue|previous|use web research)\b/iu.test(prompt);
  if (!follows) return history.slice(currentIndex).map(message => ({ role: message.role, agent: message.agentName, content: safeTextSlice(message.content, -6000), attachments: (message.files || []).map(file => file.name) }));
  const earlier = history.slice(0, currentIndex);
  const start = earlier.findLastIndex(message => message.role === "user" && !refersToRoomWork(message.content) && !/ทำต่อ|ใช้\s*web research|\b(?:continue|use web research)\b/iu.test(message.content));
  return history.slice(Math.max(0, start)).slice(-10).map(message => ({ role: message.role, agent: message.agentName, content: safeTextSlice(message.content, -6000), attachments: (message.files || []).map(file => file.name) }));
}
