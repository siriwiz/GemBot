import { attachmentTool } from "./studio-data";

export function inspectAttachment(args, files) {
  const text = files.get(args.name);
  if (typeof text !== "string") throw new Error("Choose a file returned by list_attachments.");
  const count = Number.isInteger(args.count) ? Math.max(1, Math.min(10, args.count)) : 5;
  const start = Number.isInteger(args.start) ? Math.max(1, args.start) : 1;
  if (/\.pdf$/i.test(args.name)) {
    const pdf = JSON.parse(text);
    return { pageCount: pdf.pageCount, hasText: pdf.hasText, ocr: pdf.ocr, truncated: pdf.truncated, pages: pdf.pages.slice(start - 1, start - 1 + count).map(page => ({ ...page, text: page.text.slice(0, 1200) })) };
  }
  if (/\.xlsx$/i.test(args.name)) return { sheets: JSON.parse(text).sheets.map(sheet => ({
    name: sheet.name, rowCount: sheet.rowCount, columnCount: sheet.columnCount, availableRows: sheet.rows.length, columns: sheet.rows[0]?.slice(0, 35),
  })) };
  if (/\.docx$/i.test(args.name)) return { text: text.slice((start - 1) * 1600, (start - 1 + count) * 1600), next: (start - 1 + count) * 1600 < text.length ? start + count : null };
  return attachmentTool("summarize_attachment", args, files);
}

