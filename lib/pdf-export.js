import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

export async function makePdf(title, content, signal) {
  if (typeof content !== "string" || !content.trim() || content.length > 18000) throw new Error("Enter report text up to 18,000 characters.");
  const escape = text => text.replace(/[&<>"']/g, value => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[value]);
  if (/[^\x00-\x7f]/.test(title + content)) {
    const { chromium } = await import("playwright-core");
    let browser;
    try { browser = await chromium.launch({ channel: "msedge", headless: true, timeout: 10000 }); }
    catch { throw new Error("PDF export with Unicode text needs Microsoft Edge installed."); }
    const cancel = () => { void browser.close().catch(() => {}); };
    signal.addEventListener("abort", cancel, { once: true });
    try {
      signal.throwIfAborted();
      const page = await browser.newPage({ javaScriptEnabled: false });
      await page.route("**/*", route => route.abort());
      await page.setContent("<!doctype html><meta charset=utf-8><style>body{font:14px/1.6 'Leelawadee UI',Tahoma,sans-serif;color:#182033}h1{font-size:25px;color:#5441a6;overflow-wrap:anywhere}main{white-space:pre-wrap;overflow-wrap:anywhere}</style><h1>" + escape(title) + "</h1><main>" + escape(content) + "</main>");
      const bytes = await page.pdf({ format: "A4", margin: { top: "18mm", bottom: "18mm", left: "17mm", right: "17mm" } });
      if (bytes.length > 650000) throw new Error("The PDF is too large to attach.");
      return { filename: title + ".pdf", mediaType: "application/pdf", data: bytes.toString("base64") };
    } finally { signal.removeEventListener("abort", cancel); await browser.close().catch(() => {}); }
  }
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  let page = pdf.addPage([595, 842]);
  let y = 770;
  page.drawText(title.replace(/[^\x20-\x7e]/g, " ").slice(0, 70), { x: 48, y: 795, size: 19, font: bold, color: rgb(.33,.25,.65) });
  for (const paragraph of content.replace(/[^\x20-\x7e\n]/g, " ").split("\n")) {
    const lines = paragraph.match(/.{1,85}(?:\s|$)|.{1,85}/g) || [""];
    for (const line of lines) {
      if (y < 50) { page = pdf.addPage([595, 842]); y = 790; }
      page.drawText(line.trim(), { x: 48, y, size: 10, font });
      y -= 15;
    }
  }
  return { filename: title + ".pdf", mediaType: "application/pdf", data: Buffer.from(await pdf.save()).toString("base64") };
}

