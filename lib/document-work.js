import { parseDelimited } from "./studio-data";

const limits = { rows: 12000, columns: 100 };

export async function documentText(name, bytes, signal) {
  if (/\.docx$/i.test(name)) {
    const { default: mammoth } = await import("mammoth");
    return (await mammoth.extractRawText({ buffer: bytes })).value.slice(0, 180000);
  }
  if (/\.pdf$/i.test(name)) {
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const task = pdfjs.getDocument({ data: new Uint8Array(bytes), disableFontFace: true, isEvalSupported: false, useSystemFonts: false });
    try {
      const doc = await task.promise;
      let pages = [];
      let characters = 0;
      for (let index = 1; index <= Math.min(doc.numPages, 150); index++) {
        const page = await doc.getPage(index);
        const content = await page.getTextContent();
        const text = content.items.map(item => typeof item.str === "string" ? item.str + (item.hasEOL ? "\n" : " ") : "").join("").trim();
        const remaining = 170000 - characters;
        const slice = text.slice(0, remaining);
        pages.push({ page: index, text: slice });
        characters += slice.length;
        page.cleanup();
        if (slice.length !== text.length || characters >= 170000) break;
      }
      const ocr = characters === 0 && doc.numPages > 0;
      if (ocr) {
        const { ocrPages } = await import("./pdf-ocr");
        pages = await ocrPages(doc, signal);
      }
      return JSON.stringify({ pageCount: doc.numPages, pages, truncated: pages.length < doc.numPages || characters >= 170000, hasText: pages.some(page => page.text), ocr });
    } finally { await task.destroy(); }
  }
  if (!/\.xlsx$/i.test(name)) throw new Error("Choose a PDF, DOCX or XLSX file.");
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(bytes);
  let remaining = limits.rows;
  const sheets = workbook.worksheets.slice(0, 32).map(sheet => {
    const rows = [];
    for (let index = 1; index <= sheet.rowCount && remaining > 0; index++, remaining--) {
      const row = sheet.getRow(index);
      const values = Array.from({ length: Math.min(row.cellCount, limits.columns) }, (_, col) => {
        const cell = row.getCell(col + 1);
        if (typeof cell.value === "number" || typeof cell.value === "boolean") return cell.value;
        if (typeof cell.value?.result === "number" || typeof cell.value?.result === "boolean") return cell.value.result;
        return cell.text.slice(0, 2000);
      });
      rows.push(values);
    }
    return { name: sheet.name, rowCount: sheet.rowCount, columnCount: sheet.columnCount, rows };
  });
  while (Buffer.byteLength(JSON.stringify(sheets)) > 360000) {
    const largest = sheets.reduce((a, b) => a.rows.length >= b.rows.length ? a : b);
    if (largest.rows.length === 0) break;
    largest.rows.splice(Math.floor(largest.rows.length * .75));
  }
  return JSON.stringify({ sheets });
}

export function tableFromFile(name, text, sheet) {
  if (typeof text !== "string" || text.length > 420000) throw new Error("This attachment is too large or unavailable.");
  if (/\.json$/i.test(name)) {
    const rows = JSON.parse(text);
    if (!Array.isArray(rows) || !rows.length || !rows.every(row => row && typeof row === "object" && !Array.isArray(row))) throw new Error("Use a JSON array of records.");
    const columns = [...new Set(rows.flatMap(Object.keys))].slice(0, limits.columns);
    return { columns, rows: rows.slice(0, limits.rows).map(row => columns.map(column => row[column] ?? null)), partial: rows.length > limits.rows };
  }
  let rows;
  let partial = false;
  if (/\.xlsx$/i.test(name)) {
    const sheets = JSON.parse(text).sheets;
    const selected = sheet ? sheets.find(item => item.name === sheet) : sheets[0];
    if (!selected) throw new Error("Choose an existing sheet.");
    rows = selected.rows;
    partial = selected.rowCount > rows.length || selected.columnCount > limits.columns;
  } else if (/\.(csv|tsv)$/i.test(name)) rows = parseDelimited(text, /\.tsv$/i.test(name) ? "\t" : ",");
  else throw new Error("Choose a CSV, TSV, JSON or XLSX attachment.");
  const [header, ...records] = rows;
  if (!header?.length) throw new Error("The table needs a header row.");
  return { columns: header.slice(0, limits.columns).map((value, index) => String(value || "column_" + (index + 1)).trim() || "column_" + (index + 1)), rows: records.slice(0, limits.rows), partial: partial || records.length > limits.rows || header.length > limits.columns };
}

export async function makeSpreadsheet(title, columns, rows) {
  if (!Array.isArray(columns) || !columns.length || columns.length > limits.columns || !Array.isArray(rows) || rows.length > 2000 ||
    ![columns, ...rows].every(row => Array.isArray(row) && row.length <= columns.length && row.every(value => value == null || typeof value === "string" || typeof value === "boolean" || Number.isFinite(value)))) throw new Error("Supply an array of column names and up to 2,000 rows of scalar values.");
  const { default: ExcelJS } = await import("exceljs");
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("Report");
  sheet.addRows([columns, ...rows]);
  sheet.getRow(1).font = { bold: true };
  sheet.views = [{ state: "frozen", ySplit: 1 }];
  const bytes = Buffer.from(await book.xlsx.writeBuffer());
  if (bytes.length > 650000) throw new Error("The spreadsheet is too large to attach to the chat.");
  return { filename: title + ".xlsx", mediaType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", data: bytes.toString("base64") };
}

