export const chartTypes = {
  bar: "Column", horizontal: "Horizontal bar", stacked: "Stacked bar", line: "Line", area: "Area",
  pie: "Pie", donut: "Donut", scatter: "Scatter", radar: "Radar", gauge: "Gauge",
};

const categoryTypes = ["bar", "horizontal", "stacked", "line", "area", "pie", "donut", "radar"];
const validText = (value, limit) => typeof value === "string" && value.trim() && value.length <= limit;
const numeric = value => typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= 1e15;

export function availableTypes(chart) {
  if (chart.type === "scatter" || chart.type === "gauge") return [chart.type];
  return categoryTypes.filter(type => {
    if (type === "pie" || type === "donut") {
      const values = chart.series[0].values;
      return chart.series.length === 1 && values.length <= 12 && values.every(value => numeric(value) && value >= 0) && values.some(value => value > 0);
    }
    if (type === "radar") return chart.labels.length >= 3 && chart.labels.length <= 10 && chart.series.every(series => series.values.every(value => numeric(value) && value >= 0)) && chart.series.some(series => series.values.some(value => value > 0));
    return true;
  });
}

function parseChart(value) {
  const type = value?.type || "bar";
  if (!Object.hasOwn(chartTypes, type)) return null;
  const text = (key, length) => validText(value[key], length) ? value[key].trim() : "";
  const common = { type, title: text("title", 120), unit: text("unit", 30), xLabel: text("xLabel", 64), yLabel: text("yLabel", 64),
    ...(value?.showPercent === true ? { showPercent: true } : {}), ...(value?.showTotal === true ? { showTotal: true } : {}) };
  if (type === "gauge") {
    const min = value.min ?? 0;
    if (![min, value.max, value.value].every(numeric) || value.max <= min || value.value < min || value.value > value.max) return null;
    return { ...common, min, max: value.max, value: value.value };
  }
  const series = value.series;
  if (!Array.isArray(series) || !series.length || series.length > 5 || !series.every(row => validText(row?.label, 64))) return null;
  if (type === "scatter") {
    if (!series.every(row => Array.isArray(row.points) && row.points.length && row.points.length <= 100 &&
      row.points.every(point => numeric(point?.x) && numeric(point?.y)))) return null;
    return { ...common, series };
  }
  const labels = Array.isArray(value.labels) ? value.labels.map(label => numeric(label) ? String(label) : label) : null;
  if (!labels?.length || labels.length > 60 || !labels.every(label => validText(label, 80))) return null;
  if (!series.every(row => Array.isArray(row.values) && row.values.length === labels.length &&
    row.values.every(number => number === null || numeric(number)) && row.values.some(numeric))) return null;
  const chart = { ...common, labels, series };
  return availableTypes(chart).includes(type) ? chart : null;
}

export function parseChartReport(text) {
  if (typeof text !== "string" || text.length > 48000) return null;
  try {
    const item = JSON.parse(text);
    const direct = validateReport(item);
    if (direct) return direct;
    // Some model adapters return a chart tool request as text. Its data can be rendered directly.
    const calls = Array.isArray(item) ? item : item?.tool_calls || [item];
    if (calls.length !== 1) return null;
    const call = calls[0]?.function || calls[0];
    if (call?.name !== "create_chart_report") return null;
    const args = typeof call.arguments === "string" ? JSON.parse(call.arguments) : call.arguments;
    return validateReport(typeof args?.report === "string" ? JSON.parse(args.report) : args?.report);
  } catch { return null; }
}

function validateReport(item) {
  if (!validText(item?.title, 120)) return null;
  const inputs = Array.isArray(item.charts) ? item.charts.slice(0, 4) : [item.chart || (Object.hasOwn(chartTypes, item.type) ? item : null)];
  const charts = inputs.map(parseChart).filter(Boolean);
  if (!charts.length) return null;
  const metrics = Array.isArray(item.metrics) ? item.metrics.slice(0, 6).filter(row =>
    validText(row?.label, 64) && (validText(row.value, 60) || numeric(row.value))) : [];
  return { title: item.title, summary: typeof item.summary === "string" ? item.summary.slice(0, 4000) : "", metrics, charts };
}

