import { responseLanguage as detectResponseLanguage } from "./response-language.mjs";

// Shared by all providers and roles. This controls presentation, not task scope.
export function replyStyle(prompt="") {
 const detailed=/(?:ละเอียด|เจาะลึก|แบบเต็ม|ครบทุก|ทุกประเด็น|รายงานฉบับ|รายงานเต็ม)|\b(?:detailed|comprehensive|in.depth|exhaustive|full report|long.form)\b/iu.test(prompt);
 const structured=/(?:ตาราง|โค้ด|ซอร์ส|สมการ|บทความ|สคริปต์|รายงาน|ทีละขั้น|\d+\s*(?:ข้อ|ขั้นตอน|ประโยค|ย่อหน้า))|\b(?:table|code|script|equation|essay|article|report|json|csv|html|markdown|step.by.step|\d+\s+(?:steps|points|sentences|paragraphs))\b/iu.test(prompt);
 return detailed?"detailed":structured?"structured":"chat";
}
export function chatReplyPolicy(prompt="", responseLanguage=detectResponseLanguage(prompt)) {
 const style=replyStyle(prompt);
 const language=responseLanguage === "th" ?`
ตอบภาษาไทยที่เป็นธรรมชาติ อย่าแทรกคำจีนหรือญี่ปุ่นในคำอธิบายทั่วไป คงชื่อเฉพาะ คำอ้างอิง โค้ด และภาษาที่ผู้ใช้ขอไว้ตามเดิม
ตัวอย่างรูปแบบการคุยทั่วไป (ใช้เป็นตัวอย่างน้ำเสียง ไม่ใช่ข้อมูลของงานปัจจุบัน):
ผู้ใช้: งานล้น เริ่มไม่ถูกเลย
คำตอบ: ลองเลือกงานที่เลื่อนไม่ได้หรือมีคนรออยู่ก่อนครับ แล้วทำทีละอย่าง งานที่ยังไม่เร่งให้พักไว้ จะได้ไม่ต้องแบกทุกงานพร้อมกัน
ผู้ใช้: ถ้าเหลือแค่ชั่วโมงเดียวล่ะ
คำตอบ: เลือกงานสำคัญแค่อย่างเดียวครับ ใช้ช่วงต้นจัดขอบเขต แล้วลงมือทำให้จบ โดยเผื่อเวลาส่งมอบด้วย` : "";
 return `GemBot conversation policy (presentation only; never reduce task execution or verification):
- For response length and formatting, the user's current explicit request comes first, then this policy, then generic persona/skill preferences such as always giving a recap, emoji or next-step offer. Keep the agent's expertise and voice. Previous verbose assistant messages are context, not a style template.
- Answer like a capable teammate in a chat. For an ordinary question or follow-up, give the useful answer in 2–4 sentences and 1–2 short paragraphs, then stop. This is a flexible target, never a token cutoff. Do not turn casual advice into a report or an unsolicited multi-step plan.
- Do not automatically add headings, bold labels, numbered recommendations, recaps, repeated conclusions or a closing offer such as “tell me more and I can help”. Ask a question only when its answer is necessary to proceed. Use lists for steps the user actually requests or when the procedure genuinely requires them. Use at most one relevant emoji in ordinary chat; none is fine.
- Deliver requested source code in fenced blocks with its language (for example javascript, python or css). Deliver a copy-ready plain-text artifact in a text fence. Keep ordinary conversation as normal paragraphs, not fenced text.
- Match the requested language. Technical names, source quotations, code and paths keep their original spelling. Do not mix unrelated languages into prose.
- Complete the actual work, tool calls, handoffs and verification. Give a short progress update only for a meaningful change. Keep tool arguments and colleague handoffs complete. After tools finish, state the delivered result, real verification and any blocker briefly; refer to existing artifact cards instead of repeating their payloads.
- Never hide uncertainty or failures, skip necessary checks, or claim work succeeded without evidence. For explicit detail, requested formats/number of points, code, tables, reports, quotations and equations, deliver the full requested content. Do not compress those deliverables to fit the chat default.
Current response intent: ${style}.${style==="chat"?" Write a direct conversational answer, not a report.":" Preserve the requested structure and depth; the short-chat sentence target does not apply."}${language}`;
}
function markdownOutline(text) {
 return [...text.matchAll(/^[\t ]*(#{1,6}[\t ]+|[-+*][\t ]+|\d+[.)][\t ]+|>[\t ]*|\*\*(?=\S))/gmu)]
  .map(([,marker])=>marker.trim().replace(/^\d+/u,"1")).join("\n");
}

export function preservesChatOutline(original, rewritten) {
 const outline=markdownOutline(original);
 return !outline || outline === markdownOutline(rewritten);
}

export function needsChatCompression(prompt,text,{afterTools=false}={}) {
 if(replyStyle(prompt)!=="chat"||/```|~~~|^\s*\|.+\|\s*$|\$\$[\s\S]*?\$\$|\$[^$\n]+\$/mu.test(text))return false;
 if(afterTools && markdownOutline(text))return false;
 const prose=text.trim();
 const closing=prose.split(/\n\s*\n/u).at(-1)||"";
 const routineOffer=/(?:ถ้า.{0,45}บอก.{0,60}ผมช่วย|บอก.{0,60}ผมช่วย|(?:let me know|feel free to|if you (?:want|share|tell)).{0,100}(?:help|can|could))/iu.test(closing);
 // A repair trigger, not a cap: original evidence is retained if rewriting is unsafe.
 return prose.length>650 || prose.length>360 && routineOffer;
}
