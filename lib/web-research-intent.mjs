const searchRequest = /(?:หา|ค้นหา|สืบค้น)\s*(?:ข้อมูล|ข่าว|หุ้น|ราคา|แหล่งอ้างอิง)|(?:ค้น(?:หา)?|เสิร์ช|ซิร์ช|สืบค้น|หาข้อมูล)\s*(?:(?:ข้อมูล|ข่าว|แหล่งอ้างอิง)\s*)?(?:(?:บน|จาก|ใน|ผ่าน)\s*)?(?:เว็บ|ออนไลน์|อินเทอร์เน็ต|กูเกิล|วิกิพีเดีย|google|wikipedia)|(?:ใช้|เปิด)\s*web research|\b(?:search|browse|look up|research)\s+(?:(?:on|the|using|with)\s+)*(?:web|internet|online|google|wikipedia)\b|\blook\b[^\r\n]{0,60}\bup online\b|\b(?:use|enable)\s+web research\b/iu;
const currentFacts = /(?:ข่าว[\s\S]{0,50}(?:วันนี้|ล่าสุด|ตอนนี้)|(?:วันนี้|ล่าสุด|ตอนนี้)[\s\S]{0,50}ข่าว|(?:ราคา|เรต|อัตราแลกเปลี่ยน|สภาพอากาศ|พยากรณ์|ตารางแข่ง)[\s\S]{0,35}(?:วันนี้|ล่าสุด|ตอนนี้|ปัจจุบัน)|\b(?:latest|current|today[’\x27]?s?|breaking)\s+(?:news|price|rate|weather|exchange|updates?)\b)/iu;
const researchControl = /^(?:(?:ใช้|เปิด|use|enable)\s*)?web research(?:\s*(?:ไง|ดิ|สิ|เลย|ด้วย|ครับ|ค่ะ|งงไรกัน|ต่อ|please|now))*[.!?\s]*$/iu;
const continuation = /^(?:\s*@[\p{L}\p{N}_-]+\s*)*(?:(?:ทำ|เริ่มทำ|เริ่ม|ดำเนินการ|ตรวจ|ทดสอบ|สรุป|ค้นหา)(?:งาน)?(?:ต่อ|ได้)?(?:เลย|ได้เลย|ให้เสร็จ|จนเสร็จ|ต่อเลย|ด้วย|ครับ|ค่ะ|\s)*|เอาเลย|ตามนั้น|จัดมา|continue|go ahead|proceed|finish it)[.!?\s]*$/iu;
const newRequest = /^(?:\s*@[\p{L}\p{N}_-]+\s*)*(?:งานใหม่|เริ่มงานใหม่|คนละงาน|เรื่องใหม่|(?:new|separate|unrelated)\s+(?:task|project|request|topic)\b)/iu;
const readBeforeLink = /(?:สรุป|อ่าน|เปิด|เช็ก|เช็ค|ตรวจ|ดู|รีวิว|วิเคราะห์|เปรียบเทียบ|แปล)(?:\s*(?:ใจความ|เนื้อหา|บทความ|ข้อมูล|ให้หน่อย|ให้ดู|เว็บ|หน้าเว็บ|เว็บไซต์|ลิงก์|ลิงค์|จาก|ของ|นี้|หน่อย)){0,6}\s*[:：]?\s*(?:https?:\/\/|\[)|\b(?:open|read|visit|inspect|summari[sz]e|summary of|review|check|analy[sz]e|compare|translate)\s+(?:(?:the|this|these|a|from|of|at|following|link|links|url|page|website|article|content|please)\s+){0,7}(?:https?:\/\/|\[)/iu;
const readAfterLink = /^\s*(?:\)?\s*)?(?:ช่วย\s*|แล้ว\s*|please\s+)?(?:สรุป|อ่าน|เปิด|รีวิว|แปล|วิเคราะห์|เช็ก|เช็ค|ตรวจ|ดู|\b(?:summari[sz]e|read|open|review|analy[sz]e|translate|check)\b)/iu;
const noSearch = /(?:ไม่ต้อง|ไม่ให้|ห้าม|อย่า|งด|ไม่)\s*(?:ใช้\s*web research|(?:ค้น(?:หา)?|เสิร์ช|หาข้อมูล)\s*(?:จาก\s*)?(?:เว็บ|ออนไลน์|อินเทอร์เน็ต|วิกิพีเดีย|google|wikipedia))|\b(?:do not|don't|never|no)\s+(?:search|browse|use web research|web search)\b/iu;
const noRead = /(?:ไม่ต้อง|ไม่ให้|ห้าม|อย่า|งด)\s*(?:ใช้\s*web research|(?:ใช้|เข้า)\s*(?:เว็บ|อินเทอร์เน็ต|ออนไลน์))|\b(?:do not|don't|never)\s+(?:browse|use web research)\b|(?:ไม่ต้อง|ไม่ให้|ห้าม|อย่า|งด|ไม่)\s*(?:เปิด|อ่าน|เข้า)\s*(?:เว็บ|ลิงก์|ลิงค์|เว็บไซต์|https?:\/\/)|\b(?:do not|don't|never)\s+(?:open|read|visit)\s+(?:(?:the|this|any|these)\s+)?(?:links?|sites?|pages?|urls?|https?:\/\/)/iu;

export function researchUrl(value) {
  if (typeof value !== "string") return undefined;
  try {
    const url = new URL(value);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.port) return undefined;
    url.hash = "";
    return url.href;
  } catch { return undefined; }
}

export function webResearchScope(prompt) {
  const request = prompt.replace(/\u0060{3}[\s\S]*?(?:\u0060{3}|$)|\u0060[^\u0060\r\n]*\u0060/gu, " ");
  const links = new Set();
  if (!noRead.test(request)) {
    for (const match of request.matchAll(/https?:\/\/[^\s<>"'\u0060\u201c\u201d\u2018\u2019\[\]]+/giu)) {
      const after = request.slice(match.index + match[0].length);
      if (!readBeforeLink.test(request) && !readAfterLink.test(after)) continue;
      let value = match[0].replace(/[.,;!?]+$/u, "");
      while (value.endsWith(")") && value.split(")").length > value.split("(").length) value = value.slice(0, -1);
      const url = researchUrl(value);
      if (url) links.add(url);
    }
  }
  const search = !noSearch.test(request) && !noRead.test(request) && (searchRequest.test(request) || researchControl.test(request.trim()) || currentFacts.test(request));
  return { search, links, searchAllowed: !noSearch.test(request) && !noRead.test(request) && (!links.size || search), readAllowed: !noRead.test(request) };
}

// Only a user follow-up may inherit research intent. Old assistant refusals and memory cannot enable it.
export function resolveResearchRequest(prompt, history = [], inherited = "") {
  const follow = value => continuation.test(value.trim()) || researchControl.test(value.trim());
  const parts = [prompt];
  if (!newRequest.test(prompt) && follow(prompt)) {
    const last = history.findLastIndex(message => message.role === "user");
    for (const message of history.slice(0, last).filter(message => message.role === "user").slice(-16).reverse()) {
      parts.unshift(message.content.slice(0, 2000));
      if (!follow(message.content)) break;
    }
  }
  if (inherited && !newRequest.test(prompt)) parts.unshift(inherited.slice(0, 6000));
  const request = [...new Set(parts)].join("\n");
  const scope = webResearchScope(request);
  // A restriction in the newest instruction always wins over inherited context.
  const current = prompt.replace(/\x60{3}[\s\S]*?(?:\x60{3}|$)|\x60[^\x60\r\n]*\x60/gu, " ");
  if (noSearch.test(current) || noRead.test(current)) { scope.search = false; scope.searchAllowed = false; }
  if (noRead.test(current)) { scope.links.clear(); scope.readAllowed = false; }
  // A child agent cannot override the user's network restriction by calling its assignment a new task.
  if (inherited && (noSearch.test(inherited) || noRead.test(inherited))) { scope.search = false; scope.searchAllowed = false; }
  if (inherited && noRead.test(inherited)) { scope.links.clear(); scope.readAllowed = false; }
  return { ...scope, request };
}