const chartLanguages = new Set(["prism-report", "chart", "chart-report", "prism-chart", "json"]);
export const isChartLanguage = language => !language || chartLanguages.has(language.toLowerCase());
const reportFence = "~".repeat(3) + "prism-report\n";

export function chartReportDocument(input) {
  let text = typeof input === "string" ? input.trim() : JSON.stringify(input);
  if (!text || text.length > 48000) return null;
  text = text.replace(/^<tool_call>\s*([\s\S]*?)\s*<\/tool_call>$/i, "$1");
  const fenced = text.match(/^([~\x60]{3,})([a-z-]*)[ \t]*\r?\n([\s\S]*?)\r?\n\1$/i);
  if (fenced && isChartLanguage(fenced[2])) text = fenced[3];
  const report = parseChartReport(text);
  return report ? { report, content: reportFence + JSON.stringify(report) + "\n~~~" } : null;
}

function jsonEnd(source, start) {
  let depth = 0;
  let quoted = false;
  for (let index = start; index < Math.min(source.length, start + 48000); index++) {
    const char = source[index];
    if (quoted && char === "\\") index++;
    else if (char === '"') quoted = !quoted;
    else if (!quoted && (char === "{" || char === "[")) depth++;
    else if (!quoted && (char === "}" || char === "]") && --depth === 0) return index + 1;
  }
  return -1;
}

