export function mentionAt(text, caret, selectionEnd = caret) {
  if (caret !== selectionEnd || !Number.isInteger(caret) || caret < 0 || caret > text.length) return null;
  const match = /(?:^|[\s([{])@([\p{L}\p{N}_-]*)$/u.exec(text.slice(0, caret));
  if (!match) return null;
  const suffix = /^[\p{L}\p{N}_-]*/u.exec(text.slice(caret))[0];
  return { start: caret - match[1].length - 1, end: caret + suffix.length, query: match[1] };
}

export function completeMention(text, token, handle) {
  if (!/^[\p{L}\p{N}_-]+$/u.test(handle)) throw new Error("Invalid agent handle");
  const before = text.slice(0, token.start), after = text.slice(token.end);
  const label = "@" + handle, gap = after.startsWith(" ") ? "" : " ";
  return { value: before + label + gap + after, caret: before.length + label.length + 1 };
}

export function chatLinkParts(text = "") {
  const parts = [], pattern = /(?:https?:\/\/|www\.)[^\s<>"'\u200B]+/giu;
  let offset = 0;
  for (const match of text.matchAll(pattern)) {
    const start = match.index;
    if (start && /[\p{L}\p{N}_@]/u.test(text[start - 1])) continue;
    let label = match[0].replace(/[.,!?;:\]}]+$/u, "");
    while (label.endsWith(")") && (label.match(/\)/g)?.length || 0) > (label.match(/\(/g)?.length || 0)) label = label.slice(0, -1);
    let url;
    try { url = new URL(/^www\./iu.test(label) ? "https://" + label : label); } catch { continue; }
    if (!["http:", "https:"].includes(url.protocol) || !url.hostname) continue;
    if (start > offset) parts.push({ type: "text", text: text.slice(offset, start) });
    parts.push({ type: "link", text: label, href: url.href });
    offset = start + label.length;
  }
  if (offset < text.length) parts.push({ type: "text", text: text.slice(offset) });
  return parts;
}