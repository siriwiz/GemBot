// Chat has local capabilities whenever its own workspace folder is connected.
// Keep the internal `local` value for the existing execution/permission pipeline.
export function conversationWorkspace(room) {
  if (!room || typeof room !== "object") return room;
  const folder = typeof room.projectFolder === "string" ? room.projectFolder.trim() : "";
  return { ...room, mode: room.mode === "pentest" ? "pentest" : folder ? "local" : "chat", projectFolder: folder || undefined };
}
