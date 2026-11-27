// Detect requests to act, without turning advice, reviews or plans into mutations.
export function localActionRequirement(prompt, history = []) {
  let value = prompt.trim();
  if (/^(?:proceed|continue|go ahead|do it|ทำต่อ(?:เลย)?|เริ่ม(?:ทำ)?(?:เลย)?|ลงมือ(?:เลย)?|ทำเลย)[.!\s]*$/iu.test(value)) {
    value = history.filter(m => m.role === "user" && m.content?.trim() !== prompt.trim()).at(-1)?.content || "";
  }
  if (/(?:อย่า(?:เพิ่ง)?(?:ทำ|รัน|แก้|สร้าง)|ยังไม่(?:ต้อง)?(?:ทำ|รัน|แก้|สร้าง)|(?:แค่|เฉพาะ).{0,8}(?:อธิบาย|แผน|แนวคิด)|ขอ(?:แค่)?\s*(?:คำสั่ง|แผน|วิธี)|ทำ(?:ยังไง|อย่างไร)|\b(?:do not (?:execute|run|create|edit)|plan only|explain only|how (?:do|can|to)|which agent|who can)\b)/iu.test(value)) return null;
  if (/(?:เปิด|รัน|launch|open|start|run)\s*(?:โปรแกรม\s*|แอป\s*|app\s*)?(?:notepad|เครื่องคิดเลข|calculator|calc\.exe|mspaint|paint)\b/iu.test(value)) return {kind:"command",tools:["run_command","start_project_job"]};
  if (/(?:รัน|เรียกใช้|execute|run)\s*(?:คำสั่ง|powershell|shell|node\b|npm\b|python\b|check\b|test\b)|\b(?:execute command|run command)\b/iu.test(value)) return {kind:"command",tools:["run_command","run_node_check","run_project_check","start_project_job"]};
  if (/(?:สร้าง|เขียน|บันทึก|แก้ไข|แก้|create|write|save|edit|patch).{0,45}(?:ไฟล์|โฟลเดอร์|folder|directory|\bfile\b|\bhtml\b|\.[cm]?[jt]sx?\b|\.py\b)/iu.test(value)) {
    // HTML alone is normally an inline preview; require a workspace destination.
    if (!/(?:ไฟล์|โฟลเดอร์|folder|directory|\bfile\b|workspace|ในเครื่อง|ลงเครื่อง|บันทึก|โปรเจกต์|project|\.[cm]?[jt]sx?\b|\.py\b)/iu.test(value)) return null;
    return {kind:"write",tools:["create_file","create_project_files","make_directory","apply_patch","apply_patch_set","move_file","run_command"]};
  }
  return null;
}
export const actionAttempted = (requirement, events) => Boolean(requirement && events.some(event => requirement.tools.includes(event.tool) && ["Completed","Failed","Declined"].includes(event.status)));
