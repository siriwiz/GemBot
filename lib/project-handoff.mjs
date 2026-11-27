export function projectReviewRequest(prompt) {
  const match = /(?:ตรวจงาน|รีวิวงาน|อ่านงาน|ดูงาน|(?:review|inspect|read)\b[^\r\n]{0,40}(?:work|files|changes))[^\r\n@]{0,70}@([\p{L}\p{N}_-]+)/iu.exec(prompt);
  if (!match) return undefined;
  const folderMatch = /(?:โฟลเดอร์|\bfolder\b|\bdirectory\b)\s*(?:ชื่อ\s*|named\s+)?(?:[\x60"“]([^\x60"”\r\n]+)[\x60"”]|([^\s,;!?]+))/iu.exec(prompt);
  const rawFolder = folderMatch && (folderMatch[1] || folderMatch[2]).replace(/[.]$/u,"");
  const folderLabel = rawFolder && !/^(?:เดิม|เดียวกัน|นั้น|นี้|ข้างบน|ล่าสุด)$/iu.test(rawFolder) ? rawFolder : undefined;
  return { handle:match[1].toLowerCase(), folder:folderLabel && relativePath(folderLabel), folderLabel };
}

export function projectReadOnly(prompt) {
  return /อ่าน\s*(?:ไฟล์\s*)?(?:อย่างเดียว|เท่านั้น)|\bread[- ]only\b|\b(?:read|inspect) (?:the )?files only\b/iu.test(prompt);
}

function relativePath(value) {
  if (typeof value !== "string" || !value || value.length > 400 || /[:\x00-\x1F]/u.test(value)) return undefined;
  const clean=value.replaceAll("\\","/").replace(/^\.\//u,"").replace(/\/$/u,"");
  if (!clean || clean.split("/").some(part=>!part || part==="." || part==="..")) return undefined;
  return clean;
}

export function latestProjectHandoff(records, room, agentIds, before) {
  for (const saved of records) {
    if (!["completed", "unverified", "needs_input", "failed", "stopped", "interrupted"].includes(saved.status) || (saved.updatedAt || saved.startedAt) > before ||
      saved.input?.room?.id !== room.id || saved.input?.room?.projectFolder !== room.projectFolder) continue;
    const taskAnswers = [...(saved.teamPlan?.tasks || []), ...(saved.mission?.tasks || [])].filter(task => task.status === "completed").map(task =>
      ({ ...task.answer, agentId: task.agentId, agentName: task.agentName, recordedFiles: task.files || [] }));
    const answers = [...(saved.answers?.length ? saved.answers : [saved.answer]), ...taskAnswers];
    const matching = answers.filter(item => item && (!agentIds || agentIds.has(item.agentId)));
    const answer = matching.findLast(item => item.recordedFiles?.length || item.events?.some(event => event.fileChanges?.length));
    if (!answer) continue;
    const paths=[...new Set([...(answer.recordedFiles || []), ...(answer.events || []).filter(event=>event?.status==="Completed")
      .flatMap(event=>Array.isArray(event.fileChanges)?event.fileChanges:[])
      .map(change=>relativePath(change?.path)).filter(Boolean)].map(relativePath).filter(Boolean))];
    if (!paths.length) continue;
    const parents=[...new Set(paths.map(file=>file.split("/").slice(0,-1).join("/")))];
    return { sourceStatus: saved.status, agent:answer.agentName, folder:parents.length===1?parents[0]:undefined, paths:paths.slice(0,8), total:paths.length };
  }
}
