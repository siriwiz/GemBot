import { canonicalMentionText } from "./agent-identity.mjs";
const fenced = /(```[\s\S]*?```|~~~[\s\S]*?~~~)/gu;
export function normalizeDeliveryMentions(text, agents) {
  return text.split(fenced).map((part,index)=>index%2?part:canonicalMentionText(part,agents)).join("");
}
export function needsThaiDelivery(prompt, text) {
  if (!/[\u0e00-\u0e7f]/u.test(prompt) || /(?:ตอบ|เขียน|แปล|ใช้ภาษา).{0,18}(?:อังกฤษ|ญี่ปุ่น|จีน)|\b(?:in English|in Japanese|in Chinese|translate)\b/iu.test(prompt)) return false;
  // Foreign text explicitly supplied by the user or quoted as source data is not drift.
  const prose=text.replace(fenced,"").replace(/`[^`]*`|https?:\/\/[^\s)]+|[A-Za-z]:[\\/][^\s]+|“[^”]*”|「[^」]*」|"[^"\n]*"|^\s*>.*$/gmu,"");
  const foreignRuns=(prose.match(/[\u3040-\u30ff\u4e00-\u9fff]+/gu)||[]).filter(run=>!prompt.includes(run));
  const thai=(prose.match(/[\u0e00-\u0e7f]/gu)||[]).length;
  return foreignRuns.some(run=>run.length>=2) || foreignRuns.join("").length>=4 || thai<6 && (prose.match(/[a-z]/giu)||[]).length>160;
}
export function resultTaskStatus(answer) {
  return answer.error ? "failed" : ["needs_input","blocked","unverified"].includes(answer.outcome?.status) ? answer.outcome.status : "completed";
}

export function safeDeliveryRewrite(original, rewritten) {
  const facts = text => ({
    code: text.match(/```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`]*`/gu) || [],
    // Ordered-list markers are presentation, not measured values.
    numbers: (text.replace(fenced, "").replace(/^\s*\d+[.)]\s+/gmu, "").match(/-?\d+(?:[.,]\d+)*/gu) || []).sort(),
    links: (text.match(/https?:\/\/[^\s)\]]+/gu) || []).sort(),
    paths: (text.match(/[A-Za-z]:[\\/][^\s]+/gu) || []).sort(),
  });
  return Boolean(rewritten.trim()) && JSON.stringify(facts(original)) === JSON.stringify(facts(rewritten));
}
