import { chartMarkdown, chartReportDocument } from "./chart-report.mjs";
import { localActionRequirement } from "./local-action-intent.mjs";

const asksForOpinion = /(?:คิด|เป็น|ถูกต้อง)[^\r\n]{0,26}(?:ยังไง|อย่างไร|ไหม|มั้ย)|(?:อ่าน|ดู|รีวิว|วิเคราะห์|ตีความ|วิจารณ์|อธิบาย|สรุป|ประเมิน|ตรวจ|เปรียบเทียบ)[^\r\n]{0,24}(?:กราฟ|ชาร์ต|แผนภูมิ|\bchart\b|\bgraph\b|canvas|การ์ด)|\b(?:review|critique|analy[sz]e|explain|inspect|summari[sz]e|look at|what do you think)\b/iu;
const chartWord = /กราฟ|ชาร์ต|แผนภูมิ|\b(?:charts?|graphs?|plots?)\b/iu;
const artifactWord = /การ์ด|\b(?:canvas|artifacts?|cards?)\b/iu;
const inChat = /(?:ใน|จาก|บน)\s*(?:แช[ตท]|เเช[ตท]|บทสนทนา|chat)(?:\b|(?=[\p{L}\p{M}\s]|$))|\b(?:in|from|above in)\s+(?:this |the )?(?:chat|conversation|thread)\b/iu;
const directing = /ดู|อ่าน|สรุป|รีวิว|วิเคราะห์|ตรวจ|อธิบาย|เปรียบเทียบ|คิด[^\r\n]{0,30}(?:ยังไง|อย่างไร)|\b(?:look|read|review|summari[sz]e|analy[sz]e|check|compare|explain|inspect)\b/iu;
const newArtifact = /(?:สร้าง|ทำ|วาด|แสดง|โชว์|ขอ|เพิ่ม|แก้|ปรับ|render|create|make|draw|show|display|update|generate)\s*(?:เป็น\s*|(?:(?:a|the|new|one|two|three|four|[1-4])\s+){1,2})?(?:กราฟ|ชาร์ต|แผนภูมิ|(?:(?:line|bar|column|area|pie|donut|scatter|radar|stacked|horizontal)\s+){0,2}charts?\b|graphs?\b|canvas\b)/iu;

