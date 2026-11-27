export const activityLabels = {
  read_tool_guide: "Tool guide",
  list_artifacts: "List Room artifacts",
  read_artifact: "Read artifact",
  read_conversation: "Read conversation",
  search_chat_history: "Search Room messages",
  search_memory: "Search memory",
  find_tools: "Find tools",
  use_tool: "Use tool",
  update_plan: "Update plan",
  publish_artifact: "View created file",
  task_working: "Working on task",
  task_waiting: "Waiting for teammate",
};

const legacyLabels = new Map([
  ["คู่มือเครื่องมือ", "read_tool_guide"],
  ["ดูผลงานในห้อง", "list_artifacts"],
  ["อ่านผลงาน", "read_artifact"],
  ["อ่านบทสนทนา", "read_conversation"],
  ["ค้นข้อความในห้อง", "search_chat_history"],
  ["ค้นความจำ", "search_memory"],
  ["ค้นหาเครื่องมือ", "find_tools"],
  ["ใช้เครื่องมือ", "use_tool"],
  ["ปรับแผนงาน", "update_plan"],
  ["ดูไฟล์ที่สร้าง", "publish_artifact"],
  ["กำลังทำงาน", "task_working"],
  ["รอผลจากเพื่อนร่วมงาน", "task_waiting"],
]);

export function activityEventLabel(event) {
  return activityLabels[legacyLabels.get(event.name)] || event.name || event.tool || "Activity";
}

export function activityEventKind(event) {
  return event.tool || legacyLabels.get(event.name) || String(activityEventLabel(event)).toLowerCase().replaceAll(" ", "_");
}
