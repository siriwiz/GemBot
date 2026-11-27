export function conversationSection(chat, chats) {
  const seen = new Set();
  while (chat) {
    if (chat.direct) return "agent-chats";
    if (!chat.parentId || seen.has(chat.id)) return chat.kind === "chat" ? "chat" : "rooms";
    seen.add(chat.id);
    const parent = chats.find(item => item.id === chat.parentId);
    if (!parent) return chat.kind === "chat" ? "chat" : "rooms";
    chat = parent;
  }
  return "chat";
}

export const conversationLabels = { chat: "Chat", rooms: "Rooms", "agent-chats": "Agent Chat" };

export function messageKey(message, index) {
  return message.id || "legacy:" + index;
}

function normalize(value) {
  return value.normalize("NFC").replace(/\s+/gu, " ").trim();
}

function locate(value, needle) {
  const text = normalize(value);
  const start = text.toLowerCase().indexOf(needle);
  if (start === -1) return null;
  const end = start + needle.length;
  return {
    before: (start > 55 ? "…" : "") + text.slice(Math.max(0, start - 55), start),
    match: text.slice(start, end),
    after: text.slice(end, end + 108) + (text.length > end + 108 ? "…" : ""),
  };
}

export function findChatMatches(chats, query, scopeId) {
  const needle = normalize(query).toLowerCase();
  const titles = [];
  const messages = [];
  if (!needle) return { titles, messages };
  for (const chat of chats) {
    if (scopeId && scopeId !== chat.id) continue;
    const title = locate(chat.title, needle);
    if (title && !scopeId) titles.push({ chat, snippet: title });
    for (let index = chat.messages.length - 1; index >= 0; index--) {
      const message = chat.messages[index];
      const snippet = locate(message.content, needle);
      if (snippet) messages.push({ chat, message, index, snippet, key: messageKey(message, index) });
    }
  }
  messages.sort((a, b) => (Number(b.message.at) || 0) - (Number(a.message.at) || 0));
  return { titles, messages };
}
