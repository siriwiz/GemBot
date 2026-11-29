const npmCheck = /\b(?:npm(?:\.cmd)?\s+(?:run\s+)?(test|lint|typecheck|build))\b/iu;
const scriptCheck = /\b(?:node\s+["']?([^\s"'\r\n]+\.(?:mjs|cjs|js))|run_node_check)\b|(?:รัน|ทดสอบ|เทส|\brun\b|\brerun\b)\s+["']?([^\s"'\r\n]+\.(?:mjs|cjs|js))/iu;
const asksToRun = /รัน|ทดสอบ|เทส|ตรวจซ้ำ|ตรวจเช็ค|ตรวจเช็ก|\b(?:run|rerun|re-run|execute|retest|run_node_check|run_project_check)\b/iu;
const npmCommand = /^npm(?:\.cmd)?\s+(?:run\s+)?(test|lint|typecheck|build)\s*$/iu;
const nodeCommand = /^node(?:\.exe)?\s+(?:"([^"]+\.(?:mjs|cjs|js))"|([^\s"'&|;]+\.(?:mjs|cjs|js)))\s*$/iu;
const noRun = /(?:ไม่ต้อง|ไม่ให้|ห้าม|อย่า|งด)\s*(?:รัน|ทดสอบ|เทส)|\b(?:don't|do not|never|without)\s+(?:run|running|execute)\b/iu;
const pythonFile = /(?:"([^"\r\n]+\.py)"|'([^'\r\n]+\.py)'|\x60([^\x60\r\n]+\.py)\x60|([\p{L}\p{N}_./\\-]+\.py)(?![\p{L}\p{N}_.-]))/giu;
const pythonProgram = /^(?:python(?:3(?:\.\d+)?)?(?:\.exe)?|py(?:\.exe)?(?:\s+-3(?:\.\d+)?)?)\s+(?:"([^"$\x60\r\n]+\.py)"|'([^'\r\n]+\.py)'|([^\s"'&|;<>$\x60()]+\.py))\s*$/iu;
const asksToRunPython = /รัน\s*(?:ไฟล์|สคริปต์|python\b|[\p{L}\p{N}_.\/\\-]+\.py\b|["'\x60])|\b(?:run|rerun|execute)\b[\t ]+(?:(?:the|this|actual)[\t ]+)?(?:file\b|script\b|python\b|[^\s]+\.py\b|["'\x60])/iu;
const projectChecks = new Set(["run_project_check","run_node_check"]);
const cleanPath = value => value?.replace(/^[.][\\/]/u, "").replaceAll("\\", "/");

export function verificationRequest(prompt) {
  if (noRun.test(prompt)) return undefined;
  if (/\binspect_preview\b/iu.test(prompt) || (/(?:ทดสอบ|ตรวจ|เปิด|\b(?:test|verify|check)\b)/iu.test(prompt) && /(?:หน้าเว็บ|เบราว์เซอร์|\b(?:browser|playwright|web page)\b)/iu.test(prompt))) return { browser: true };
  if (!asksToRun.test(prompt)) return undefined;
  const npm = npmCheck.exec(prompt);
  if (npm) return { npm:npm[1].toLowerCase() };
  const script = scriptCheck.exec(prompt);
  if (script) return { script:cleanPath(script[1] || script[2]) };
  if (asksToRunPython.test(prompt)) {
    const scripts = [...new Set([...prompt.matchAll(pythonFile)].map(match => cleanPath(match.slice(1).find(Boolean))))];
    if (scripts.length === 1) return { python: scripts[0] };
  }
  if (/ตรวจเช็ค|ตรวจเช็ก|ทดสอบลูป|เทสลูป|รัน(?:\s*(?:เทส(?:ต์)?|test|เช็ก|เช็ค))|\b(?:run|rerun|execute|re-run)\s+(?:(?:the|project)\s+)*(?:tests?|checks?|test suite|run_project_check)\b/iu.test(prompt)) return {};
}

export function reportEndsVerification(prompt) {
  const last=prompt.trim().split(/\r?\n/u).at(-1);
  return /^(?:\s*\d+(?:\.|\))\s*|\s*[-*]\s+)?(?:สรุป|รายงานผล|summari[sz]e\b|report\b)/iu.test(last) &&
    !/บันทึก|ส่งออก|สร้างไฟล์|เขียนลง|ลงไฟล์|\b(?:save|write|export|create|upload|send)\b/iu.test(last);
}

export function verificationOutcome(request, events) {
  const lastEdit = events.findLastIndex(event => event.fileChanges?.length);
  const relevant = events.slice(lastEdit + 1).filter(event => {
    if (request.browser) return event.tool === "inspect_preview";
    const detail = event.detail || "";
    const npm = event.tool === "run_project_check" || event.tool === "run_command" ? npmCommand.exec(detail.trim()) : null;
    if (request.npm) return npm?.[1].toLowerCase() === request.npm;
    if (request.python) {
      const run = event.tool === "run_command" ? pythonProgram.exec(detail.trim()) : null;
      const path = cleanPath(run?.[1] || run?.[2] || run?.[3]);
      return path === request.python || (!request.python.includes("/") && path?.endsWith("/" + request.python));
    }
    const node = event.tool === "run_command" ? nodeCommand.exec(detail.trim()) : null;
    if (request.script) {
      const path = cleanPath(event.tool === "run_node_check" ? detail : node?.[1] || node?.[2]);
      return path === request.script || (request.script.indexOf("/") < 0 && path?.endsWith("/" + request.script));
    }
    return projectChecks.has(event.tool) || Boolean(npm || node);
  });
  const check = relevant.at(-1);
  if (check?.status === "Completed" && check.exitCode === 0) return undefined;
  return { status:"unverified", exitCode:Number.isInteger(check?.exitCode) ? check.exitCode : undefined };
}