export function chartMarkdown(source) {
  if (typeof source !== "string" || !source.includes("{")) return source;
  const lines = /^ {0,3}(~{3,}|\x60{3,}|\{|\[)[^\r\n]*/gm;
  let fence;
  let copied = 0;
  let output = "";
  for (let line; (line = lines.exec(source));) {
    const marker = line[1];
    if (marker !== "{" && marker !== "[") {
      if (!fence) fence = marker;
      else if (fence && marker[0] === fence[0] && marker.length >= fence.length && line[0].trim() === marker) fence = undefined;
      continue;
    }
    if (fence) continue;
    const start = line.index + line[0].indexOf(marker);
    const end = jsonEnd(source, start);
    if (end < 0 || !/^[ \t]*(?:\r?\n|$)/.test(source.slice(end))) continue;
    const doc = chartReportDocument(source.slice(start, end));
    if (!doc) continue;
    output += source.slice(copied, line.index) + "\n\n" + doc.content + "\n\n";
    copied = end;
    lines.lastIndex = end;
  }
  return output + source.slice(copied);
}

// A request to show a chart in chat can be fulfilled without creating a project file.
export function inlineChartRequest(prompt) {
  const chart = /(?:\b(?:charts?|graphs?|plots?)\b|กราฟ|แผนภูมิ|ชาร์ต)/i.test(prompt);
  const create = /(?:\b(?:create|show|plot|draw|make|compare|generate|render|visualize)\b|สร้าง|ทำ|วาด|แสดง|เปรียบเทียบ|ขอ)/i.test(prompt);
  const inChat = /(?:\b(?:in|into)\s+(?:(?:this|the|our)\s+)?(?:chat|room|conversation)\b|ใน(?:ห้อง|แช[ตท]|เเช[ตท])|ตรงนี้)/i.test(prompt);
  const otherDestination = /(?:\b(?:files?|directories|folders?|powershell|commands?|patch|edit|modify|export|download|save|html|canvas|website|dashboard)\b|ไฟล์|โฟลเดอร์|บันทึก|ส่งออก|ดาวน์โหลด|รันคำสั่ง|แก้ไข|เว็บ)/i.test(prompt);
  const otherAction = /จำไว้|จดจำ|เก็บ.*memory|\b(?:remember|memorize)\b/iu.test(prompt);
  return chart && (create || inChat || isChartFollowup(prompt)) && !otherDestination && !otherAction;
}

const monthLabel = /(?:ม\.ค\.|ก\.พ\.|มี\.ค\.|เม\.ย\.|พ\.ค\.|มิ\.ย\.|ก\.ค\.|ส\.ค\.|ก\.ย\.|ต\.ค\.|พ\.ย\.|ธ\.ค\.|January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Oct|Nov|Dec)/iu.source;
const monthValue = new RegExp("(" + monthLabel + ")\\s*(?:[:=–-]\\s+|[:=]\\s*)?([+-]?(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d+)?)(?![\\d.,]\\d)\\s*(ชิ้น|บาท|หน่วย|items|USD|THB)?", "giu");
const monthSeparator = /^(?:\s|[,;/]|และ|กับ|and)*$/iu;
const followupChart = /^(?:ทำ(?:เป็น)?|สร้าง|แสดง|วาด|ขอ)\s*(?:เป็น\s*)?(?:กราฟ|แผนภูมิ)(?:เส้น|แท่ง)?(?:\s*(?:ให้ดู|ในแช[ตท]|สิ|หน่อย|ที|ครับ|ค่ะ))*\s*[.!?]?$/iu;

export function isChartFollowup(prompt) {
  const request = prompt.trim().replace(/^(?:@[\p{L}\p{N}_-]+(?:\s*[:：]\s*|\s+))+/u, "");
  return followupChart.test(request) ||
    /^(?:(?:charts?|graphs?|กราฟ|แผนภูมิ|ชาร์ต)\s*(?:ทำ|จัด|เอา)\s*(?:เลย|ให้หน่อย|หน่อย|ที)|(?:ทำ|จัด|วาด|สร้าง)\s*(?:เป็น\s*)?(?:charts?|graphs?|กราฟ|แผนภูมิ|ชาร์ต)\s*(?:เลย|ให้หน่อย|หน่อย|ที)?|(?:make|draw|show|create)\s+(?:it\s+as\s+)?(?:a\s+)?(?:chart|graph)|chart\s+(?:it|that|this))[.!?]?$/iu.test(request);
}

export function chartFromPreviousRating(reply) {
  if (!reply) return null;
  const scores = [...reply.matchAll(/(?<![.\d/])(\d+(?:\.\d+)?)\s*\/\s*(5|10|100)(?![.\d/])/gu)];
  if (scores.length !== 1) return null;
  const score = scores[0];
  const heading = reply.slice(Math.max(0, score.index - 150), score.index);
  if (!/(?:\b(?:verdict|rating|score)\b|คะแนน|ให้คะแนน)[^\r\n]{0,100}(?:\s|\*)*$/iu.test(heading)) return null;
  const value = Number(score[1]), max = Number(score[2]);
  if (value > max) return null;
  const thai = /[\u0e01-\u0e5b]/u.test(reply);
  return {
    title: thai ? "คะแนนประเมินจากคำตอบก่อนหน้า" : "Rating from the previous reply",
    summary: thai ? "คำตอบก่อนหน้าระบุคะแนน " + value + "/" + max + " เพียงค่าเดียว" : "The previous reply gives one rating: " + value + "/" + max + ".",
    chart: { type: "gauge", unit: "/" + max, min: 0, max, value },
  };
}

export function chartFromConversation(history, prompt) {
  const followup = isChartFollowup(prompt);
  const latest = history.findLastIndex(message => message.role === "user");
  const source = followup
    ? history.slice(0, latest).filter(message => message.role === "user").reverse().find(message => !isChartFollowup(message.content))?.content
    : prompt;
  if (!source || !inlineChartRequest(source)) return null;
  // This path plots values supplied explicitly in a short, simple request.
  if (source.length > 450 || (!followup && /สรุป|วิเคราะห์|คำนวณ|อธิบาย|พยากรณ์|สุ่ม|ค่าเฉลี่ย|สะสม|ร้อยละ|เปอร์เซ็นต์|%|\b(?:summari[sz]e|analy[sz]e|calculate|explain|forecast|average|cumulative|percent)\b/iu.test(source))) return null;
  const rows = [...source.matchAll(monthValue)];
  if (rows.length < 2 || rows.length > 12) return null;
  for (let i = 1; i < rows.length; i++) {
    if (!monthSeparator.test(source.slice(rows[i - 1].index + rows[i - 1][0].length, rows[i].index))) return null;
  }
  const rest = source.slice(rows.at(-1).index + rows.at(-1)[0].length).trim();
  const tail = followup ? rest.split(/\s*(?:แล้ว)?สรุป|\s+and\s+summari[sz]e/iu, 1)[0].trim() : rest;
  const named = tail.match(/^(?:[,.;]\s*)?(?:ตั้งชื่อ(?:กราฟ)?(?:ว่า)?|ชื่อกราฟ(?:ว่า)?|(?:chart\s+)?title(?:d)?)\s*[:=]?\s*["“'‘]?([^"”'’\r\n]{1,120})["”'’]?\s*$/iu);
  if (tail && !named && !/^(?:[,.;]\s*)?(?:แล้ว)?\s*(?:ทำ|สร้าง|แสดง|วาด)?\s*(?:กราฟ|แผนภูมิ)(?:เส้น|แท่ง)?(?:\s*(?:ให้ดู|ในแช[ตท]|สิ|หน่อย|ที|ครับ|ค่ะ))*[.!?]?$/iu.test(tail)) return null;
  const kinds = source.slice(0, rows[0].index) + (named ? "" : "\n" + tail);
  if (/แนวนอน|กราฟ(?:พื้นที่|วงกลม|ซ้อน|เรดาร์|กระจาย)|โดนัท|เกจ|\b(?:area|pie|donut|doughnut|stacked|horizontal|radar|scatter|gauge)\b/iu.test(kinds)) return null;
  const line = /กราฟเส้น|แผนภูมิเส้น|\bline\b/iu;
  const type = followup && /กราฟแท่ง|แผนภูมิแท่ง/iu.test(prompt) ? "bar" : line.test(prompt) || line.test(kinds) ? "line" : "bar";
  const labels = rows.map(row => row[1]);
  const values = rows.map(row => Number(row[2].replaceAll(",", "")));
  const units = [...new Set(rows.flatMap(row => row[3] ? [row[3]] : []))];
  if (units.length > 1 || new Set(labels.map(label => label.toLowerCase())).size !== labels.length || !values.every(numeric)) return null;
  const sales = /ยอดขาย|\bsales\b/iu.test(source.slice(0, rows[0].index));
  const thai = /[\u0e01-\u0e5b]/u.test(source);
  const label = sales ? (thai ? "ยอดขาย" : "Sales") : (thai ? "ค่า" : "Value");
  const title = named?.[1].trim() || (sales ? (thai ? "ยอดขายรายเดือน" : "Monthly sales") : (thai ? "ข้อมูลรายเดือน" : "Monthly data"));
  return { title, chart: { type, labels, unit: units[0] || "", series: [{ label, values }] } };
}

export function chartFromCurrentData(prompt) {
  const type = /\b(?:pie\s+chart|donut\s+chart|line\s+chart|bar\s+chart)\b|กราฟ(?:วงกลม|โดนัท|เส้น|แท่ง)/iu.exec(prompt)?.[0].toLowerCase();
  const marker = /(?:^|\n)\s*ข้อมูล\s*[:：]\s*/iu.exec(prompt);
  if (!type || !marker || requestedChartCount(prompt) > 1) return null;
  if (/แนวนอน|แนวตั้ง|\b(?:horizontal|stacked|scatter)\b|เปรียบเทียบ|คำนวณ|พยากรณ์|เฉลี่ย|สะสม/iu.test(prompt)) return null;
  const text = prompt.slice(marker.index + marker[0].length);
  const dataLine = /^\s*(?:[-*•]\s*)?([\p{L}\p{M}][\p{L}\p{M}\d .()/_-]{0,78}?)\s*[:：]?\s+([+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)\s*(บาท|คน|ชิ้น|หน่วย)\s*$/iu;
  const lines = text.split(/\r?\n/u).filter(line => line.trim());
  const rows = [];
  while (rows.length < lines.length) {
    const row = dataLine.exec(lines[rows.length]);
    if (!row) break;
    rows.push(row);
  }
  if (rows.length < 2 || rows.length > 60 || lines.slice(rows.length).some(line => dataLine.test(line))) return null;
  const values = rows.map(row => Number(row[2].replaceAll(",", "")));
  const labels = rows.map(row => row[1].trim());
  const units = new Set(rows.map(row => row[3]));
  if (units.size !== 1 || new Set(labels).size !== labels.length || !values.every(numeric)) return null;
  const unit = rows[0][3];
  const chartType = /pie|วงกลม/u.test(type) ? "pie" : /donut|โดนัท/u.test(type) ? "donut" : /line|เส้น/u.test(type) ? "line" : "bar";
  const total = values.reduce((sum, value) => sum + value, 0);
  const partOfTotal = chartType === "pie" || chartType === "donut";
  if (partOfTotal && (labels.length > 12 || values.some(value => value < 0) || total <= 0)) return null;
  const request = prompt.slice(0, marker.index);
  const named = prompt.match(/(?:ตั้งชื่อ(?:กราฟ)?(?:ว่า)?|ชื่อกราฟ(?:ว่า)?)\s*["“]([^"”\r\n]+)["”]/u)?.[1];
  const heading = request.split(/\r?\n/u).find(line => line.toLowerCase().includes(type)) || "";
  const inferredTitle = heading.slice(heading.toLowerCase().indexOf(type) + type.length)
    .replace(/^\s*(?:แสดง|เปรียบเทียบ)\s*/u, "").trim();
  const title = named || inferredTitle || "ข้อมูลจากคำขอล่าสุด";
  const seriesLabel = /ค่าใช้จ่าย/u.test(title) ? "ค่าใช้จ่าย" : /ผู้ใช้งาน/u.test(title) ? "ผู้ใช้งาน" : /ยอดขาย/u.test(title) ? "ยอดขาย" : "ค่า";
  const showPercent = partOfTotal && /เปอร์เซ็นต์|ร้อยละ|percentage/u.test(text);
  const showTotal = partOfTotal && /ยอดรวม|รวมทั้งหมด/u.test(text);
  const chart = { type: chartType, unit, labels, series: [{label: seriesLabel, values}], showPercent, showTotal };
  const summary = chartType === "line" && /สูงสุด/u.test(text)
    ? labels[values.indexOf(Math.max(...values))] + " สูงสุดที่ " + Math.max(...values).toLocaleString("th-TH") + " " + unit : "";
  return { title: title.slice(0, 120), summary, chart };
}


export function requestedChartCount(prompt) {
  const count = prompt.match(/(?:\b([1-9]\d*)\s+charts?\b|([1-9]\d*)\s*(?:กราฟ|แผนภูมิ))/iu);
  if (!count || /\bdata\s+points?\b/u.test(count[0])) return 0;
  return Number(count[1] || count[2]);
}

export function chartUsesLatestData(prompt) {
  if (/ใช้\s*เฉพาะ\s*(?:ข้อมูล|ตัวเลข)|\buse\s+only\s+(?:the\s+)?(?:data|numbers|values)\b/iu.test(prompt)) return true;
  return !/ก่อนหน้า|ข้างบน|ชุดเดิม|กราฟเดิม|ตัวเลขเดิม|ข้อมูลเดิม|ตอนแรก|\b(?:previous|above|earlier|same data|existing chart)\b/iu.test(prompt) &&
    (prompt.match(monthValue)?.length || 0) >= 2;
}

const amount = /[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?/u.source;
const salesCostRow = new RegExp("^\\s*(?:[-*•]\\s*)?(" + monthLabel + ")\\s*[:：]?\\s*ยอดขาย\\s*[:：]?\\s*(" + amount +
  ")\\s*(?:บาท)?\\s*(?:[,|]\\s*)?ต้นทุน\\s*[:：]?\\s*(" + amount + ")\\s*(?:บาท)?\\s*$", "iu");

export function monthlyProfitReport(prompt) {
  if (requestedChartCount(prompt) !== 3 || !/กราฟเส้น/u.test(prompt) || !/แท่งแนวนอน/u.test(prompt) || !/โดนัท/u.test(prompt) ||
      !/บาท/u.test(prompt) || !/กำไรหารยอดขาย|กำไร\s*\/\s*ยอดขาย/u.test(prompt) || !chartUsesLatestData(prompt)) return null;
  const rowLines = prompt.split(/\r?\n/u).filter(line => /ยอดขาย.*ต้นทุน/u.test(line) && new RegExp(monthLabel, "iu").test(line));
  const rows = rowLines.map(line => line.match(salesCostRow));
  const expectedMonths = Number(prompt.match(/(\d+)\s*เดือน/u)?.[1]);
  if (!Number.isInteger(expectedMonths) || expectedMonths < 2 || expectedMonths > 12 || rows.length !== expectedMonths || rows.some(row => !row)) return null;
  const data = rows.map(([, month, rawSales, rawCost]) => {
    const sales = Number(rawSales.replaceAll(",", ""));
    const cost = Number(rawCost.replaceAll(",", ""));
    return { month, sales, cost, profit: sales - cost };
  });
  if (new Set(data.map(row => row.month)).size !== data.length || data.some(row =>
    !numeric(row.sales) || !numeric(row.cost) || row.sales <= 0 || row.cost < 0 || row.profit < 0)) return null;
  const ranked = [...data].sort((first, second) => second.profit - first.profit);
  const total = data.reduce((sum, row) => sum + row.profit, 0);
  if (total <= 0 || !numeric(total)) return null;
  const margin = row => row.profit / row.sales;
  const highestMargin = data.reduce((best, row) => margin(row) > margin(best) ? row : best);
  const money = value => value.toLocaleString("th-TH", { maximumFractionDigits: 2 }) + " บาท";
  const bestProfitMonths = ranked.filter(row => row.profit === ranked[0].profit).map(row => row.month).join(", ");
  const bestMarginMonths = data.filter(row => Math.abs(margin(row) - margin(highestMargin)) < 1e-12).map(row => row.month).join(", ");
  const percent = (margin(highestMargin) * 100).toFixed(2) + "%";
  const labels = data.map(row => row.month);
  const profit = rows => [{ label: "กำไร", values: rows.map(row => row.profit) }];
  return {
    title: "รายงานยอดขาย ต้นทุน และกำไรรายเดือน",
    metrics: [
      { label: "กำไรรวม", value: money(total) },
      { label: "กำไรมากที่สุด · " + bestProfitMonths, value: money(ranked[0].profit) },
      { label: "อัตรากำไรสูงสุด · " + bestMarginMonths, value: percent },
    ],
    charts: [
      { type: "line", title: "ยอดขายเทียบต้นทุน", unit: "บาท", labels, series: [
        { label: "ยอดขาย", values: data.map(row => row.sales) },
        { label: "ต้นทุน", values: data.map(row => row.cost) },
      ] },
      { type: "horizontal", title: "อันดับกำไรรายเดือน", unit: "บาท", labels: ranked.map(row => row.month), series: profit(ranked) },
      { type: "donut", title: "สัดส่วนกำไรรายเดือน", unit: "บาท", labels, series: profit(data) },
    ],
  };
}

export function chartDataKey(report) {
  return JSON.stringify(report.charts.map(({ type, title, unit, xLabel, yLabel, labels, series, min, max, value }) =>
    [type, title, unit, xLabel, yLabel, labels, series?.map(row => [row.label, row.values || row.points.map(point => [point.x, point.y])]), min, max, value]));
}

export const chartPrompt = [
  "When the user asks for a chart, graph or a visual comparison (including เปรียบเทียบแล้วทำ chart), render it directly in Prism chat using a fenced prism-report block. Follow this format even if the user does not know the name of the feature. For a chart requested in chat, use the prism-report block or create_chart_report. Both display the chart directly and work in Rooms with Local Work enabled. A project file is only needed if the user also asks to save one. Use valid JSON only inside the fence. Start with three backticks followed immediately by prism-report, and close with three backticks.",
  'Example: {"title":"Monthly traffic","summary":"Visits rose in March.","chart":{"type":"line","unit":"visits","labels":["Jan","Feb","Mar"],"series":[{"label":"Visits","values":[100,120,160]}]}}',
  "Choose chart.type to fit the data or follow the requested type. bar for categories, horizontal for long names or rankings, stacked for components, line for trends, area for magnitude over time, pie or donut for positive parts of one total (one series, at most 12 slices), scatter for paired numeric observations, radar for 3–10 nonnegative scores on the same scale, gauge for a value with a meaningful maximum. For comparisons use a common unit or separate charts when units differ.",
  'Scatter shape: {"type":"scatter","xLabel":"Latency (ms)","yLabel":"Throughput (tokens/s)","series":[{"label":"Runs","points":[{"x":120,"y":40},{"x":180,"y":32}]}]}. Gauge shape: {"type":"gauge","unit":"%","min":0,"max":100,"value":64}. Other types use labels and series[].values with matching lengths. Use null for missing values.',
  "For several views, use charts:[...] instead of chart, with up to four charts. Optional metrics are [{label,value}]. Use up to 60 labels and 5 series. If essential numbers are unavailable, ask for them or verify them with available tools. Only use example data when appropriate and label it as illustrative. Use the user's language in titles, legends and explanations.",
].join("\n");