export function chatReviewUsesProject(prompt) {
  if (localActionRequirement(prompt)) return true;
  if (/(?:ไม่ต้อง|ไม่ให้|ห้าม|อย่า|งด)\s*(?:รัน|แก้|ใช้|เปิด|อ่าน)|\b(?:do not|don't|without)\s+(?:use|run|open|write|edit|touch)\b/iu.test(prompt)) return false;
  return /(?:รัน|แก้|แก้ไข|เขียน|สร้าง|บันทึก(?:ลง)?|ส่งออก(?:เป็น)?|เปิดจาก)\s*(?:ไฟล์|โฟลเดอร์|โค้ด|เทสต์|คำสั่ง|โปรเจ[กค]ต์|project|powershell|node|npm)|\b(?:run (?:npm|node|tests?|a command|powershell)|(?:use|open) (?:powershell|the terminal)|save to|write to|patch the|workspace folder|on disk|in (?:the )?(?:project|repo))\b/iu.test(prompt);
}

function reviewKind(prompt) {
  if (localActionRequirement(prompt) || newArtifact.test(prompt) || (!inChat.test(prompt) && /ซอร์สโค้ด|ในเครื่อง|chart implementation|chart source code|\b(?:in|from) (?:the )?(?:project|repo|workspace)\b|\b[\w.-]+\.(?:csv|tsv|xlsx|html|json|jsx?|tsx?)\b/iu.test(prompt))) return undefined;
  if (chartWord.test(prompt) && (asksForOpinion.test(prompt) || inChat.test(prompt))) return "chart";
  if (artifactWord.test(prompt) && asksForOpinion.test(prompt)) return "artifact";
  if (inChat.test(prompt) && directing.test(prompt)) return "chat";
}

export function chatReviewKind(prompt, history) {
  const kind = reviewKind(prompt);
  if (kind !== "chat") return kind;
  const recentUser = history.slice(0, history.findLastIndex(message => message.role === "user"))
    .findLast(message => message.role === "user");
  const previous = reviewKind(recentUser?.content || "");
  return previous === "chart" || previous === "artifact" ? previous : kind;
}

export function chatDocuments(history, documents, chatId) {
  if (!Array.isArray(documents) || !chatId) return [];
  const byId = new Map(documents.filter(doc => doc && typeof doc.id === "string" &&
    (doc.chatId || doc.source?.chatId) === chatId &&
    (!doc.source?.chatId || doc.source.chatId === chatId)).map(doc => [doc.id, doc]));
  const ids = new Set(history.slice(-48).reverse().filter(message => message.role === "assistant")
    .flatMap(message => (Array.isArray(message.events) ? [...message.events].reverse() : []).map(event => event?.documentId).filter(Boolean)));
  return [...ids].filter(id => byId.has(id)).slice(0, 12).flatMap(id => {
    const doc = byId.get(id);
    if (typeof doc.content !== "string") return [];
    const report = chartReportDocument(doc.content);
    return [{ id, chatId, title: typeof doc.title === "string" ? doc.title.slice(0, 120) : "Chat artifact",
      language: typeof doc.language === "string" ? doc.language.slice(0, 24) : undefined,
      content: report ? report.content : doc.content.slice(0, 10000) }];
  });
}

const reportBlocks = /^ {0,3}([~\x60]{3,})(?:prism-report|chart-report|prism-chart|chart|json)[ \t]*\r?\n[\s\S]*?\r?\n {0,3}\1[ \t]*$/gimu;

function inlineReport(content) {
  const markdown = chartMarkdown(content);
  const blocks = [...markdown.matchAll(reportBlocks)];
  return chartReportDocument(content)?.report || blocks.reverse().map(match => chartReportDocument(match[0])?.report).find(Boolean);
}

function chartReviewText(value) {
  if (chartReportDocument(value)) return "";
  return chartMarkdown(value).replace(reportBlocks, block => chartReportDocument(block) ? "" : block).trim();
}

function chartReviewFallback(report, thai) {
  const chart = report?.charts[0];
  if (!chart) return "";
  const unit = chart.unit ? " " + chart.unit : "";
  if (chart.type === "gauge") return thai
    ? "กราฟ “" + report.title + "” แสดงค่า " + chart.value + " จาก " + chart.max + unit + " ครับ"
    : "“" + report.title + "” shows " + chart.value + " out of " + chart.max + unit + ".";
  if (chart.series?.length === 1 && Array.isArray(chart.series[0].values)) {
    const points = chart.series[0].values.flatMap((value,index) => Number.isFinite(value) ? [{value,label:chart.labels[index]}] : []);
    if (points.length > 1) {
      const highest = points.reduce((best,row) => row.value > best.value ? row : best);
      const lowest = points.reduce((best,row) => row.value < best.value ? row : best);
      if (highest.value !== lowest.value) return thai
        ? "จากกราฟ “" + report.title + "” ค่าสูงสุดคือ **" + highest.label + " (" + highest.value + unit + ")** และค่าต่ำสุดคือ **" + lowest.label + " (" + lowest.value + unit + ")** ครับ"
        : "In “" + report.title + "”, **" + highest.label + " (" + highest.value + unit + ")** is highest and **" + lowest.label + " (" + lowest.value + unit + ")** is lowest.";
    }
  }
  return report.summary;
}

export function groundedChartReview(value, context, thai) {
  const text = chartReviewText(value);
  const reports = (context.artifacts || [context.artifact]).flatMap(artifact => artifact?.report ? [artifact.report] : []);
  if (!reports.length) return text;
  const folded = text.toLowerCase();
  const numbers = new Set([...text.matchAll(/(?<![\d.])[-+]?\d+(?:[,.]\d+)*/gu)].map(match => Number(match[0].replaceAll(",", ""))));
  const grounded = reports.every(report => {
    const labels = [report.title, ...report.charts.flatMap(chart => chart.labels || [])];
    const values = report.charts.flatMap(chart => chart.type === "gauge" ? [chart.value] : (chart.series || []).flatMap(series =>
      series.values || series.points?.flatMap(point => [point.x, point.y]) || []));
    return labels.some(label => folded.includes(label.toLowerCase())) && values.some(number => numbers.has(number));
  });
  return grounded ? text : reports.map(report => chartReviewFallback(report, thai)).filter(Boolean).join("\n\n");
}

export function chatReviewContext(kind, prompt, history, documents, chatId) {
  if (!kind) return undefined;
  const reports = [];
  const available = new Map(chatDocuments(history, documents, chatId).map(document => [document.id, document]));
  const recent = history.slice(-48).reverse();
  for (const message of recent.filter(row => row.role === "assistant")) {
    const documentIds = Array.isArray(message.events) ? message.events.map(event => event?.documentId) : [];
    for (const id of [...new Set(documentIds)].reverse()) {
      const document = available.get(id);
      if (!document) continue;
      const report = chartReportDocument(document.content)?.report;
      if (report || kind !== "chart") reports.push(report ? { title:report.title, report } :
        { title:document.title, language:document.language, content:document.content });
    }
    const report = inlineReport(message.content || "");
    if (report) reports.push({ title:report.title, report });
  }
  const distinct = reports.filter((item,index) => reports.findIndex(candidate => candidate.title === item.title) === index);
  const named = distinct.filter(item => item.title.length > 4 && prompt.toLowerCase().includes(item.title.toLowerCase()));
  const explicitTitle = /(?:กราฟชื่อ|ชื่อกราฟ|ชื่อการ์ด|(?:chart|card) (?:called|titled|named))\s*[:：]?\s*["“]([^"”]+)["”]/iu.exec(prompt)?.[1];
  if (explicitTitle && !named.length) return undefined;
  if (named.length > 1) return { artifacts:named.slice(0, 4) };
  if (kind === "chart" && /(?:กราฟ|ชาร์ต|แผนภูมิ)\s*(?:ทั้งสอง|สองใบ|2\s*ใบ)|\b(?:both|two)\s+charts\b/iu.test(prompt)) {
    return distinct.length > 1 ? { artifacts:distinct.slice(0, 2) } : undefined;
  }
  const selected = named[0] || reports[0];
  const prior = history.slice(0, history.findLastIndex(row => row.role === "user"));
  const lastEvents = prior.at(-1)?.events;
  if (selected && (kind !== "chat" || named.length || (Array.isArray(lastEvents) && lastEvents.some(event => available.get(event?.documentId)?.title === selected.title)))) {
    return { artifact: selected };
  }
  if (kind === "chat") {
    const earlier = prior.slice(-6).filter(row => row.content?.trim() && !row.error).map(row => ({
      role:row.role, content:row.content.slice(0, 2400), agent:row.agentName,
    }));
    if (earlier.length) return { messages:earlier };
  }
}
