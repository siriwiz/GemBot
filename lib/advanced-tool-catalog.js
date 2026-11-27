const text = { type: "string" };
const object = (properties, required = []) => ({ type: "object", properties, required, additionalProperties: false });
const array = items => ({ type: "array", items });
const tool = (name, label, description, properties, required) => ({ name, label, description, parameters: object(properties, required) });

export const toolPacks = [
  { id: "analyst", label: "Data & Documents", detail: "Query attached tables, read PDF and Word, and export Excel or PDF." },
  { id: "research", label: "Web Research", detail: "Search the web or Wikipedia on request, or read a public link you ask an agent to open." },
  { id: "reports", label: "Reports & Memory", detail: "Create chart cards, find conversation history and recall saved decisions." },
  { id: "planning", label: "Planning", detail: "Track the current task step by step in Plans." },
];

const file = object({ name: text, sheet: text }, ["name"]);
export const advancedTools = [
  { pack: "analyst", ...tool("inspect_document", "Inspect attachment", "Inspect a PDF, DOCX, XLSX, CSV or JSON attachment. List workbook sheet names and use the query tool to analyze table data.", { name: text, start: { type: "integer" }, count: { type: "integer" } }, ["name"]) },
  { pack: "analyst", ...tool("query_tables", "Run SQL on attachments", "Run a read-only DuckDB query on named CSV, TSV, XLSX sheets or JSON record attachments. Tables are named table_1, table_2, etc. Use inspect_document first to learn the columns. Use quotes around column names with spaces.", { files: array(file), sql: text }, ["files", "sql"]) },
  { pack: "analyst", ...tool("export_excel", "Export Excel", "Create a downloadable XLSX workbook from a table.", { title: text, columns: array(text), rows: array(array({})) }, ["title", "columns", "rows"]) },
  { pack: "analyst", ...tool("export_pdf", "Export PDF", "Create a downloadable text PDF from a report. Supports Thai and English.", { title: text, content: text }, ["title", "content"]) },
  { pack: "research", ...tool("search_web", "Search the web", "Search the public web for current information and return result URLs and snippets. Uses Brave when configured, otherwise public search. Open relevant result URLs with read_web_page to verify details.", { query: text }, ["query"]) },
  { pack: "research", ...tool("read_web_page", "Read public source", "Read public HTML, plain text, JSON APIs, XML, CSV or text PDFs and return the exact source URL and content. JSON retains numbers, field names, units and nulls. Prefer an official data API for numeric research; use filters for the requested year/countries. Check truncated before using data. Does not sign into websites or execute JavaScript/JSONP.", { url: text }, ["url"]) },
  { pack: "research", ...tool("search_knowledge", "Search Wikipedia", "Search Wikipedia articles and return source URLs in Thai or English.", { query: text, language: { type: "string", enum: ["en", "th"] } }, ["query"]) },
  { pack: "reports", ...tool("search_chat_history", "Search this conversation", "Find matching messages and source references in the current conversation.", { query: text }, ["query"]) },
  { pack: "reports", ...tool("create_chart_report", "Create chart report", "Render a validated prism-report JSON chart as a card in the chat and Canvas. Use the same schema as the prism-report code fence.", { report: text }, ["report"]) },
];

export const defaultPacks = toolPacks.map(pack => pack.id);

export function packsFor(agent) {
  return Array.isArray(agent.toolPacks) ? defaultPacks.filter(id => agent.toolPacks.includes(id)) : defaultPacks;
}

