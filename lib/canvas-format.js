const htmlDocument = /^\s*(?:<!doctype\s+html\b|<html(?:\s|>))/i;

export function isHtmlDocument(text) {
  return htmlDocument.test(text);
}

export function canvasSource(text) {
  const fence = text.match(/^\s*(`{3,}|~{3,})html?[ \t]*\r?\n([\s\S]*?)\r?\n\1\s*$/i);
  if (fence) return { language: "html", content: fence[2] };
  return { language: isHtmlDocument(text) ? "html" : "markdown", content: text };
}