import { load } from "cheerio/slim";

const tableRequest = /(?:ทำ|จัด|สร้าง|แสดง|สรุป|จัดเป็น|ตอบ|ขอ)\s*(?:(?:เป็น|ในรูปแบบ)\s*)?ตาราง|\b(?:as|in|into|return|create|make|show|give|produce)\s+(?:(?:me|a|the|an|markdown|comparison)\s+){0,4}table\b|\bmarkdown\s+table\b/iu;
const artifactRequest = /(?:สร้าง|ทำ|เขียน|ส่งออก|บันทึก(?:ลง)?|เปิดใน)\s*(?:(?:เป็น|ไฟล์|เว็บ|ใน)\s*)?(?:html|csv|xlsx|excel|canvas)|(?:ตาราง|table)\s*(?:แบบ\s*)?(?:html|csv|xlsx|excel)|\b(?:html|csv|xlsx|excel)\s+(?:table|file)\b|\b(?:as|in|into)\s+(?:(?:an?|the)\s+)?(?:html|csv|xlsx|excel|canvas)\b/iu;
const markdownFence = /^([~\x60]{3,})(?:markdown|md)[ \t]*\r?\n([\s\S]*?)\r?\n\1$/iu;
const htmlFence = /^([~\x60]{3,})(?:html)?[ \t]*\r?\n([\s\S]*?)\r?\n\1$/iu;
const htmlBlocks = /^([~\x60]{3,})html[ \t]*\r?\n([\s\S]*?)\r?\n\1[ \t]*$/gimu;
const htmlStart = /^(?:<!doctype\s+html|<html\b|<table\b|<div\b|<section\b|<main\b)/iu;
const cleanCell = value => value.replace(/\s+/gu," ").trim().replace(/[\\|\x60*_\[\]<>]/gu,"\\$&");

export function requestsChatTable(prompt) {
  return tableRequest.test(prompt) && !artifactRequest.test(prompt);
}

function cells(line) {
  return line.trim().replace(/^\|/u,"").replace(/(?<!\\)\|$/u,"").split(/(?<!\\)\|/u);
}

function hasMarkdownTable(text) {
  const lines=text.split(/\r?\n/u);
  let fence;
  for(let i=0;i<lines.length-2;i++) {
    const marker=lines[i].trimStart().match(/^[~\x60]{3,}/u)?.[0];
    if(marker){if(!fence)fence=marker;else if(marker.startsWith(fence))fence=undefined;continue;}
    if(fence)continue;
    const head=cells(lines[i]);
    const separator=cells(lines[i+1]);
    const row=cells(lines[i+2]);
    if(head.length>1 && head.length===separator.length && head.length===row.length &&
      separator.every(cell=>/^\s*:?-{3,}:?\s*$/u.test(cell)) && row.some(cell=>cell.trim())) return true;
  }
  return false;
}

export function chatTableOutput(value) {
  let text=value.trim();
  const markdown=markdownFence.exec(text);
  if(markdown)text=markdown[2].trim();
  const safeMarkdown=text.replace(htmlBlocks,"").trim();
  if(hasMarkdownTable(safeMarkdown)) return safeMarkdown;
  const blocks=[...text.matchAll(htmlBlocks)];
  const fencedHtml=htmlFence.exec(text);
  const html=(fencedHtml?.[2] || (blocks.length===1 ? blocks[0][2] : text)).trim();
  if(!htmlStart.test(html)) return "";
  if(html.length>100000)return "";

  // Extract visible text only. The source HTML is never rendered or executed.
  const $=load(html);
  $("head, script, style, template, noscript, iframe, svg, button, form, [hidden], [aria-hidden='true']").remove();
  const tables=$("table");
  if(tables.length!==1)return "";
  const table=tables.first();
  if(table.find("[colspan], [rowspan]").length)return "";
  const rows=table.find("tr").toArray().map(row=>$(row).children("th,td").toArray().map(cell=>cleanCell($(cell).text())));
  const columns=rows[0]?.length;
  if(!columns || columns<2 || columns>30 || rows.length<2 || rows.length>100 || rows.some(row=>row.length!==columns))return "";
  const formatted=[rows[0],rows[0].map(()=>"---"),...rows.slice(1)].map(row=>"| "+row.join(" | ")+" |").join("\n");
  const placeholder="PRISM_TABLE_BOUNDARY";
  table.replaceWith("<span>"+placeholder+"</span>");
  $("p, h1, h2, h3, h4, div, section, footer, li, br").each((_index,element)=>$(element).append("\n"));
  const parts=$("body").text().split(placeholder);
  const prose=part=>part?.split(/\r?\n/u).map(line=>cleanCell(line)).filter(Boolean).slice(0,12).join("\n\n");
  return [prose(parts[0]),formatted,prose(parts[1])].filter(Boolean).join("\n\n");
}
