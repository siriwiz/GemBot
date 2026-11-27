import { createHash } from "node:crypto";
import { parseDelimited } from "./studio-data";

export const fingerprint = value => createHash("sha256").update(value).digest("hex");
const html = value => String(value).replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);

export function readSalesCsv(content, field = "") {
  const [header = [], ...body] = parseDelimited(content.replace(/^\uFEFF/, ""), ",");
  const rows = body.filter(row => row.some(cell => cell.trim()));
  if (header.length < 2 || !rows.length || rows.some(row => row.length !== header.length)) throw new Error("Choose a CSV with a header and a consistent number of columns.");
  const number = /^-?\d{1,16}(?:\.\d{1,6})?$/;
  const requested = field.trim().toLowerCase();
  const valueIndex = requested ? header.findIndex(name => name.trim().toLowerCase() === requested) :
    header.findIndex((_, col) => col > 0 && rows.every(row => number.test(row[col].trim())));
  if (valueIndex < 0 || !rows.every(row => number.test(row[valueIndex].trim()))) throw new Error("Choose a numeric value column by its CSV header. Use decimal values such as 120 or 120.25.");
  const labelIndex = valueIndex === 0 ? 1 : 0;
  const values = rows.map(row => {
    const value = row[valueIndex].trim();
    const [whole, fraction = ""] = value.replace(/^-/, "").split(".");
    return { label: row[labelIndex].trim(), units: (BigInt(whole) * 1_000_000n + BigInt(fraction.padEnd(6, "0"))) * (value.startsWith("-") ? -1n : 1n) };
  });
  return { field: header[valueIndex], values };
}

export function decimal(units) {
  const positive = units < 0n ? -units : units;
  const fraction = String(positive % 1_000_000n).padStart(6, "0").replace(/0+$/, "");
  return (units < 0n ? "-" : "") + String(positive / 1_000_000n) + (fraction ? "." + fraction : "");
}

export function baselineCsv(source, field) {
  const { field: column, values } = readSalesCsv(source, field);
  let total = 0n;
  for (const row of values) total += row.units;
  return { column, rows: values.length, total: decimal(total), sourceSha256: fingerprint(source) };
}

export function buildCsvReport(source, field, sourcePath) {
  const { field: column, values } = readSalesCsv(source, field);
  const total = decimal(values.reduce((sum, row) => sum + row.units, 0n));
  const magnitude = units => units < 0n ? -units : units;
  const max = values.reduce((peak, row) => magnitude(row.units) > peak ? magnitude(row.units) : peak, 1n);
  const rows = values.map(row => "<tr><th scope=\"row\">" + html(row.label) + "</th><td data-value>" + decimal(row.units) +
    "</td><td><meter min=\"0\" max=\"100\" value=\"" + Number(magnitude(row.units) * 100n / max) + "\"></meter></td></tr>").join("\n");
  return "<!doctype html>\n<html lang=\"en\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>CSV Report</title><style>" +
    "body{margin:0;background:#eff3f6;color:#142332;font:16px system-ui}main{max-width:950px;margin:48px auto;padding:0 24px}header{padding:28px;background:#102a43;color:white;border-radius:16px}h1{margin:8px 0}strong{font-size:2.4rem}section{margin-top:24px;padding:24px;background:white;border-radius:16px;overflow:auto}table{border-collapse:collapse;width:100%;text-align:left}th,td{padding:12px 8px;border-bottom:1px solid #dce5ed}meter{width:100%;min-width:75px;accent-color:#1575bf}p{overflow-wrap:anywhere}</style></head>" +
    "<body><main><header><p>" + html(sourcePath) + "</p><h1>" + html(column) + "</h1><strong data-total>" + total +
    "</strong><p>" + values.length + " rows</p></header><section><h2>Values by row</h2><table><thead><tr><th>Label</th><th>Value</th><th>Magnitude</th></tr></thead><tbody>" +
    rows + "</tbody></table></section></main></body></html>\n";
}

export function verifyCsvReport(source, field, report, baseline) {
  const actual = baselineCsv(source, field);
  const observed = report.match(/<strong data-total>([^<]+)<\/strong>/)?.[1];
  const cells = [...report.matchAll(/<th scope="row">([^<]*)<\/th><td data-value>([^<]+)<\/td>/g)];
  const { values } = readSalesCsv(source, field);
  const mismatches = [];
  if (baseline.sourceSha256 !== actual.sourceSha256) mismatches.push("The source CSV changed during the mission.");
  if (observed !== actual.total) mismatches.push("Expected total " + actual.total + ", report shows " + (observed || "no total") + ".");
  if (cells.length !== values.length || cells.some((row, index) => !values[index] || row[1] !== html(values[index].label) || row[2] !== decimal(values[index].units))) mismatches.push("The report table differs from the CSV.");
  return { passed: !mismatches.length, ...actual, reportSha256: fingerprint(report), mismatches };
}

